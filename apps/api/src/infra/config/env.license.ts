import { LICENSE_DELIVERY_TOKEN_RE } from '@alq/shared';
import { z } from 'zod';

/**
 * B32 (decision 66) · automatic license delivery. Optional: without LICENSE_DELIVERY_TOKEN nothing
 * is pulled and the license is pasted in "Mi plan" (or set as LICENSE_TOKEN), as before.
 */
export const licenseDeliveryEnvShape = {
  /**
   * Delivery token of this installation (Panel Acadexy → "Token de entrega"): authenticates the
   * pull and opens the license sealed for this INSTANCE_ID. A secret: never logged.
   */
  LICENSE_DELIVERY_TOKEN: z
    .string()
    .regex(LICENSE_DELIVERY_TOKEN_RE, { message: 'must be 43 base64url characters' })
    .optional(),
  /** Where the daily maintenance job pulls it (Pages Function of the site), https only. */
  LICENSE_DELIVERY_URL: z
    .url({ protocol: /^https$/, message: 'must be an https URL' })
    .max(200)
    .refine((v) => !new URL(v).search && !new URL(v).hash, 'must not have a query or a hash')
    .default('https://acadexy.app/api/licencia'),
};
