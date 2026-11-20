import { Module } from '@nestjs/common';
import { GroupSchedulesService } from './group-schedules.service.js';
import { GroupsController } from './groups.controller.js';
import { GroupsService } from './groups.service.js';

@Module({
  controllers: [GroupsController],
  providers: [GroupsService, GroupSchedulesService],
})
export class GroupsModule {}
