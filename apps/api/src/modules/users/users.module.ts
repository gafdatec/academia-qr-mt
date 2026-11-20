import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { UserLifecycleService } from './user-lifecycle.service.js';
import { UsersController } from './users.controller.js';
import { UsersService } from './users.service.js';

@Module({
  imports: [AuthModule],
  controllers: [UsersController],
  providers: [UsersService, UserLifecycleService],
})
export class UsersModule {}
