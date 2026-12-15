import { Global, type MiddlewareConsumer, Module, type NestModule } from '@nestjs/common';
import { AcademyContextMiddleware } from './academy-context.middleware.js';
import { DeploymentAcademy } from './deployment-academy.service.js';
import { PrismaService } from './prisma.service.js';

@Global()
@Module({
  providers: [PrismaService, DeploymentAcademy, AcademyContextMiddleware],
  exports: [PrismaService, DeploymentAcademy],
})
export class PrismaModule implements NestModule {
  /** B39: every route runs inside an academy scope (AsyncLocalStorage). */
  configure(consumer: MiddlewareConsumer): void {
    consumer.apply(AcademyContextMiddleware).forRoutes('*');
  }
}
