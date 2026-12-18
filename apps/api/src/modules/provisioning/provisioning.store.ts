import {
  AcademyTransferError,
  deleteScopedAcademy,
  exportAcademy,
  type Prisma,
} from '@alq/database';
import {
  POOL_RESERVED_SLUG,
  type ProvisionAcademy,
  type ProvisionedAcademyDto,
  ProvisionedAcademySchema,
  type ProvisionedBrand,
  type ProvisionedState,
  type ProvisioningConflict,
  type PurgeAcademy,
  TRIAL_DAYS,
} from '@alq/shared';
import { HttpStatus, Injectable } from '@nestjs/common';
import { AppException } from '../../common/errors/app.exception.js';
import { PrismaService } from '../../infra/prisma/prisma.service.js';

type Db = Pick<Prisma.TransactionClient, '$queryRaw'>;
type WriteResult = 'OK' | 'NOT_FOUND' | 'DELETING';

export const academyNotFound = () =>
  new AppException(HttpStatus.NOT_FOUND, 'ACADEMY_NOT_FOUND', { detail: 'Academy not found.' });

export const conflict = (reason: ProvisioningConflict, detail: string) =>
  new AppException(HttpStatus.CONFLICT, 'CONFLICT', { detail, extensions: { reason } });

/**
 * PB14 · the only caller of the `alq_provision_*` functions (SECURITY DEFINER): the API has no
 * write grant on `academies`. Every write runs in a transaction of the service.
 */
@Injectable()
export class ProvisioningStore {
  constructor(private readonly prisma: PrismaService) {}

  async list(): Promise<ProvisionedAcademyDto[]> {
    const rows = await this.prisma.client.$queryRaw<{ a: unknown }[]>`
      SELECT a FROM public.alq_provision_read() AS a`;
    return rows
      .map((row) => ProvisionedAcademySchema.parse(row.a))
      .filter((academy) => academy.slug !== POOL_RESERVED_SLUG);
  }

  async get(id: string, db: Db = this.prisma.client): Promise<ProvisionedAcademyDto> {
    const rows = await db.$queryRaw<{ a: unknown }[]>`
      SELECT a FROM public.alq_provision_read(${id}::uuid) AS a`;
    if (!rows[0]) throw academyNotFound();
    return ProvisionedAcademySchema.parse(rows[0].a);
  }

  /** Id of the academy, and whether it is new. */
  async create(db: Db, input: ProvisionAcademy): Promise<{ id: string; created: boolean }> {
    const rows = await db.$queryRaw<{ result: string; id: string | null }[]>`
      SELECT result, id::text AS id FROM public.alq_provision_create(
        ${input.academyId}::uuid, ${input.slug}, ${input.signupId}::uuid,
        ${JSON.stringify(input.brand)}::jsonb, ${JSON.stringify(input.state)}::jsonb,
        ${TRIAL_DAYS}::int)`;
    const row = rows[0];
    if (!row?.id) throw conflict('SLUG_TAKEN', 'That subdomain belongs to another academy.');
    return { id: row.id, created: row.result === 'OK' };
  }

  async brand(db: Db, id: string, brand: ProvisionedBrand): Promise<void> {
    this.check(
      await db.$queryRaw`
        SELECT public.alq_provision_brand(${id}::uuid, ${JSON.stringify(brand)}::jsonb) AS r`,
    );
  }

  async state(db: Db, id: string, state: ProvisionedState): Promise<void> {
    this.check(
      await db.$queryRaw`
        SELECT public.alq_provision_state(${id}::uuid, ${JSON.stringify(state)}::jsonb) AS r`,
    );
  }

  async logo(db: Db, id: string, path: string | null): Promise<void> {
    this.check(await db.$queryRaw`SELECT public.alq_provision_logo(${id}::uuid, ${path}) AS r`);
  }

  async mark(db: Db, id: string, deleting: boolean): Promise<void> {
    this.check(await db.$queryRaw`SELECT public.alq_provision_mark(${id}::uuid, ${deleting}) AS r`);
  }

  /** In the scope of the academy: RLS only shows its rows. */
  async exportTo(path: string, slug: string, redact: boolean): Promise<void> {
    await this.onConnection((client) => exportAcademy(client, { slug, path, redact }));
  }

  /** In the scope of the academy. Returns the rows deleted. */
  purge(id: string, input: PurgeAcademy, removeFiles: () => Promise<void>): Promise<number> {
    return this.onConnection((client) =>
      deleteScopedAcademy(client, { academyId: id, ...input, removeFiles }),
    );
  }

  private async onConnection<T>(
    fn: (client: Awaited<ReturnType<PrismaService['pool']['connect']>>) => Promise<T>,
  ): Promise<T> {
    const client = await this.prisma.pool.connect();
    try {
      return await fn(client);
    } catch (error) {
      if (!(error instanceof AcademyTransferError)) throw error;
      if (error.code === 'NOT_FOUND') throw academyNotFound();
      if (error.code === 'NOT_MARKED') {
        throw conflict('NOT_DELETING', 'The academy is not marked for deletion.');
      }
      if (error.code === 'MISMATCH') {
        throw conflict('COPY_MISMATCH', 'The academy changed after the copy: export it again.');
      }
      throw error;
    } finally {
      client.release();
    }
  }

  private check(rows: unknown): void {
    const result = (rows as { r: WriteResult }[])[0]?.r;
    if (result === 'OK') return;
    if (result === 'DELETING') throw conflict('DELETING', 'The academy is being deleted.');
    throw academyNotFound();
  }
}
