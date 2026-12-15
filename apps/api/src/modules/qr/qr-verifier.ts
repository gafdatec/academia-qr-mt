import { requireAcademyId } from '@alq/database';
import type { ParsedQr, QrPublicKeyDto } from '@alq/shared';
import { Inject, Injectable } from '@nestjs/common';
import { APP_CONFIG } from '../../infra/config/config.module.js';
import type { AppConfig } from '../../infra/config/env.schema.js';
import { PrismaService } from '../../infra/prisma/prisma.service.js';
import { QrSigner } from './qr-signer.js';

/**
 * B41 · an academy that moved from its dedicated installation to a pool keeps its students'
 * printed and saved ALQR1 codes working: `academies.qr_legacy_public_key` (written by the import)
 * verifies them. Rotating a student's QR still revokes the old code (`qrVersion`).
 */
@Injectable()
export class QrVerifier {
  constructor(
    private readonly signer: QrSigner,
    private readonly prisma: PrismaService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  async verify(qr: ParsedQr): Promise<boolean> {
    const legacy = qr.academyId === null ? await this.legacyKey() : null;
    return this.signer.verify(qr, legacy);
  }

  /** Key(s) the scanner needs to check a code without connection. */
  async publicKeys(): Promise<QrPublicKeyDto> {
    const legacyPublicKey = await this.legacyKey();
    return { ...this.signer.publicKeyInfo, ...(legacyPublicKey ? { legacyPublicKey } : {}) };
  }

  private async legacyKey(): Promise<string | null> {
    if (this.config.TENANCY_MODE !== 'pool') return null;
    const row = await this.prisma.client.academy.findUnique({
      where: { id: requireAcademyId() },
      select: { qrLegacyPublicKey: true },
    });
    return row?.qrLegacyPublicKey ?? null;
  }
}
