// B38 (ADR-0001): the academy (tenant) a query runs for.
//
// Until B39 adds the request context (AsyncLocalStorage + Prisma extension), the database
// decides: alq_current_academy() returns the `app.academy_id` setting of the transaction or,
// when it is not set, the only academy of a dedicated deployment (it raises with two or more,
// so a pool deployment can never silently write into the wrong academy).
// B39 replaces the callers of this helper with the context value.

/** Anything that can run a tagged raw query: the client or a transaction client. */
export interface RawQueryable {
  $queryRaw<T = unknown>(query: TemplateStringsArray, ...values: unknown[]): PromiseLike<T>;
}

/** The current academy id (uuid). Throws when the database cannot tell (pool without context). */
export async function currentAcademyId(db: RawQueryable): Promise<string> {
  const rows = await db.$queryRaw<
    { id: string | null }[]
  >`SELECT public.alq_current_academy()::text AS id`;
  const id = rows[0]?.id;
  if (!id) throw new Error('currentAcademyId: no academy for this connection');
  return id;
}
