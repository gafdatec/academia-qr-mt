import { type AuditLogQuery, AuditLogQuerySchema } from '@alq/shared';
import { Controller, Get, Query } from '@nestjs/common';
import { Permission } from '../../common/auth/decorators.js';
import { AuditService } from './audit.service.js';

@Controller('audit-logs')
export class AuditController {
  constructor(private readonly audit: AuditService) {}

  /** SYSTEM_ADMIN and GENERAL_ADMIN (read-only). Newest first, paginated. */
  @Get()
  @Permission('audit', 'read')
  list(@Query({ schema: AuditLogQuerySchema }) query: AuditLogQuery) {
    return this.audit.list(query);
  }
}
