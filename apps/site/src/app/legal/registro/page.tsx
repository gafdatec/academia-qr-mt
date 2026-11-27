import type { Metadata } from 'next';
import { PageTop } from '@/components/PageTop';
import { SIGNUP_PRIVACY } from '@/content/signup-privacy';

export const metadata: Metadata = {
  title: 'Aviso de privacidad del registro | Acadexy',
  description: 'Cómo trata Gafda E.I.R.L. los datos del formulario de registro de Acadexy.',
  alternates: { canonical: '/legal/registro' },
};

export default function SignupPrivacyPage() {
  return (
    <>
      <PageTop />
      <main id="contenido" className="legal-doc">
        <h1>Aviso de privacidad del registro</h1>
        <p>
          Versión {SIGNUP_PRIVACY.version} · {SIGNUP_PRIVACY.updated}
        </p>
        {SIGNUP_PRIVACY.sections.map((s) => (
          <section key={s.title}>
            <h2>{s.title}</h2>
            {s.body.map((p) => (
              <p key={p}>{p}</p>
            ))}
          </section>
        ))}
        <p>
          <a className="btn btn-brand" href="/registro">
            Volver al registro
          </a>
        </p>
      </main>
    </>
  );
}
