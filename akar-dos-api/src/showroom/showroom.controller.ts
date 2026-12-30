import { BadRequestException, Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import type { UserRole } from '@prisma/client';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { Roles } from '../common/decorators/roles.decorator';
import type { AuthenticatedUser as User } from '../common/types';
import { BOSS, MANAGERS, SALES_SIDE } from './access';
import { BookingsService } from './bookings.service';
import { CatalogService, type ImportKind } from './catalog.service';
import { ControlService } from './control.service';
import * as D from './dto';
import { LeadsService } from './leads.service';
import { SettingsService } from './settings.service';

const DESKS: UserRole[] = ['FINANCE_MANAGER', 'CASHIER_MANAGER', 'ACCOUNTS_MANAGER', 'ACCESSORIES_MANAGER', 'PDI_MANAGER', 'INSURANCE_EXEC', 'RTO_EXEC', 'CRM_EXEC'];
const LEAD_VIEWERS: UserRole[] = [...SALES_SIDE, 'RECEPTION', 'CRM_EXEC'];
const MONEY: UserRole[] = [...BOSS, 'CASHIER_MANAGER', 'ACCOUNTS_MANAGER'];
const LEADERS: UserRole[] = [...MANAGERS, 'TL'];
const Id = () => Param('id', ParseUUIDPipe);

@Controller()
export class ShowroomController {
  constructor(
    private readonly catalog: CatalogService,
    private readonly leads: LeadsService,
    private readonly bookings: BookingsService,
    private readonly control: ControlService,
    private readonly settings: SettingsService,
  ) {}

  // Catalogue, stock and set-up
  @Get('catalog') options() { return this.catalog.options(); }
  @Get('stock') @Roles(...SALES_SIDE, 'ACCOUNTS_MANAGER', 'PDI_MANAGER', 'TD_COORDINATOR') stock() { return this.catalog.stock(); }
  @Post('stock/:id/status') @Roles(...MANAGERS) unitStatus(@CurrentUser() u: User, @Id() id: string, @Body() d: D.UnitStatusDto) { return this.catalog.setUnitStatus(u, id, d.status, d.reason); }
  @Post('import/:kind') @Roles(...BOSS) import(@CurrentUser() u: User, @Param('kind') kind: string, @Body() d: D.ImportDto) {
    if (!['stock', 'prices', 'accessories', 'staff', 'leads'].includes(kind)) throw new BadRequestException('Unknown list');
    return this.catalog.import(u, kind as ImportKind, d.rows);
  }
  @Get('settings') @Roles(...BOSS) getSettings() { return this.settings.get(); }
  @Patch('settings') @Roles(...BOSS) setSettings(@CurrentUser() u: User, @Body() d: D.SettingsDto) { return this.settings.update(u.id, d.values); }

  // Enquiries
  @Get('leads') @Roles(...LEAD_VIEWERS) listLeads(@CurrentUser() u: User, @Query() q: D.ListDto) { return this.leads.list(u, q); }
  @Post('leads') @Roles(...LEAD_VIEWERS) addLead(@CurrentUser() u: User, @Body() d: D.CreateLeadDto) { return this.leads.create(u, d); }
  @Get('leads/:id') @Roles(...LEAD_VIEWERS, 'ACCOUNTS_MANAGER') getLead(@CurrentUser() u: User, @Id() id: string) { return this.leads.get(u, id); }
  @Post('leads/:id/follow-up') @Roles(...SALES_SIDE) followUp(@CurrentUser() u: User, @Id() id: string, @Body() d: D.FollowUpDto) { return this.leads.followUp(u, id, d); }
  @Post('leads/:id/lost') @Roles(...SALES_SIDE) lost(@CurrentUser() u: User, @Id() id: string, @Body() d: D.LostDto) { return this.leads.lose(u, id, d); }
  @Post('leads/:id/reassign') @Roles(...LEADERS) reassign(@CurrentUser() u: User, @Id() id: string, @Body() d: D.ReassignDto) { return this.leads.reassign(u, id, d.assignedToId); }

  // Test drives
  @Get('test-drives') @Roles(...LEADERS, 'TD_COORDINATOR') drives() { return this.leads.drives(); }
  @Post('leads/:id/test-drive') @Roles(...SALES_SIDE) askDrive(@CurrentUser() u: User, @Id() id: string, @Body() d: D.RequestDriveDto) { return this.leads.requestDrive(u, id, d); }
  @Post('test-drives/:id/schedule') @Roles(...BOSS, 'TD_COORDINATOR') schedule(@CurrentUser() u: User, @Id() id: string, @Body() d: D.ScheduleDriveDto) { return this.leads.scheduleDrive(u, id, d); }
  @Post('test-drives/:id/out') @Roles(...BOSS, 'TD_COORDINATOR') out(@CurrentUser() u: User, @Id() id: string, @Body() d: D.DriveOutDto) { return this.leads.driveOut(u, id, d); }
  @Post('test-drives/:id/in') @Roles(...BOSS, 'TD_COORDINATOR') in(@CurrentUser() u: User, @Id() id: string, @Body() d: D.DriveInDto) { return this.leads.driveIn(u, id, d); }
  @Post('test-drives/:id/cancel') @Roles(...SALES_SIDE, 'TD_COORDINATOR') cancelDrive(@CurrentUser() u: User, @Id() id: string, @Body() d: D.ReasonDto) { return this.leads.cancelDrive(u, id, d.reason); }

  // Quotations
  @Post('quotations/preview') @Roles(...SALES_SIDE) preview(@Body() d: D.CreateQuotationDto) { return this.leads.preview(d); }
  @Post('leads/:id/quotations') @Roles(...SALES_SIDE) quote(@CurrentUser() u: User, @Id() id: string, @Body() d: D.CreateQuotationDto) { return this.leads.quote(u, id, d); }
  @Get('quotations/:id') @Roles(...SALES_SIDE, 'ACCOUNTS_MANAGER', 'FINANCE_MANAGER') getQuote(@CurrentUser() u: User, @Id() id: string) { return this.leads.getQuotation(u, id); }
  @Post('quotations/:id/decision') @Roles(...LEADERS) decideQuote(@CurrentUser() u: User, @Id() id: string, @Body() d: D.DecisionDto) { return this.leads.decideQuote(u, id, d); }

  // Bookings
  @Get('bookings') @Roles(...SALES_SIDE, ...DESKS) listBookings(@CurrentUser() u: User, @Query() q: D.ListDto) { return this.bookings.list(u, q); }
  @Post('bookings') @Roles(...SALES_SIDE) book(@CurrentUser() u: User, @Body() d: D.CreateBookingDto) { return this.bookings.create(u, d); }
  @Get('bookings/:id') @Roles(...SALES_SIDE, ...DESKS) getBooking(@CurrentUser() u: User, @Id() id: string) { return this.bookings.get(u, id); }
  @Post('bookings/:id/accessories') @Roles(...SALES_SIDE, 'ACCESSORIES_MANAGER') accessories(@CurrentUser() u: User, @Id() id: string, @Body() d: D.AccessoriesDto) { return this.bookings.setAccessories(u, id, d); }
  @Post('bookings/:id/colour') @Roles(...SALES_SIDE) colour(@CurrentUser() u: User, @Id() id: string, @Body() d: D.ColourDto) { return this.bookings.changeColour(u, id, d.colour); }
  @Post('bookings/:id/steps/:code') @Roles(...SALES_SIDE, ...DESKS) step(@CurrentUser() u: User, @Id() id: string, @Param('code') code: string, @Body() d: D.StepDto) { return this.bookings.completeStep(u, id, code, d.data); }
  @Post('bookings/:id/steps/:code/reopen') @Roles(...MANAGERS) reopen(@CurrentUser() u: User, @Id() id: string, @Param('code') code: string, @Body() d: D.ReasonDto) { return this.bookings.reopenStep(u, id, code, d.reason); }
  @Post('bookings/:id/cancel') @Roles(...SALES_SIDE) cancel(@CurrentUser() u: User, @Id() id: string, @Body() d: D.ReasonDto) { return this.bookings.askCancel(u, id, d.reason); }
  @Post('bookings/:id/cancel/decision') @Roles(...MANAGERS) decideCancel(@CurrentUser() u: User, @Id() id: string, @Body() d: D.DecisionDto) { return this.bookings.decideCancel(u, id, d); }

  // Money
  @Post('bookings/:id/payments') @Roles(...BOSS, 'CASHIER_MANAGER') pay(@CurrentUser() u: User, @Id() id: string, @Body() d: D.PaymentDto) { return this.bookings.addPayment(u, id, d); }
  @Post('payments/:id/decision') @Roles(...BOSS, 'ACCOUNTS_MANAGER') decidePayment(@CurrentUser() u: User, @Id() id: string, @Body() d: D.DecisionDto) { return this.bookings.decidePayment(u, id, d); }
  @Post('bookings/:id/refund') @Roles(...BOSS, 'ACCOUNTS_MANAGER') refund(@CurrentUser() u: User, @Id() id: string, @Body() d: D.RefundDto) { return this.bookings.refund(u, id, d.reference); }
  @Get('money') @Roles(...MONEY) money() { return this.bookings.money(); }
  @Post('money/unmatched') @Roles(...BOSS, 'ACCOUNTS_MANAGER') addUnmatched(@CurrentUser() u: User, @Body() d: D.UnmatchedDto) { return this.bookings.addUnmatched(u, d); }
  @Post('money/unmatched/:id/resolve') @Roles(...MONEY) resolve(@CurrentUser() u: User, @Id() id: string, @Body() d: D.LinkReceiptDto) { return this.bookings.resolveUnmatched(u, id, d); }

  // Control
  @Get('checks') @Roles(...BOSS, 'CRM_EXEC', 'ACCOUNTS_MANAGER') checks() { return this.control.checks(); }
  @Post('checks/:id') @Roles(...BOSS, 'CRM_EXEC') check(@CurrentUser() u: User, @Id() id: string, @Body() d: D.CustomerCheckDto) { return this.control.recordCheck(u, id, d); }
  @Post('checks/:id/close') @Roles(...BOSS) closeClaim(@CurrentUser() u: User, @Id() id: string, @Body() d: D.ReasonDto) { return this.control.closeClaim(u, id, d.reason); }
  @Get('reports') @Roles(...LEADERS) report(@CurrentUser() u: User, @Query() q: D.RangeDto) { return this.control.report(u, q); }
}
