import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/audit.module.js';
import { GuardianAnonymizer } from './guardian-anonymizer.js';
import { RetentionCronController } from './retention.controller.js';
import { RetentionService } from './retention.service.js';
import { RetentionNotices } from './retention-notices.js';
import { StudentAnonymizer } from './student-anonymizer.js';

/** B19 · retention of personal data: notice, anonymization of students/guardians, payers. */
@Module({
  imports: [AuditModule],
  controllers: [RetentionCronController],
  providers: [RetentionService, RetentionNotices, StudentAnonymizer, GuardianAnonymizer],
})
export class RetentionModule {}
