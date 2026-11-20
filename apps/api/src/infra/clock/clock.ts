import { Global, Injectable, Module } from '@nestjs/common';

/**
 * Source of "now" for business rules that depend on the wall clock (attendance windows,
 * lateness). Tests replace it with `vi.spyOn(app.get(Clock), 'now')`; production code never
 * changes it.
 */
@Injectable()
export class Clock {
  now(): Date {
    return new Date();
  }
}

@Global()
@Module({ providers: [Clock], exports: [Clock] })
export class ClockModule {}
