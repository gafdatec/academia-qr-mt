import { Module } from '@nestjs/common';
import { AuthController } from './auth.controller.js';
import { AuthService } from './auth.service.js';
import { AuthCookies } from './auth-cookies.js';
import { PasswordService } from './password.service.js';
import { PasswordHasher } from './password-hasher.js';
import { SessionService } from './session.service.js';

@Module({
  controllers: [AuthController],
  providers: [AuthService, AuthCookies, PasswordHasher, PasswordService, SessionService],
  exports: [PasswordHasher, SessionService],
})
export class AuthModule {}
