import { Injectable } from '@nestjs/common';
import { type NotificationType, Prisma, type TaskPriority, type User, type UserRole } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { NotificationsGateway } from '../notifications/notifications.gateway';
import type { AuthenticatedUser } from '../common/types';

export type Actor = Pick<AuthenticatedUser, 'id' | 'name' | 'role' | 'branchId'>;
/** Used when the app itself does something, such as allotting a car overnight. */
export const SYSTEM: Actor = { id: '', name: 'System', role: 'GM', branchId: null };

export interface Assignment {
  type: string;
  title: string;
  description?: string;
  entityType: string;
  entityId: string;
  dueAt?: Date | null;
  priority?: TaskPriority;
}

/**
 * One unit of work: a database transaction plus the alerts to push once it has
 * been saved. Nobody is told about something that was then rolled back.
 */
export class Work {
  readonly touched = new Map<string, unknown>();
  constructor(
    readonly tx: Prisma.TransactionClient,
    readonly actor: Actor,
  ) {}

  /** Refreshes the screens of these people without an alert. */
  refresh(users: Array<{ id: string }>): void {
    for (const u of users) if (!this.touched.has(u.id)) this.touched.set(u.id, null);
  }

  async usersWithRole(roles: UserRole[], branchId?: string | null): Promise<User[]> {
    if (roles.length === 0) return [];
    const all = await this.tx.user.findMany({ where: { role: { in: roles }, status: 'ACTIVE' } });
    const local = branchId ? all.filter((u) => u.branchId === branchId) : [];
    if (local.length > 0) return local;
    if (all.length > 0) return all;
    // A desk with nobody on it must not swallow work.
    return this.tx.user.findMany({ where: { role: { in: ['GM', 'OWNER'] }, status: 'ACTIVE' } });
  }

  async notify(userIds: string[], type: NotificationType, title: string, message: string, entityType?: string, entityId?: string): Promise<void> {
    for (const targetUserId of new Set(userIds)) {
      if (!targetUserId || targetUserId === this.actor.id) continue;
      const row = await this.tx.notification.create({ data: { targetUserId, type, title, message, entityType, entityId } });
      this.touched.set(targetUserId, row);
    }
  }

  /** Gives the job to each person and tells them. Repeating it changes nothing. */
  async assign(userIds: string[], job: Assignment): Promise<void> {
    const open = await this.tx.task.findMany({
      where: { type: job.type, entityId: job.entityId, status: { in: ['OPEN', 'IN_PROGRESS'] } },
      select: { assignedToId: true },
    });
    const has = new Set(open.map((t) => t.assignedToId));
    const fresh = [...new Set(userIds)].filter((id) => id && !has.has(id));
    if (fresh.length === 0) return;
    await this.tx.task.createMany({
      data: fresh.map((assignedToId) => ({
        type: job.type,
        title: job.title,
        description: job.description ?? null,
        entityType: job.entityType,
        entityId: job.entityId,
        dueAt: job.dueAt ?? null,
        priority: job.priority ?? 'NORMAL',
        assignedToId,
        createdById: this.actor.id || null,
      })),
    });
    await this.notify(fresh, 'TASK', job.title, job.description ?? '', job.entityType, job.entityId);
  }

  /** Closes the job for everyone who had it. */
  async finish(type: string | string[], entityId: string, status: 'COMPLETED' | 'CANCELLED' = 'COMPLETED'): Promise<void> {
    const where: Prisma.TaskWhereInput = {
      type: Array.isArray(type) ? { in: type } : type,
      entityId,
      status: { in: ['OPEN', 'IN_PROGRESS'] },
    };
    const rows = await this.tx.task.findMany({ where, select: { assignedToId: true } });
    await this.tx.task.updateMany({ where, data: { status, completedAt: new Date() } });
    for (const r of rows) if (!this.touched.has(r.assignedToId)) this.touched.set(r.assignedToId, null);
  }

  /** Append-only trail: who did what, and a matching domain event. */
  async record(event: string, entityType: string, entityId: string, newValue: Prisma.InputJsonValue = {}, reason?: string): Promise<void> {
    const actorId = this.actor.id || null;
    await this.tx.auditLog.create({ data: { event, entityType, entityId, actorId, newValue, reason: reason ?? null } });
    await this.tx.domainEvent.create({ data: { eventType: event, aggregate: entityType, aggregateId: entityId, actorId, payload: newValue } });
  }

  async leadLog(leadId: string, type: string, note?: string): Promise<void> {
    await this.tx.leadActivity.create({
      data: { leadId, type, note: note || null, actorId: this.actor.id || null, actorName: this.actor.name },
    });
  }
}

@Injectable()
export class WorkService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly gateway: NotificationsGateway,
  ) {}

  async run<T>(actor: Actor, fn: (work: Work) => Promise<T>): Promise<T> {
    const { result, touched } = await this.prisma.$transaction(
      async (tx) => {
        const work = new Work(tx, actor);
        const value = await fn(work);
        return { result: value, touched: work.touched };
      },
      { timeout: 20000, maxWait: 10000 },
    );
    for (const [userId, row] of touched) this.gateway.emitToUser(userId, 'work.changed', row);
    return result;
  }
}
