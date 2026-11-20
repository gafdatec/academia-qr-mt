import type { GuardianDto, GuardianUpdateInput } from '@alq/shared';
import { z } from 'zod';
import { emailField, optionalTextField, textField } from '@/lib/validation/fields';
import { checkDocument, documentNumberField, documentTypeField, phoneField } from './person-fields';

/**
 * Staff edit of a guardian (B6 `GuardianUpdateSchema`). Consents are not part of this form:
 * they have their own actions (the data consent can only be recorded, never withdrawn).
 */
export const guardianEditFormSchema = z
  .object({
    firstName: textField('los nombres', 2, 80),
    lastName: textField('los apellidos', 2, 80),
    documentType: documentTypeField,
    documentNumber: documentNumberField,
    phone: phoneField,
    email: emailField,
    address: optionalTextField(5, 200),
    notifyByEmail: z.boolean(),
  })
  .superRefine((value, ctx) => checkDocument(value, ctx));
export type GuardianEditFormInput = z.input<typeof guardianEditFormSchema>;
export type GuardianEditFormData = z.output<typeof guardianEditFormSchema>;

export function guardianEditValues(guardian: GuardianDto): GuardianEditFormInput {
  return {
    firstName: guardian.firstName,
    lastName: guardian.lastName,
    documentType: guardian.documentType,
    documentNumber: guardian.documentNumber,
    phone: guardian.phone,
    email: guardian.email,
    address: guardian.address ?? '',
    notifyByEmail: guardian.notifyByEmail,
  };
}

/** Changed fields only; the document pair travels together. A new email renames the login. */
export function toGuardianUpdatePayload(
  guardian: GuardianDto,
  data: GuardianEditFormData,
): GuardianUpdateInput {
  const patch: GuardianUpdateInput = {};
  if (data.firstName !== guardian.firstName) patch.firstName = data.firstName;
  if (data.lastName !== guardian.lastName) patch.lastName = data.lastName;
  if (
    data.documentType !== guardian.documentType ||
    data.documentNumber !== guardian.documentNumber
  ) {
    patch.documentType = data.documentType;
    patch.documentNumber = data.documentNumber;
  }
  if (data.phone !== guardian.phone) patch.phone = data.phone;
  if (data.email !== guardian.email) patch.email = data.email;
  if (data.address !== guardian.address) patch.address = data.address;
  if (data.notifyByEmail !== guardian.notifyByEmail) patch.notifyByEmail = data.notifyByEmail;
  return patch;
}
