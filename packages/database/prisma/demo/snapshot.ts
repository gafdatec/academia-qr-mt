// B34 · What the demo keeps from the development database: the system admin (same login and
// password hash), the academy's legal profile, the license in force, the plan catalog and the
// admin's latest acceptance of each legal document. Nothing else crosses over.
// B38: also the academy row (dedicated deployment: the only one), with the same id.
import type {
  Academy,
  AcademyProfile,
  LegalAcceptance,
  LegalPublication,
  PlanCatalogState,
  Prisma,
  PrismaClient,
  SubscriptionLicense,
  SubscriptionState,
  User,
} from '../../src/generated/prisma/client.js';
import type { Tx } from '../seed/types.js';

export interface DemoSnapshot {
  academy: Academy;
  admin: User;
  profile: AcademyProfile | null;
  license: SubscriptionLicense | null;
  subscription: SubscriptionState | null;
  catalog: PlanCatalogState | null;
  publications: LegalPublication[];
  acceptances: LegalAcceptance[];
}

export async function readSnapshot(
  source: PrismaClient,
  adminEmail: string,
): Promise<DemoSnapshot> {
  const username = adminEmail.trim().toLowerCase();
  // B38: the development database is a dedicated deployment (one academy).
  const academies = await source.academy.findMany({ take: 2 });
  const academy = academies[0];
  if (!academy || academies.length > 1) {
    throw new Error('demo: the development database must have exactly one academy');
  }
  const admin = await source.user.findFirst({ where: { academyId: academy.id, username } });
  if (admin?.role !== 'SYSTEM_ADMIN' || admin.deletedAt) {
    throw new Error(`demo: ${username} is not an active system admin of the development database`);
  }
  const all = await source.legalAcceptance.findMany({
    where: { userId: admin.id },
    orderBy: { acceptedAt: 'desc' },
  });
  const latest = new Map<string, LegalAcceptance>();
  for (const a of all) if (!latest.has(a.documentId)) latest.set(a.documentId, a);
  return {
    academy,
    admin,
    profile: await source.academyProfile.findUnique({ where: { academyId: academy.id } }),
    license: await source.subscriptionLicense.findFirst({ orderBy: { issuedAt: 'desc' } }),
    subscription: await source.subscriptionState.findUnique({ where: { academyId: academy.id } }),
    catalog: await source.planCatalogState.findUnique({ where: { id: 1 } }),
    publications: await source.legalPublication.findMany(),
    acceptances: [...latest.values()].sort(
      (a, b) => a.acceptedAt.getTime() - b.acceptedAt.getTime(),
    ),
  };
}

export interface RestoreOptions {
  /** Shown as the academy's legal name in "Mi plan" (the document number is kept: the license needs it). */
  academyName?: string;
}

/**
 * Contact data shown in the demo instead of the real one (B34 audit M-01/M-02): the demo is
 * shown to prospects. Only the customer type and document stay, because the license checks them.
 */
export const DEMO_CONTACT = {
  address: 'Av. Demostración 123, Lima (dirección de demostración)',
  email: 'contacto@example.com',
  phone: '+51900000000',
  representativeName: 'Representante Demo',
  representativeDocumentType: 'DNI',
  representativeDocumentNumber: '10000000',
} as const;

type DemoProfile = Omit<AcademyProfile, 'academyId' | 'updatedAt' | 'updatedById'>;

export function demoProfile(profile: AcademyProfile, academyName?: string): DemoProfile {
  const company = profile.customerType === 'COMPANY';
  return {
    customerType: profile.customerType,
    legalName: academyName?.trim() || profile.legalName,
    documentType: profile.documentType,
    documentNumber: profile.documentNumber,
    address: DEMO_CONTACT.address,
    email: DEMO_CONTACT.email,
    phone: DEMO_CONTACT.phone,
    representativeName: company ? DEMO_CONTACT.representativeName : null,
    representativeDocumentType: company ? DEMO_CONTACT.representativeDocumentType : null,
    representativeDocumentNumber: company ? DEMO_CONTACT.representativeDocumentNumber : null,
  };
}

export async function restoreSnapshot(
  tx: Tx,
  snap: DemoSnapshot,
  opts: RestoreOptions,
): Promise<void> {
  const { academy, admin } = snap;
  // B38: the academy first (its trigger creates subscription_state and whatsapp_settings).
  await tx.academy.create({
    data: {
      id: academy.id,
      slug: academy.slug,
      name: opts.academyName?.trim() || academy.name,
      status: academy.status,
      plan: academy.plan,
      studentLimit: academy.studentLimit,
      trialEndsAt: academy.trialEndsAt,
      paidUntil: academy.paidUntil,
      sport: academy.sport,
      createdAt: academy.createdAt,
    },
  });
  await tx.user.create({
    data: {
      id: admin.id,
      username: admin.username,
      email: admin.email,
      passwordHash: admin.passwordHash,
      role: 'SYSTEM_ADMIN',
      firstName: admin.firstName,
      lastName: admin.lastName,
      phone: null, // not needed to sign in; never shown to prospects (audit M-01)
      mustChangePassword: admin.mustChangePassword,
      createdAt: admin.createdAt,
    },
  });
  const profile = snap.profile ? demoProfile(snap.profile, opts.academyName) : null;
  if (profile) await tx.academyProfile.create({ data: { ...profile, updatedById: admin.id } });
  if (snap.license) {
    await tx.subscriptionLicense.create({ data: { ...snap.license, activatedById: admin.id } });
  }
  if (snap.subscription) {
    await tx.subscriptionState.update({
      where: { academyId: academy.id },
      data: { trialStartedAt: snap.subscription.trialStartedAt },
    });
  }
  if (snap.catalog) await tx.planCatalogState.create({ data: snap.catalog });
  if (snap.publications.length > 0)
    await tx.legalPublication.createMany({ data: snap.publications });
  for (const a of snap.acceptances) {
    // The accepted text and version stay; the profile copied with it is the demo one (audit M-02).
    const snapshot = profile ?? { legalName: opts.academyName?.trim() || 'Academia demo' };
    await tx.legalAcceptance.create({
      data: { ...a, profileSnapshot: snapshot as Prisma.InputJsonValue },
    });
  }
}
