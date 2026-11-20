/**
 * Reads a query parameter straight from the address bar. Used at event time instead of
 * the useSearchParams hook, which would turn a static page into a client-only render (blank HTML
 * until the JavaScript loads — bad on a slow connection at the field).
 */
export function readSearchParam(name: string): string | null {
  if (typeof window === 'undefined') return null;
  return new URLSearchParams(window.location.search).get(name);
}

/**
 * Hands a downloaded file to the browser ("Guardar" / Descargas). The object URL is revoked a
 * moment later (some browsers read it after the click returns).
 */
export function saveBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.rel = 'noopener';
  link.style.display = 'none';
  document.body.append(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
