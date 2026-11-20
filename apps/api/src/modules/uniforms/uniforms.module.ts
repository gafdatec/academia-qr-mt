import { Module } from '@nestjs/common';
import { UniformsController } from './uniforms.controller.js';
import { UniformsService } from './uniforms.service.js';

/** B13 · uniform deliveries (entrega de uniforme). */
@Module({ controllers: [UniformsController], providers: [UniformsService] })
export class UniformsModule {}
