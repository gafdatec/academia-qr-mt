import { z } from 'zod';
import type { AppConfig } from '../config/env.schema.js';
import type { MailSender } from './mail-provider.js';

/** Row of `academies` the sender is made of. */
export interface AcademyMailSettings {
  slug: string;
  name: string;
  replyTo: string | null;
}

// biome-ignore lint/suspicious/noControlCharactersInRegex: matching control characters is the point
const CONTROL_CHARS = /[\u0000-\u001f\u007f]+/g;
const NAME_MAX = 80;

/**
 * B41 · sender of an academy of a pool: `"Academia Ñandú" <slug@notificaciones.acadexy.app>`. The
 * domain is the one of MAIL_FROM (verified once in Resend), the slug is a valid local part (same
 * CHECK as the subdomain) and the name loses its control characters (B21-A: no CR/LF in a
 * header). A Reply-To that is not an email is ignored: the footer then says "no respondas".
 * Undefined = no MAIL_FROM (log provider): nothing to build.
 */
export function academySender(
  config: Pick<AppConfig, 'MAIL_FROM'>,
  academy: AcademyMailSettings,
): MailSender | undefined {
  const domain = config.MAIL_FROM?.split('@')[1];
  if (!domain) return undefined;
  const replyTo = z.email().max(160).safeParse(academy.replyTo?.trim());
  return {
    from: {
      email: `${academy.slug}@${domain}`,
      name: academy.name.replace(CONTROL_CHARS, ' ').trim().slice(0, NAME_MAX),
    },
    ...(replyTo.success ? { replyTo: replyTo.data } : {}),
  };
}
