import {
  ACCESS_COOKIE,
  type ChangePasswordInput,
  ChangePasswordSchema,
  type ForgotPasswordInput,
  ForgotPasswordSchema,
  type LoginInput,
  LoginSchema,
  type MeResponse,
  REFRESH_COOKIE,
  type ResetPasswordInput,
  ResetPasswordSchema,
} from '@alq/shared';
import { Body, Controller, Get, HttpCode, HttpStatus, Post, Req, Res } from '@nestjs/common';
import type { Request, Response } from 'express';
import type { AccessContext } from '../../common/auth/access-context.js';
import { AccessTokenService } from '../../common/auth/access-token.service.js';
import { Ctx, Public, SelfService } from '../../common/auth/decorators.js';
import { readCookie, requestMeta } from '../../common/auth/request-meta.js';
import { AppException } from '../../common/errors/app.exception.js';
import { RateLimit } from '../../common/rate-limit/rate-limit.guard.js';
import { AuditService } from '../audit/audit.service.js';
import { AuthService } from './auth.service.js';
import { AuthCookies } from './auth-cookies.js';
import { PasswordService } from './password.service.js';
import { SessionService } from './session.service.js';

const FIFTEEN_MIN = 900;

@Controller()
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly sessions: SessionService,
    private readonly passwords: PasswordService,
    private readonly cookies: AuthCookies,
    private readonly accessTokens: AccessTokenService,
    private readonly audit: AuditService,
  ) {}

  /** Sets the session cookies. Per-account lockout (5 failures → 15 min) + per-IP limit. */
  @Post('auth/login')
  @Public()
  @HttpCode(HttpStatus.OK)
  @RateLimit({ name: 'login', limit: 20, windowSeconds: FIFTEEN_MIN })
  async login(
    @Body({ schema: LoginSchema }) body: LoginInput,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<MeResponse> {
    const { tokens, me } = await this.auth.login(body, requestMeta(req));
    this.cookies.set(res, tokens.accessToken, tokens.refreshToken);
    return me;
  }

  /** Rotates the refresh token (cookie). 401 SESSION_INVALID → the web shows the login page. */
  @Post('auth/refresh')
  @Public()
  @HttpCode(HttpStatus.NO_CONTENT)
  @RateLimit({ name: 'refresh', limit: 60, windowSeconds: FIFTEEN_MIN })
  async refresh(@Req() req: Request, @Res({ passthrough: true }) res: Response): Promise<void> {
    const meta = requestMeta(req);
    const outcome = await this.sessions.refresh(readCookie(req, REFRESH_COOKIE), meta);
    if (outcome.kind === 'rotated') {
      this.cookies.set(res, outcome.tokens.accessToken, outcome.tokens.refreshToken);
      return;
    }
    if (outcome.kind === 'reuse') {
      await this.audit.recordSafe(
        { userId: null, role: null },
        {
          action: 'LOGOUT',
          entity: 'session',
          entityId: outcome.familyId,
          after: {
            reason: 'REFRESH_TOKEN_REUSE',
            userId: outcome.userId,
            revoked: outcome.revoked,
          },
        },
        meta,
      );
    }
    // A parallel refresh already set new cookies in the browser: do not clear them.
    if (outcome.kind !== 'race') this.cookies.clear(res);
    throw new AppException(HttpStatus.UNAUTHORIZED, 'SESSION_INVALID', {
      detail: 'Your session has expired. Please sign in again.',
    });
  }

  /** Always 204: revokes the current session (refresh cookie and/or access token). */
  @Post('auth/logout')
  @Public()
  @HttpCode(HttpStatus.NO_CONTENT)
  @RateLimit({ name: 'logout', limit: 60, windowSeconds: FIFTEEN_MIN })
  async logout(@Req() req: Request, @Res({ passthrough: true }) res: Response): Promise<void> {
    const access = readCookie(req, ACCESS_COOKIE);
    const claims = access ? await this.accessTokens.verify(access) : null;
    const owner = await this.sessions.revoke(readCookie(req, REFRESH_COOKIE), claims?.sessionId);
    if (owner) {
      await this.audit.recordSafe(
        { userId: owner.userId, role: owner.role },
        { action: 'LOGOUT', entity: 'user', entityId: owner.userId },
        requestMeta(req),
      );
    }
    this.cookies.clear(res);
  }

  @Get('me')
  @SelfService()
  me(@Ctx() ctx: AccessContext): Promise<MeResponse> {
    return this.auth.me(ctx.userId);
  }

  @Post('auth/password/change')
  @SelfService()
  @HttpCode(HttpStatus.NO_CONTENT)
  @RateLimit({ name: 'password-change', limit: 5, windowSeconds: FIFTEEN_MIN, by: 'user' })
  changePassword(
    @Ctx() ctx: AccessContext,
    @Body({ schema: ChangePasswordSchema }) body: ChangePasswordInput,
    @Req() req: Request,
  ): Promise<void> {
    return this.passwords.change(ctx, body, requestMeta(req));
  }

  @Post('auth/password/forgot')
  @Public()
  @HttpCode(HttpStatus.ACCEPTED)
  @RateLimit({ name: 'forgot', limit: 5, windowSeconds: FIFTEEN_MIN })
  async forgot(@Body({ schema: ForgotPasswordSchema }) body: ForgotPasswordInput): Promise<void> {
    await this.passwords.forgot(body);
  }

  @Post('auth/password/reset')
  @Public()
  @HttpCode(HttpStatus.NO_CONTENT)
  @RateLimit({ name: 'reset', limit: 10, windowSeconds: FIFTEEN_MIN })
  async reset(
    @Body({ schema: ResetPasswordSchema }) body: ResetPasswordInput,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<void> {
    await this.passwords.reset(body, requestMeta(req));
    this.cookies.clear(res);
  }
}
