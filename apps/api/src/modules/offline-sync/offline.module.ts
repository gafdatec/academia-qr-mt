import { Module } from '@nestjs/common';
import { AttendanceModule } from '../attendance/attendance.module.js';
import { BillingModule } from '../billing/billing.module.js';
import { DevicesModule } from '../devices/devices.module.js';
import { QrModule } from '../qr/qr.module.js';
import { OfflineController } from './offline.controller.js';
import { RosterService } from './roster.service.js';
import { OfflineSyncService } from './sync.service.js';

@Module({
  imports: [AttendanceModule, BillingModule, DevicesModule, QrModule],
  controllers: [OfflineController],
  providers: [RosterService, OfflineSyncService],
})
export class OfflineSyncModule {}
