import { Global, type MiddlewareConsumer, Module, type NestModule } from '@nestjs/common';
import { AcademyContextMiddleware } from './academy-context.middleware.js';
import { AcademyDirectory } from './academy-directory.service.js';
import { AcademyJobs } from './academy-jobs.service.js';
import { DeploymentAcademy } from './deployment-academy.service.js';
import { PrismaService } from './prisma.service.js';

@Global()
@Module({
  providers: [
    PrismaService,
    DeploymentAcademy,
    AcademyDirectory,
    AcademyJobs,
    AcademyContextMiddleware,
  ],
  exports: [PrismaService, DeploymentAcademy, AcademyDirectory, AcademyJobs],
})
export class PrismaModule implements NestModule {
  /** B39: every route runs inside an academy scope (AsyncLocalStorage). */
  configure(consumer: MiddlewareConsumer): void {
    consumer.apply(AcademyContextMiddleware).forRoutes('*');
  }
}
