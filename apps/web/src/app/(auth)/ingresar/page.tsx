import type { Metadata } from 'next';
import { InstallAppCard } from '@/components/pwa/install-app-card';
import { LoginForm } from './login-form';

export const metadata: Metadata = { title: 'Ingresar' };

export default function LoginPage() {
  return (
    <>
      <LoginForm />
      {/* F38: visible install button (hidden when installed or not installable). */}
      <InstallAppCard className="mt-8" />
    </>
  );
}
