// B27 · branch guard rules (decision 58). Pure rules + small git helpers shared by the
// pre-push hook (lefthook) and the CI job. No dependencies; Node 24.
//   main            : never deleted, never rewritten, never receives commits of an academy branch.
//   academia/<id>   : never deleted, never rewritten, only differs from main in the brand files.
import { execFileSync } from 'node:child_process';

/** Files an academy branch may change (docs/BRANDING.md, decision 57). */
export const BRAND_FILES = ['packages/shared/src/brand.ts', 'apps/web/src/app/globals.css'];
export const BRAND_DIRS = ['apps/web/public/brand/'];
export const MAIN = 'main';
export const ACADEMY_PREFIX = 'academia/';

export const isZeroSha = (sha) => typeof sha === 'string' && /^0+$/.test(sha);
export const isAcademyBranch = (b) =>
  b.startsWith(ACADEMY_PREFIX) && b.length > ACADEMY_PREFIX.length;
export const isProtectedBranch = (b) => b === MAIN || isAcademyBranch(b);
export const isBrandPath = (p) =>
  BRAND_FILES.includes(p) || BRAND_DIRS.some((d) => p.startsWith(d));

/** `refs/heads/x` -> `x`; anything else (tags, notes) -> null. */
export function branchOf(ref) {
  return typeof ref === 'string' && ref.startsWith('refs/heads/') ? ref.slice(11) : null;
}

/** Parses the pre-push stdin: `<local ref> <local sha> <remote ref> <remote sha>` per line. */
export function parsePrePush(text) {
  return text
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
    .map((l) => {
      const [localRef, localSha, remoteRef, remoteSha] = l.split(/\s+/);
      return { localRef, localSha, remoteRef, remoteSha };
    })
    .filter((u) => u.remoteRef && u.localSha && u.remoteSha);
}

// ---------------------------------------------------------------------------- git helpers
export function git(args, opts = {}) {
  return execFileSync('git', args, {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    maxBuffer: 64 * 1024 * 1024,
    ...opts,
  }).trim();
}

function gitOk(args, opts) {
  try {
    git(args, opts);
    return true;
  } catch {
    return false;
  }
}

const lines = (s) => (s ? s.split('\n').filter(Boolean) : []);
export const hasCommit = (sha, o) => gitOk(['cat-file', '-e', `${sha}^{commit}`], o);
export const refExists = (ref, o) =>
  gitOk(['rev-parse', '--verify', '--quiet', `${ref}^{commit}`], o);
export const isAncestor = (a, b, o) => gitOk(['merge-base', '--is-ancestor', a, b], o);
export const shortSha = (sha) => sha.slice(0, 9);

/** Commits reachable from `tip` and not from `base` (base null = all). */
export function revList(tip, base, o) {
  return lines(git(['rev-list', tip, ...(base ? ['--not', base] : [])], o));
}

/**
 * Commits written on an academy branch since it left `base` (old main): its first-parent chain.
 * Main commits merged INTO the branch ("git merge origin/main") arrive as second parents and
 * are not walked, so updating a branch never makes main look like it took academy commits.
 */
export function academyCommits(ref, base, o) {
  return lines(git(['rev-list', '--first-parent', ref, ...(base ? ['--not', base] : [])], o));
}

/** Academy branch refs known locally: `refs/heads/academia/*` and `refs/remotes/<remote>/academia/*`. */
export function academyRefs(remote, o) {
  const pats = ['refs/heads/academia/', `refs/remotes/${remote}/academia/`];
  return lines(git(['for-each-ref', '--format=%(refname)', ...pats], o));
}

/** Files changed between the merge base of `base` and `tip`, and `tip` (both rename sides). */
export function changedSinceFork(base, tip, o) {
  return lines(git(['diff', '--name-only', '--no-renames', `${base}...${tip}`], o));
}

/** Files changed by the commits `base..tip` (brand changes on main only warn). */
export function changedBetween(base, tip, o) {
  return lines(git(['diff', '--name-only', '--no-renames', base, tip], o));
}

// ---------------------------------------------------------------------------- rules
/**
 * Checks one update of a protected branch. Returns { errors: string[], warnings: string[] }.
 * `remote` is the remote name whose tracking refs hold main / academia/* (origin).
 */
export function checkUpdate({ branch, oldSha, newSha, remote, forced = false }, o) {
  const errors = [];
  const warnings = [];
  if (!isProtectedBranch(branch)) return { errors, warnings };
  if (isZeroSha(newSha)) {
    errors.push(`borrar la rama ${branch} no está permitido`);
    return { errors, warnings };
  }
  const old = isZeroSha(oldSha) ? null : oldSha;
  if (forced) errors.push(`push forzado en ${branch}: reescribe el historial publicado`);
  if (old && !forced) {
    if (!hasCommit(old, o)) {
      errors.push(
        `no tengo el commit ${shortSha(old)} de ${branch}: corre "git fetch ${remote}" y vuelve a intentar`,
      );
      return { errors, warnings };
    }
    if (!isAncestor(old, newSha, o)) {
      errors.push(`${branch} reescribe el historial publicado (push forzado): no está permitido`);
      return { errors, warnings };
    }
  }
  if (branch === MAIN) checkMain(old, newSha, remote, errors, warnings, o);
  else checkAcademy(branch, newSha, remote, errors, o);
  return { errors, warnings };
}

function checkMain(old, newSha, remote, errors, warnings, o) {
  if (!old) return; // main is created only once; nothing to compare against
  const introduced = new Set(revList(newSha, old, o));
  if (introduced.size === 0) return;
  for (const ref of academyRefs(remote, o)) {
    const leaked = academyCommits(ref, old, o).filter((c) => introduced.has(c));
    if (leaked.length > 0) {
      const name = ref.replace(/^refs\/(heads|remotes\/[^/]+)\//, '');
      const list = leaked.slice(0, 5).map(shortSha).join(', ');
      errors.push(
        `main recibiría commits de la rama ${name} (${list}): una rama de academia nunca se fusiona en main`,
      );
    }
  }
  const brand = changedBetween(old, newSha, o).filter(isBrandPath);
  if (errors.length === 0 && brand.length > 0) {
    warnings.push(
      `main cambia archivos de marca (${brand.join(', ')}): main lleva la marca demo de Acadexy, confirma que es a propósito`,
    );
  }
}

function checkAcademy(branch, newSha, remote, errors, o) {
  const base = `refs/remotes/${remote}/${MAIN}`;
  if (!refExists(base, o)) {
    errors.push(`no encuentro ${remote}/main: corre "git fetch ${remote}" y vuelve a intentar`);
    return;
  }
  const outside = changedSinceFork(base, newSha, o).filter((p) => !isBrandPath(p));
  if (outside.length > 0) {
    const more = outside.length > 10 ? ` y ${outside.length - 10} más` : '';
    errors.push(
      `${branch} cambia archivos fuera de la marca: ${outside.slice(0, 10).join(', ')}${more}. ` +
        'Esos cambios van en main (súbela primero) y luego se fusiona main en la rama',
    );
  }
}
