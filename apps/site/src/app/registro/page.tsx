import type { Metadata } from 'next';
import { PageTop } from '@/components/PageTop';
import { SignupForm } from '@/components/signup/SignupForm';

export const metadata: Metadata = {
  title: 'Registra tu academia | Acadexy',
  description:
    'Deja los datos de tu academia para empezar la prueba gratis o contratar Acadexy: asistencia con QR, cuotas y portal de familias.',
  alternates: { canonical: '/registro' },
};

export default function RegistroPage() {
  return (
    <>
      <PageTop />
      <main id="contenido" className="signup-page">
        <div className="signup-wrap">
          <SignupForm />
        </div>
      </main>
    </>
  );
}
