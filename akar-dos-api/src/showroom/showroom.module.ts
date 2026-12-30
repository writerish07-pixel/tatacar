import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { BookingsService } from './bookings.service';
import { CatalogService } from './catalog.service';
import { ControlService } from './control.service';
import { DocumentsService } from './documents.service';
import { LeadsService } from './leads.service';
import { SettingsService } from './settings.service';
import { ShowroomController } from './showroom.controller';
import { WorkService } from './work.service';

@Module({
  imports: [AuthModule, NotificationsModule],
  controllers: [ShowroomController],
  providers: [WorkService, SettingsService, DocumentsService, LeadsService, BookingsService, CatalogService, ControlService],
})
export class ShowroomModule {}
