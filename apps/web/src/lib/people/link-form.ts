import type { GuardianRelationshipName, StudentGuardianDto } from '@alq/shared';
import { z } from 'zod';
import { emptyGuardianEntry, type GuardianEntryInput, guardianEntrySchema } from './guardian-entry';
import { relationshipField } from './person-fields';

/** Add a guardian to an existing student (`POST /students/:id/guardians`). */
export const linkAddFormSchema = z.object({ guardian: guardianEntrySchema });
export type LinkAddFormInput = z.input<typeof linkAddFormSchema>;
export type LinkAddFormData = z.output<typeof linkAddFormSchema>;

export function newLinkValues(): LinkAddFormInput {
  return { guardian: emptyGuardianEntry() };
}

/** Edit a link: relationship and notifications (promoting is its own action). */
export const linkEditFormSchema = z.object({
  relationship: relationshipField,
  receivesNotifications: z.boolean(),
});
export type LinkEditFormInput = z.input<typeof linkEditFormSchema>;
export type LinkEditFormData = z.output<typeof linkEditFormSchema>;

export function linkEditValues(link: StudentGuardianDto): LinkEditFormInput {
  return { relationship: link.relationship, receivesNotifications: link.receivesNotifications };
}

export interface LinkPatch {
  relationship?: GuardianRelationshipName;
  receivesNotifications?: boolean;
  isPrimary?: true;
}

export function toLinkPatch(link: StudentGuardianDto, data: LinkEditFormData): LinkPatch {
  const patch: LinkPatch = {};
  if (data.relationship !== link.relationship) patch.relationship = data.relationship;
  if (data.receivesNotifications !== link.receivesNotifications) {
    patch.receivesNotifications = data.receivesNotifications;
  }
  return patch;
}

export type { GuardianEntryInput };
