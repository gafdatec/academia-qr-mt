import { Module } from '@nestjs/common';
import {
  ClassCancellationsController,
  ClassCancellationsQueryService,
  StudentMakeupCreditsController,
} from './class-cancellations.controller.js';
import { ClassCancellationsService } from './class-cancellations.service.js';

/** B10 · classes cancelled by the academy and makeup credits (ARQUITECTURA §7.3). */
@Module({
  controllers: [ClassCancellationsController, StudentMakeupCreditsController],
  providers: [ClassCancellationsService, ClassCancellationsQueryService],
})
export class ClassCancellationsModule {}
