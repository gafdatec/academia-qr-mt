import { type SearchQuery, SearchQuerySchema, type SearchResponse } from '@alq/shared';
import { Controller, Get, Query } from '@nestjs/common';
import type { AccessContext } from '../../common/auth/access-context.js';
import { Ctx, Permission } from '../../common/auth/decorators.js';
import { RateLimit } from '../../common/rate-limit/rate-limit.guard.js';
import { SearchService } from './search.service.js';

/** Smart search of students and guardians (staff, site scope with `x-site-id`). */
@Controller('search')
export class SearchController {
  constructor(private readonly search: SearchService) {}

  @Get()
  @Permission('search', 'read')
  @RateLimit({ name: 'search', limit: 300, windowSeconds: 900, by: 'user' })
  find(
    @Ctx() ctx: AccessContext,
    @Query({ schema: SearchQuerySchema }) query: SearchQuery,
  ): Promise<SearchResponse> {
    return this.search.search(ctx, query);
  }
}
