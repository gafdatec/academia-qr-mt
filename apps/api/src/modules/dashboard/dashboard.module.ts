import { Module } from '@nestjs/common';
import { DashboardController } from './dashboard.controller.js';
import { DashboardService } from './dashboard.service.js';

/** B12 · admin dashboard (ARQUITECTURA §9). */
@Module({ controllers: [DashboardController], providers: [DashboardService] })
export class DashboardModule {}
