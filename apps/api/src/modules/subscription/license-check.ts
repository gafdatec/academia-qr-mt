import { type LicensePayload, parseLicense, verifyLicenseSignature } from '@alq/shared';
import { HttpStatus } from '@nestjs/common';
import { AppException } from '../../common/errors/app.exception.js';

export interface LicenseKeys {
  publicKey: string | undefined;
  instanceId: string;
}

/**
 * Signature and instance checks of a pasted (or LICENSE_TOKEN) license. Error details never
 * echo the token. Order: configured → well formed → signed by GafdaTec → for this installation.
 */
export async function checkLicense(token: string, keys: LicenseKeys): Promise<LicensePayload> {
  if (!keys.publicKey) {
    throw new AppException(HttpStatus.SERVICE_UNAVAILABLE, 'LICENSE_NOT_CONFIGURED', {
      detail: 'LICENSE_PUBLIC_KEY is not configured in this installation.',
    });
  }
  const parsed = parseLicense(token);
  if (!parsed || !(await verifyLicenseSignature(parsed, keys.publicKey))) {
    throw new AppException(HttpStatus.BAD_REQUEST, 'LICENSE_INVALID', {
      detail: 'The license is not valid: copy it again exactly as Gafda sent it.',
    });
  }
  if (parsed.payload.instanceId !== keys.instanceId) {
    throw new AppException(HttpStatus.CONFLICT, 'LICENSE_INSTANCE_MISMATCH', {
      detail: 'This license was issued for another installation.',
    });
  }
  return parsed.payload;
}

/** Anti-rollback: a license issued before the one in force is refused. */
export function assertNotOutdated(payload: LicensePayload, currentIssuedAt: string | null): void {
  if (currentIssuedAt && Date.parse(payload.issuedAt) < Date.parse(currentIssuedAt)) {
    throw new AppException(HttpStatus.CONFLICT, 'LICENSE_OUTDATED', {
      detail: 'This license is older than the one in force.',
    });
  }
}

/** The license names who pays: it must be the academy of the legal profile (decision 37). */
export function assertSameCustomer(
  payload: LicensePayload,
  profile: { documentType: string; documentNumber: string } | null,
): void {
  if (!profile) {
    throw new AppException(HttpStatus.CONFLICT, 'ACADEMY_PROFILE_REQUIRED', {
      detail: 'Complete the billing and contract data of the academy first.',
    });
  }
  const doc = payload.customerDocument;
  if (doc.type !== profile.documentType || doc.number !== profile.documentNumber) {
    throw new AppException(HttpStatus.CONFLICT, 'LICENSE_CUSTOMER_MISMATCH', {
      detail: 'The license was issued for another document than the one of the academy.',
    });
  }
}
