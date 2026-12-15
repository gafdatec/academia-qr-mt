// B40 · keeps Prisma's data loader inside the academy of each query.
//
// Prisma queues `findUnique` calls and batch transactions (`$transaction([...])`) and dispatches
// everything queued in a tick from ONE callback, which runs in the async context of the first
// query. With two academies in the same tick, the queries of the second one reached AcademyPool
// with the first one's scope: RLS answered null (a valid session became a 401). Two changes:
//   · the batch key starts with the academy, so queries of two academies are never compacted;
//   · each batch runs in the async context of the query that created it.
// Uses two internals of the Prisma runtime (pinned in the lockfile). If an upgrade moves them
// this throws at boot, and tenant-rls.int.spec.ts ("same tick") checks the behaviour.
import { AsyncLocalStorage } from 'node:async_hooks';
import { academySetting } from './tenant-context.js';

interface LoaderOptions {
  batchBy(request: object): string | undefined;
  singleLoader(request: object): Promise<unknown>;
  batchLoader(requests: object[]): Promise<unknown>;
}

export function isolateBatches(client: object): void {
  const options = (
    client as { _requestHandler?: { dataloader?: { options?: Partial<LoaderOptions> } } }
  )._requestHandler?.dataloader?.options;
  if (
    typeof options?.batchBy !== 'function' ||
    typeof options.singleLoader !== 'function' ||
    typeof options.batchLoader !== 'function'
  ) {
    throw new Error('isolateBatches: the Prisma data loader changed (check tenant-batching.ts)');
  }
  const { batchBy, singleLoader, batchLoader } = options as LoaderOptions;
  const contexts = new WeakMap<object, ReturnType<typeof AsyncLocalStorage.snapshot>>();
  const inContext = <T>(request: object | undefined, fn: () => T): T => {
    const run = request && contexts.get(request);
    return run ? run(fn) : fn();
  };
  options.batchBy = (request) => {
    const key = batchBy(request);
    if (!key) return key; // not queued: it already runs in the caller's context
    contexts.set(request, AsyncLocalStorage.snapshot());
    return `${academySetting()}|${key}`;
  };
  options.singleLoader = (request) => inContext(request, () => singleLoader(request));
  options.batchLoader = (requests) => inContext(requests[0], () => batchLoader(requests));
}
