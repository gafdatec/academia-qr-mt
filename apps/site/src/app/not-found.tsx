import { Logo } from '@/components/Logo';

export default function NotFound() {
  return (
    <main className="not-found">
      <Logo />
      <h1>Esta página no existe.</h1>
      <p>Puede que el enlace esté mal escrito o que la página se haya movido.</p>
      <a className="btn btn-brand" href="/">
        Ir al inicio
      </a>
    </main>
  );
}
