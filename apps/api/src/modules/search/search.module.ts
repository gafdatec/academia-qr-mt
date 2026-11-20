import { Module } from '@nestjs/common';
import { SearchController } from './search.controller.js';
import { SearchService } from './search.service.js';

/** B12 · smart search (ARQUITECTURA §7.7). */
@Module({ controllers: [SearchController], providers: [SearchService] })
export class SearchModule {}
