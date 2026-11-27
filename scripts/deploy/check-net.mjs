// B26 · network helpers of check-install.mjs: HTTP (Node fetch), DNS (public resolvers, not
// the local cache) and the TLS certificate. Only public data travels; nothing secret is sent.
import { Resolver } from 'node:dns/promises';
import { connect } from 'node:tls';

const TIMEOUT_MS = 15_000;

const resolver = new Resolver({ timeout: 5_000, tries: 2 });
/** Public resolvers: a fresh answer, not the cache of the PC or of WSL. */
resolver.setServers(['1.1.1.1', '8.8.8.8']);

/** One request, no redirects followed, body read as text (max ~64 KB kept). */
export async function request(url, { method = 'GET', headers = {}, body } = {}) {
  try {
    const res = await fetch(url, {
      method,
      headers: { 'user-agent': 'acadexy-check-install/1', ...headers },
      body,
      redirect: 'manual',
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    const text = (await res.text()).slice(0, 65_536);
    let json = null;
    try {
      json = JSON.parse(text);
    } catch {
      json = null;
    }
    return { ok: true, status: res.status, headers: res.headers, text, json };
  } catch (error) {
    const cause = error?.cause?.code ?? error?.cause?.message ?? error?.name ?? 'error';
    return {
      ok: false,
      status: 0,
      headers: new Headers(),
      text: '',
      json: null,
      error: String(cause),
    };
  }
}

/** DNS answer or [] (NXDOMAIN / no data); `null` when the resolvers could not be reached. */
export async function dns(type, name) {
  try {
    if (type === 'CNAME') return await resolver.resolveCname(name);
    if (type === 'TXT') return (await resolver.resolveTxt(name)).map((parts) => parts.join(''));
    if (type === 'MX') return (await resolver.resolveMx(name)).map((r) => r.exchange);
    if (type === 'A') return await resolver.resolve4(name);
    throw new Error(`unsupported type ${type}`);
  } catch (error) {
    if (['ENOTFOUND', 'ENODATA', 'ENONAME'].includes(error?.code)) return [];
    return null;
  }
}

/** Canary: a name that always resolves. False = no DNS here, so "no record" would be a lie. */
export async function dnsWorks() {
  const answer = await dns('A', 'one.one.one.one');
  return Array.isArray(answer) && answer.length > 0;
}

/** Certificate of `host:443` as the client sees it (validated against the system CAs). */
export function certificate(host) {
  return new Promise((resolve) => {
    const socket = connect({ host, port: 443, servername: host, timeout: TIMEOUT_MS }, () => {
      const cert = socket.getPeerCertificate();
      resolve({
        authorized: socket.authorized,
        error: socket.authorizationError ? String(socket.authorizationError) : null,
        validTo: cert?.valid_to ?? null,
        issuer: cert?.issuer?.O ?? cert?.issuer?.CN ?? '',
      });
      socket.end();
    });
    socket.on('timeout', () => {
      socket.destroy();
      resolve({ authorized: false, error: 'timeout', validTo: null, issuer: '' });
    });
    socket.on('error', (error) =>
      resolve({
        authorized: false,
        error: String(error?.code ?? error),
        validTo: null,
        issuer: '',
      }),
    );
  });
}

/** Reads a secret from the terminal without echoing it (never from argv: it would land in the history). */
export function readHidden(prompt) {
  return new Promise((resolve) => {
    const { stdin, stderr } = process;
    if (!stdin.isTTY) {
      let data = '';
      stdin.setEncoding('utf8');
      stdin.on('data', (chunk) => {
        data += chunk;
      });
      stdin.on('end', () => resolve(data.trim()));
      return;
    }
    stderr.write(prompt);
    stdin.setRawMode(true);
    stdin.resume();
    stdin.setEncoding('utf8');
    let value = '';
    const onData = (ch) => {
      if (ch === '\r' || ch === '\n' || ch === '\u0004') {
        stdin.setRawMode(false);
        stdin.pause();
        stdin.off('data', onData);
        stderr.write('\n');
        resolve(value.trim());
      } else if (ch === '\u0003') {
        stdin.setRawMode(false);
        process.exit(130);
      } else if (ch === '\u007f') {
        value = value.slice(0, -1);
      } else {
        value += ch;
      }
    };
    stdin.on('data', onData);
  });
}
