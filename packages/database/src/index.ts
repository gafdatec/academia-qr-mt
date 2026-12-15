export {
  type CreatePrismaClientOptions,
  createPrismaClient,
  createTenantPrismaClient,
  type TenantPrismaClient,
} from './client.js';
export * from './generated/prisma/client.js';
export {
  AcademyContextError,
  type AcademyScope,
  academySetting,
  bindAcademy,
  currentAcademyScope,
  requireAcademyId,
  runGlobal,
  runInAcademy,
  runInRequestScope,
  setTestFallbackAcademy,
} from './tenant-context.js';
export { AcademyPool, type AcademyPoolStats } from './tenant-pool.js';
