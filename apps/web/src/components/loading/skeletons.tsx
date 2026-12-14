import { cn } from '@/lib/utils';
import { LoadingRegion, Skeleton } from './skeleton';

/**
 * F38 (M1) · placeholders shaped like the real content, so the page does not jump when the data
 * arrives. Each one takes the loading message that the screen used to give its spinner.
 */
interface SkeletonProps {
  label: string;
  className?: string;
}

const CARD = 'rounded-xl border border-line bg-surface';

/** Stable keys for placeholder rows (they never reorder; biome forbids index keys). */
const SLOTS = ['s1', 's2', 's3', 's4', 's5', 's6', 's7', 's8', 's9', 's10'] as const;
const slots = (count: number) => SLOTS.slice(0, Math.min(count, SLOTS.length));

/** Lists of people and records (`ul.divide-y` inside a card): avatar, two lines, a badge. */
export function ListSkeleton({ label, rows = 6, className }: SkeletonProps & { rows?: number }) {
  return (
    <LoadingRegion label={label} className={className}>
      <Skeleton className="mb-4 h-4 w-24" />
      <ul className={cn(CARD, 'divide-y divide-line overflow-hidden')}>
        {slots(rows).map((slot, i) => (
          <li key={slot} className="flex min-h-[4.5rem] items-center gap-3 px-4 py-3">
            <Skeleton className="size-10 shrink-0 rounded-full" />
            <div className="min-w-0 flex-1 space-y-2">
              <Skeleton className={cn('h-4', i % 2 === 0 ? 'w-1/2' : 'w-2/5')} />
              <Skeleton className="h-3 w-1/3" />
            </div>
            <Skeleton className="hidden h-6 w-20 rounded-full sm:block" />
          </li>
        ))}
      </ul>
    </LoadingRegion>
  );
}

/** Grids of cards (sites, plans). */
export function CardGridSkeleton({
  label,
  cards = 4,
  className,
}: SkeletonProps & { cards?: number }) {
  return (
    <LoadingRegion label={label} className={className}>
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
        {slots(cards).map((slot) => (
          <div key={slot} className={cn(CARD, 'space-y-3 p-5')}>
            <Skeleton className="h-5 w-2/3" />
            <Skeleton className="h-3 w-full" />
            <Skeleton className="h-3 w-4/5" />
            <div className="flex gap-2 pt-2">
              <Skeleton className="h-6 w-20 rounded-full" />
              <Skeleton className="h-6 w-16 rounded-full" />
            </div>
          </div>
        ))}
      </div>
    </LoadingRegion>
  );
}

/** Admin panel (F34): KPI tiles, two charts and a side list. */
export function DashboardSkeleton({ label, className }: SkeletonProps) {
  return (
    <LoadingRegion label={label} className={className}>
      <div className="space-y-4">
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {slots(4).map((slot) => (
            <div key={slot} className={cn(CARD, 'space-y-3 p-4')}>
              <Skeleton className="h-3 w-1/2" />
              <Skeleton className="h-7 w-2/3" />
              <Skeleton className="h-3 w-1/3" />
            </div>
          ))}
        </div>
        <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
          <ChartBlock className="xl:col-span-2" />
          <ChartBlock />
        </div>
      </div>
    </LoadingRegion>
  );
}

function ChartBlock({ className }: { className?: string }) {
  const bars = { b1: 45, b2: 70, b3: 55, b4: 85, b5: 60, b6: 75, b7: 40 };
  return (
    <div className={cn(CARD, 'space-y-4 p-4', className)}>
      <Skeleton className="h-4 w-40" />
      <div className="flex h-48 items-end gap-2">
        {Object.entries(bars).map(([key, height]) => (
          <Skeleton key={key} className="flex-1 rounded-b-none" style={{ height: `${height}%` }} />
        ))}
      </div>
    </div>
  );
}

/** Records (student, guardian, group, receipt): header with photo, work column and side column. */
export function RecordSkeleton({ label, className }: SkeletonProps) {
  return (
    <LoadingRegion label={label} className={className}>
      <div className="space-y-6">
        <div className="flex items-center gap-4">
          <Skeleton className="size-16 shrink-0 rounded-full" />
          <div className="flex-1 space-y-2">
            <Skeleton className="h-6 w-1/2 max-w-xs" />
            <Skeleton className="h-4 w-1/3 max-w-52" />
          </div>
        </div>
        <div className="grid grid-cols-1 gap-6 xl:grid-cols-[minmax(0,1fr)_24rem]">
          <div className="space-y-4">
            {slots(2).map((slot) => (
              <div key={slot} className={cn(CARD, 'space-y-3 p-5')}>
                <Skeleton className="h-5 w-40" />
                <Skeleton className="h-3 w-full" />
                <Skeleton className="h-3 w-5/6" />
                <Skeleton className="h-3 w-2/3" />
              </div>
            ))}
          </div>
          <div className={cn(CARD, 'space-y-3 p-5')}>
            <Skeleton className="h-5 w-32" />
            <Skeleton className="aspect-square w-full" />
          </div>
        </div>
      </div>
    </LoadingRegion>
  );
}

/** Family QR screen: the code's square and its caption. */
export function QrSkeleton({ label, className }: SkeletonProps) {
  return (
    <LoadingRegion label={label} className={className}>
      <div className="mx-auto flex max-w-xs flex-col items-center gap-4 py-6">
        <Skeleton className="aspect-square w-full max-w-64 rounded-xl" />
        <Skeleton className="h-5 w-2/3" />
        <Skeleton className="h-3 w-1/2" />
      </div>
    </LoadingRegion>
  );
}

/** Whole page while a route of the shell loads (`loading.tsx`): title, filters and a list. */
export function PageSkeleton({ label, className }: SkeletonProps) {
  return (
    <div className={cn('space-y-6', className)}>
      <div className="alq-loading-in space-y-2" aria-hidden="true">
        <Skeleton className="h-8 w-56" />
        <Skeleton className="h-4 w-80 max-w-full" />
      </div>
      <ListSkeleton label={label} rows={5} />
    </div>
  );
}
