import Link from 'next/link';
import type { ReactNode } from 'react';
import { Button } from '@/components/ui/button';

/** 404 of a record: missing, deleted, or out of the admin's scope (the API does not say which). */
export function RecordNotFound({ backHref, children }: { backHref: string; children: ReactNode }) {
  return (
    <div className="mx-auto max-w-lg space-y-4 rounded-xl border border-line bg-surface p-8 text-center">
      <p className="text-muted">{children}</p>
      <Button asChild variant="secondary">
        <Link href={backHref}>Volver a la lista</Link>
      </Button>
    </div>
  );
}
