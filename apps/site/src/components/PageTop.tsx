import { WA_TRIAL } from '@/content/site';
import { Logo } from './Logo';

/** F32 · simple top bar of the inner pages (registro, aviso de privacidad). */
export function PageTop() {
  return (
    <header className="page-top">
      <div className="wrap page-top-in">
        <a href="/" aria-label="Acadexy, inicio">
          <Logo />
        </a>
        <a href={WA_TRIAL} target="_blank" rel="noopener">
          ¿Dudas? WhatsApp
        </a>
      </div>
    </header>
  );
}
