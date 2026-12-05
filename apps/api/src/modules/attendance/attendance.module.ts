import { Module } from '@nestjs/common';
import { QrModule } from '../qr/qr.module.js';
import { AttendanceController, StudentAttendanceController } from './attendance.controller.js';
import { AttendanceQueryService } from './attendance-query.service.js';
import { DebtService } from './debt.service.js';
import { ManualAttendanceService } from './manual-attendance.service.js';
import { ScanService } from './scan.service.js';
import { StudentCalendarService } from './student-calendar.service.js';

@Module({
  imports: [QrModule],
  controllers: [AttendanceController, StudentAttendanceController],
  providers: [
    ScanService,
    ManualAttendanceService,
    AttendanceQueryService,
    DebtService,
    StudentCalendarService,
  ],
  exports: [DebtService, ScanService, ManualAttendanceService],
})
export class AttendanceModule {}
