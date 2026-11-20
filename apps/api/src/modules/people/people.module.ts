import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { FamilyAccountsService } from './family-accounts.service.js';

/** Shared by the students and guardians modules (portal accounts of families). */
@Module({
  imports: [AuthModule],
  providers: [FamilyAccountsService],
  exports: [FamilyAccountsService],
})
export class PeopleModule {}
