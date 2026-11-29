/**
 * B32 (decision 66) · what the daily maintenance job did with the license sealed for this
 * installation by the Panel Acadexy (`GET /api/licencia`, contract `acadexy.license-delivery/1`).
 * DISABLED = no LICENSE_DELIVERY_TOKEN · NONE = nothing published for this installation ·
 * UNAVAILABLE = the site did not answer · INVALID = an answer that is not a sealed license for this
 * installation (wrong token, tampered or another instance) · ACTIVATED / UNCHANGED / REJECTED =
 * the license was opened and offered to the activation rules (`code` = the AppException code).
 */
export const LICENSE_PULL_RESULTS = [
  'DISABLED',
  'NONE',
  'UNAVAILABLE',
  'INVALID',
  'ACTIVATED',
  'UNCHANGED',
  'REJECTED',
] as const;
export type LicensePullResultCode = (typeof LICENSE_PULL_RESULTS)[number];

export interface LicensePullResult {
  result: LicensePullResultCode;
  /** License id of the sealed license (null when none was opened). */
  licenseId: string | null;
  /** Error code when REJECTED (e.g. LICENSE_CUSTOMER_MISMATCH). */
  code: string | null;
  /** The site recorded the answer for the panel (`POST /api/licencia`). */
  acknowledged: boolean;
}
