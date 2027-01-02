import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma, type UserRole } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { PasswordService } from '../auth/password.service';
import { AuditService } from '../audit/audit.service';
import { EventsService } from '../events/events.service';
import { PermissionEngine } from '../permissions/permission.engine';
import { PaginatedResult, type PaginationQueryDto } from '../common/dto/pagination';
import type { AuthenticatedUser } from '../common/types';
import { type Place, placeUnder } from '../common/reporting';
import { CreateUserDto } from './dto/create-user.dto';
import { UpdateUserDto } from './dto/update-user.dto';

/** Fields safe to return — never includes passwordHash (docs/07 §9). */
const USER_SELECT = {
  id: true,
  salesTeamId: true,
  name: true,
  email: true,
  role: true,
  branchId: true,
  vehicleType: true,
  teamId: true,
  teamLeaderId: true,
  managerId: true,
  discountCap: true,
  hierarchyLevel: true,
  status: true,
  lastLoginAt: true,
  mustChangePassword: true,
  createdAt: true,
  updatedAt: true,
} satisfies Prisma.UserSelect;

@Injectable()
export class UsersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly passwords: PasswordService,
    private readonly audit: AuditService,
    private readonly events: EventsService,
    private readonly permissions: PermissionEngine,
  ) {}

  async list(actor: AuthenticatedUser, query: PaginationQueryDto): Promise<PaginatedResult<unknown>> {
    const where = (await this.permissions.scopeFilter(actor, 'user', 'READ', {
      ownerField: 'id',
      branchField: 'branchId',
    })) as Prisma.UserWhereInput;

    const [rows, total] = await this.prisma.$transaction([
      this.prisma.user.findMany({
        where,
        select: USER_SELECT,
        orderBy: { createdAt: query.sortOrder },
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
      }),
      this.prisma.user.count({ where }),
    ]);

    return PaginatedResult.of(rows, total, query.page, query.pageSize);
  }

  async get(id: string): Promise<unknown> {
    const user = await this.prisma.user.findUnique({ where: { id }, select: USER_SELECT });
    if (!user) {
      throw new NotFoundException('User not found');
    }
    return user;
  }

  async create(actor: AuthenticatedUser, dto: CreateUserDto): Promise<unknown> {
    await this.freeLoginId(dto.salesTeamId);

    this.guardOwner(actor, dto.role);
    const place = await this.place(dto.role, dto.reportsToId);
    const passwordHash = await this.passwords.hash(dto.password);
    const created = await this.prisma.user.create({
      data: {
        salesTeamId: dto.salesTeamId,
        name: dto.name,
        passwordHash,
        mustChangePassword: true,
        role: dto.role,
        email: dto.email ?? null,
        vehicleType: dto.vehicleType ?? 'ALL',
        branchId: dto.branchId ?? actor.branchId ?? null,
        hierarchyLevel: dto.hierarchyLevel ?? 5,
        ...place,
        discountCap: dto.discountCap ?? null,
      },
      select: USER_SELECT,
    });

    await this.audit.record({
      entityType: 'user',
      entityId: created.id,
      event: 'user.created',
      actorId: actor.id,
      newValue: { salesTeamId: dto.salesTeamId, role: dto.role },
    });
    await this.events.emit({
      eventType: 'user.created',
      aggregate: 'user',
      aggregateId: created.id,
      payload: { salesTeamId: dto.salesTeamId, role: dto.role },
      actorId: actor.id,
    });

    return created;
  }

  async update(actor: AuthenticatedUser, id: string, dto: UpdateUserDto): Promise<unknown> {
    const before = await this.prisma.user.findUnique({ where: { id }, select: USER_SELECT });
    if (!before) {
      throw new NotFoundException('User not found');
    }

    this.guardOwner(actor, before.role, dto.role);
    const newRole = dto.role ?? before.role;
    const moved = dto.role !== undefined && dto.role !== before.role;
    // A new job means a new place in the line, so the old senior is not carried over.
    const place = dto.reportsToId !== undefined || moved ? await this.place(newRole, dto.reportsToId) : {};
    if (id === actor.id && ((dto.status && dto.status !== 'ACTIVE') || (dto.role && dto.role !== before.role))) {
      throw new BadRequestException('You cannot change your own role or switch off your own login');
    }
    if (dto.status && dto.status !== 'ACTIVE' && before.status === 'ACTIVE') {
      const open = await this.prisma.lead.count({ where: { assignedToId: id, stage: { notIn: ['DELIVERED', 'LOST'] } } });
      if (open > 0) {
        throw new ConflictException(`${before.name} still has ${open} open customers. Move them to someone else first`);
      }
    }

    if (moved || (dto.status && dto.status !== 'ACTIVE' && before.status === 'ACTIVE')) {
      const team = await this.prisma.user.count({ where: { status: 'ACTIVE', OR: [{ teamLeaderId: id }, { managerId: id }] } });
      if (team > 0) throw new ConflictException(`${team} people report to ${before.name}. Put them under someone else first`);
    }

    if (dto.salesTeamId && dto.salesTeamId !== before.salesTeamId) await this.freeLoginId(dto.salesTeamId);
    const passwordHash = dto.password ? await this.passwords.hash(dto.password) : undefined;
    const updated = await this.prisma.user.update({
      where: { id },
      data: {
        salesTeamId: dto.salesTeamId,
        name: dto.name,
        role: dto.role,
        discountCap: dto.discountCap,
        passwordHash,
        // Nobody else should go on knowing it.
        ...(passwordHash && id !== actor.id ? { mustChangePassword: true } : {}),
        status: dto.status,
        vehicleType: dto.vehicleType,
        ...place,
      },
      select: USER_SELECT,
    });

    if (passwordHash || (dto.status && dto.status !== 'ACTIVE')) {
      await this.prisma.userSession.updateMany({ where: { userId: id, revokedAt: null }, data: { revokedAt: new Date() } });
    }

    await this.audit.record({
      entityType: 'user',
      entityId: id,
      event: 'user.updated',
      actorId: actor.id,
      oldValue: before as unknown as Prisma.InputJsonValue,
      newValue: updated as unknown as Prisma.InputJsonValue,
    });
    await this.events.emit({
      eventType: 'user.updated',
      aggregate: 'user',
      aggregateId: id,
      payload: { changed: Object.keys(dto) },
      actorId: actor.id,
    });

    return updated;
  }

  private async freeLoginId(salesTeamId: string): Promise<void> {
    const taken = await this.prisma.user.findUnique({ where: { salesTeamId }, select: { name: true } });
    if (taken) throw new ConflictException(`Login ID ${salesTeamId} already belongs to ${taken.name}. Choose another`);
  }

  /** Only an owner may create, change or become an owner. */
  private guardOwner(actor: AuthenticatedUser, ...roles: Array<string | undefined>): void {
    if (actor.role !== 'OWNER' && roles.includes('OWNER')) {
      throw new ForbiddenException('Only the owner can do this');
    }
  }

  private async place(role: UserRole, seniorId: string | null | undefined): Promise<Place> {
    if (!seniorId) return { teamLeaderId: null, managerId: null };
    const place = placeUnder(role, await this.prisma.user.findUnique({ where: { id: seniorId } }));
    if (!place) throw new BadRequestException('This person cannot report to that post');
    return place;
  }
}
