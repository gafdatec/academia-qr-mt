import { Module } from '@nestjs/common';
import { FeePlansController } from './fee-plans.controller.js';
import { FeePlansService } from './fee-plans.service.js';

@Module({ controllers: [FeePlansController], providers: [FeePlansService] })
export class FeePlansModule {}
