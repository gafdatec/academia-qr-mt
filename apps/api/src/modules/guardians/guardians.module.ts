import { Module } from '@nestjs/common';
import { PeopleModule } from '../people/people.module.js';
import { GuardianProfileService } from './guardian-profile.service.js';
import { GuardiansController } from './guardians.controller.js';
import { GuardiansService } from './guardians.service.js';

@Module({
  imports: [PeopleModule],
  controllers: [GuardiansController],
  providers: [GuardiansService, GuardianProfileService],
})
export class GuardiansModule {}
