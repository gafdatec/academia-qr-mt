import { Module } from '@nestjs/common';
import { ImportsController } from './imports.controller.js';
import { ImportsService } from './imports.service.js';

/** B15 · bulk load of students and guardians from the client's Excel. */
@Module({ controllers: [ImportsController], providers: [ImportsService] })
export class ImportsModule {}
