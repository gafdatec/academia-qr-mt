import { ACCESS_COOKIE, REFRESH_COOKIE, REFRESH_COOKIE_PATH } from '@alq/shared';
import { Inject, Injectable } from '@nestjs/common';
import type { CookieOptions, Response } from 'express';
import { APP_CONFIG } from '../../infra/config/config.module.js';
import type { AppConfig } from '../../infra/config/env.schema.js';

/** httpOnly + SameSite=Lax cookies; Secure whenever the app is served over https. */
@Injectable()
export class AuthCookies {
  private readonly base: CookieOptions;

  constructor(@Inject(APP_CONFIG) private readonly config: AppConfig) {
    this.base = {
      httpOnly: true,
      sameSite: 'lax',
      secure: config.APP_URL.startsWith('https://'),
    };
  }

  set(res: Response, accessToken: string, refreshToken: string): void {
    res.cookie(ACCESS_COOKIE, accessToken, {
      ...this.base,
      path: '/api',
      maxAge: this.config.JWT_ACCESS_TTL_SECONDS * 1000,
    });
    res.cookie(REFRESH_COOKIE, refreshToken, {
      ...this.base,
      path: REFRESH_COOKIE_PATH,
      maxAge: this.config.REFRESH_TOKEN_TTL_DAYS * 86_400_000,
    });
    res.setHeader('Cache-Control', 'no-store');
  }

  clear(res: Response): void {
    res.clearCookie(ACCESS_COOKIE, { ...this.base, path: '/api' });
    res.clearCookie(REFRESH_COOKIE, { ...this.base, path: REFRESH_COOKIE_PATH });
    res.setHeader('Cache-Control', 'no-store');
  }
}
