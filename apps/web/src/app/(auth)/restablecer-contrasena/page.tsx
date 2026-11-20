import type { Metadata } from 'next';
import { Suspense } from 'react';
import { Spinner } from '@/components/ui/spinner';
import { ResetPasswordForm } from './reset-password-form';

export const metadata: Metadata = {
  title: 'Nueva contraseña',
  // The link carries a one-time token: never leak it in the Referer header.
  referrer: 'no-referrer',
};

export default function ResetPasswordPage() {
  return (
    <Suspense
      fallback={
        <div className="flex justify-center py-16 text-heading">
          <Spinner className="size-8" label="Cargando" />
        </div>
      }
    >
      <ResetPasswordForm />
    </Suspense>
  );
}
