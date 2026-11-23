import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/audit.module.js';
import { GuardianAnonymizer } from './guardian-anonymizer.js';
import { RetentionCronController } from './retention.controller.js';
import { RetentionService } from './retention.service.js';
import { RetentionNotices } from './retention-notices.js';
import { RetentionController } from './retention-upcoming.controller.js';
import { RetentionUpcomingService } from './retention-upcoming.service.js';
import { StudentAnonymizer } from './student-anonymizer.js';

/**
 * B19 · retention of personal data: notice, anonymization of students/guardians, payers.
 * F24 · list of the students about to be anonymized.
 */
@Module({
  imports: [AuditModule],
  controllers: [RetentionCronController, RetentionController],
  providers: [
    RetentionService,
    RetentionNotices,
    StudentAnonymizer,
    GuardianAnonymizer,
    RetentionUpcomingService,
  ],
})
export class RetentionModule {}
