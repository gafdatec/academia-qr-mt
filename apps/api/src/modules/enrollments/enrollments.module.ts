import { Module } from '@nestjs/common';
import { AttendanceModule } from '../attendance/attendance.module.js';
import { EnrollmentChangesService } from './enrollment-changes.service.js';
import { EnrollmentsController, StudentScheduleController } from './enrollments.controller.js';
import { EnrollmentsService } from './enrollments.service.js';
import { LeavesController } from './leaves.controller.js';
import { LeavesService } from './leaves.service.js';
import { StudentScheduleService } from './student-schedule.service.js';

@Module({
  imports: [AttendanceModule],
  controllers: [EnrollmentsController, StudentScheduleController, LeavesController],
  providers: [EnrollmentsService, EnrollmentChangesService, StudentScheduleService, LeavesService],
})
export class EnrollmentsModule {}
