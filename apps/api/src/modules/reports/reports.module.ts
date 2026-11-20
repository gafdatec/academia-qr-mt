import { Module } from '@nestjs/common';
import { ReportsController } from './reports.controller.js';
import { ReportsService } from './reports.service.js';

/** B12 · reports and exports (CSV / XLSX), decision 19. */
@Module({ controllers: [ReportsController], providers: [ReportsService] })
export class ReportsModule {}
