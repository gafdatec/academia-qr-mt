import Link from 'next/link';
import { Button } from '@/components/ui/button';

export default function NotFound() {
  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center gap-4 px-6">
      <h1 className="text-2xl font-bold text-heading">Esta página no existe</h1>
      <p className="text-muted">Revisa la dirección o vuelve al inicio.</p>
      <Button asChild className="self-start">
        <Link href="/">Ir al inicio</Link>
      </Button>
    </main>
  );
}
