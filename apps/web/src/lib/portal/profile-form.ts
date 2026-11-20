import type { GuardianDto, GuardianSelfUpdateData } from '@alq/shared';
import { z } from 'zod';
import { phoneField } from '@/lib/people/person-fields';
import { optionalTextField } from '@/lib/validation/fields';

/**
 * "Mi perfil" of a guardian (B6 `GuardianSelfUpdateSchema`): phone, address and the email
 * switch. Name, document and email belong to the academy (the email is the login). The image
 * consent is a separate, confirmed action.
 */
export const profileFormSchema = z.object({
  phone: phoneField,
  address: optionalTextField(5, 200),
  notifyByEmail: z.boolean(),
});
export type ProfileFormInput = z.input<typeof profileFormSchema>;
export type ProfileFormData = z.output<typeof profileFormSchema>;

export function profileValues(guardian: GuardianDto): ProfileFormInput {
  return {
    phone: guardian.phone,
    address: guardian.address ?? '',
    notifyByEmail: guardian.notifyByEmail,
  };
}

/** Changed fields only; an empty object means "nothing to save" (no request). */
export function toProfilePatch(
  guardian: GuardianDto,
  data: ProfileFormData,
): Partial<GuardianSelfUpdateData> {
  const patch: Partial<GuardianSelfUpdateData> = {};
  if (data.phone !== guardian.phone) patch.phone = data.phone;
  if (data.address !== guardian.address) patch.address = data.address;
  if (data.notifyByEmail !== guardian.notifyByEmail) patch.notifyByEmail = data.notifyByEmail;
  return patch;
}
