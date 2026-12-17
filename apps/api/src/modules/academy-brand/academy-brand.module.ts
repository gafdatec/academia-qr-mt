import { Module } from '@nestjs/common';
import { AcademyBrandController } from './academy-brand.controller.js';
import { AcademyBrandService } from './academy-brand.service.js';

@Module({ controllers: [AcademyBrandController], providers: [AcademyBrandService] })
export class AcademyBrandModule {}
