import type { AcademyBrandDto } from '@alq/shared';
import { Controller, Get, Header, HttpStatus, Redirect } from '@nestjs/common';
import { Public } from '../../common/auth/decorators.js';
import { AcademyBrandService, LOGO_URL_SECONDS } from './academy-brand.service.js';

/**
 * F40 · public identity of the academy of the request (login page, colors, installed app). The
 * web reads it for the subdomain it serves; it never holds contact data or the plan.
 */
@Controller('academy')
@Public()
export class AcademyBrandController {
  constructor(private readonly brands: AcademyBrandService) {}

  @Get('brand')
  @Header('Cache-Control', 'no-store')
  brand(): Promise<AcademyBrandDto> {
    return this.brands.brand();
  }

  /** The file stays in the private bucket: a short-lived signed address, as with the photos. */
  @Get('logo')
  @Header('Cache-Control', `private, max-age=${LOGO_URL_SECONDS / 2}`)
  @Redirect(undefined, HttpStatus.FOUND)
  async logo(): Promise<{ url: string }> {
    return { url: await this.brands.logoUrl() };
  }
}
