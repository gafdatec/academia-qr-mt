#!/usr/bin/env bash
# =============================================================================
# F27 verification (Acadexy public site, apps/site; decision 50), run by the HUMAN from the repo
# root AFTER `bash apply-f27.sh` (F26 closed):
#   bash scripts/verify-f27.sh 2>&1 | tee verify-f27.log
# Paste ONLY the SUMMARY block in the chat.
# Read-only for source code. It deletes build artifacts and node_modules (section 3 reinstalls
# with the frozen lockfile). The site image (Caddy) is built by the CI job `docker`; section 5 (opt-in:
# VERIFY_SECTIONS="1 2 3 4 5") builds it here with Docker.
# =============================================================================
set -u
ROOT="$(git rev-parse --show-toplevel 2>/dev/null)" || { echo "Run inside the repo"; exit 1; }
cd "$ROOT" || exit 1
TMP="$(mktemp -d)"
declare -a SUMMARY=()
WEB=apps/web
SECTIONS=" ${VERIFY_SECTIONS:-1 2 3 4} "
want() { [[ $SECTIONS == *" $1 "* ]]; }

section() { printf '\n==================== %s ====================\n' "$*"; }
record() { if [ "$2" -eq 0 ]; then SUMMARY+=("PASS  $1"); else SUMMARY+=("FAIL  $1 (exit $2)"); fi; }
pass_if() { if eval "$2"; then SUMMARY+=("PASS  $1"); else SUMMARY+=("FAIL  $1${3:+ -> $3}"); fi; }
nocolor() { sed 's/\x1b\[[0-9;]*m//g' "$@"; }

step() {
  local label="$1"; shift
  printf '\n$ %s\n' "$*"
  "$@" >"$TMP/out" 2>&1
  local code=$?
  if [ "$code" -eq 0 ] && [ ! -s "$TMP/out" ]; then echo "!! no output at all"; code=98; fi
  if [ "$code" -eq 0 ] && grep -qE 'Tasks: +0 successful, 0 total|No projects matched|None of the selected packages has a' "$TMP/out"; then
    echo "!! nothing was executed"; code=99
  fi
  tail -n 30 "$TMP/out"
  printf '[exit %s]\n' "$code"
  record "$label" "$code"
  return 0
}

env_value() { grep -E "^$1=" "$2" 2>/dev/null | tail -1 | cut -d= -f2- | sed -e 's/^"//' -e 's/"$//'; }

vitest_ok() {
  local line re='Tests +([0-9]+) passed \(([0-9]+)\)'
  line="$(nocolor "$1" | grep -E '^ *Tests +' | tail -1)"
  VITEST_LINE="${line:-<no Tests line>}"
  [[ $line =~ $re ]] || return 1
  [ "${BASH_REMATCH[1]}" = "${BASH_REMATCH[2]}" ] && [ "${BASH_REMATCH[1]}" -ge "$2" ]
}

SITE=apps/site

if want 1; then
section "1. ENVIRONMENT"
echo "date: $(date -Iseconds)"
echo "node: $(node -v)  pnpm: $(pnpm -v 2>&1)"
echo; git log --oneline -3; echo; git status --short | head -n 60
pass_if "base docs(f26) (F26 closed), F27 applied on top and not committed" 'git log -1 --format=%s | grep -q "^docs(f26)" && [ -f docs/modules/f27-acadexy-site.md ] && ! git ls-files --error-unmatch docs/modules/f27-acadexy-site.md >/dev/null 2>&1'
fi

if want 2; then
section "2. F27 FILES AND DOCS"
for f in $SITE/package.json $SITE/Dockerfile $SITE/Caddyfile $SITE/next.config.ts $SITE/.env.example \
         $SITE/src/lib/gsap.ts $SITE/src/lib/seo.ts $SITE/src/lib/plans.ts $SITE/src/content/site.ts \
         $SITE/src/components/Hero.tsx $SITE/public/og.png docs/modules/f27-acadexy-site.md scripts/verify-f27.sh; do
  if [ -f "$f" ]; then echo "ok  $f"; else echo "MISSING $f"; SUMMARY+=("FAIL  missing $f"); fi
done
changed="$(git status --short --untracked-files=all | awk '{print $2}' | grep -vE '^(apply-f27(-fix[0-9]+)?\.sh|verify-f27\.log|f27(-fix[0-9]+)?\.patch|security-audit-F27\.md)$' | LC_ALL=C sort | tr '\n' ' ')"
echo "changed: $changed"
outside="$(echo "$changed" | tr ' ' '\n' | grep -vE '^(apps/site/.+|pnpm-lock\.yaml|AGENTS\.md|\.github/workflows/ci\.yml|scripts/verify-f27\.sh|docs/(ARQUITECTURA\.md|deploy/railway\.md|modules/README\.md|modules/f27-acadexy-site\.md))$' | grep -v '^$' || true)"
pass_if "only apps/site, the lockfile, the CI docker job, AGENTS.md, verify and docs changed" '[ -z "$outside" ]' "$outside"
pass_if "ARQUITECTURA v2.42 (F27 note, tree, roadmap row, decision 50; v2.41 kept)" 'grep -q "Versión 2.42" docs/ARQUITECTURA.md && grep -q "Cambios v2.42 (F27)" docs/ARQUITECTURA.md && grep -q "Cambios v2.41 (F26)" docs/ARQUITECTURA.md && grep -q "site/ .*@alq/site" docs/ARQUITECTURA.md && grep -q "Implementado en F27" docs/ARQUITECTURA.md && grep -q "^50\. \*\*Sitio de venta de Acadexy" docs/ARQUITECTURA.md'
pass_if "railway.md §11 (service site, its variables and domain)" 'grep -q "^## 11. Sitio de Acadexy" docs/deploy/railway.md && grep -q "NEXT_PUBLIC_DEMO_URL" docs/deploy/railway.md'
fi

if want 3; then
section "3. CLEAN STATE + PIPELINE (from the ROOT)"
rm -rf node_modules apps/*/node_modules packages/*/node_modules apps/web/.next apps/site/.next apps/site/out \
       apps/*/dist packages/*/dist .turbo packages/database/src/generated
step "install --frozen"        pnpm install --frozen-lockfile
step "db:generate"             pnpm db:generate
step "lint"                    pnpm lint
step "typecheck (root)"        pnpm typecheck
step "test (root, unit)"       pnpm test
cp "$TMP/out" "$TMP/unit.out"
for pair in "@alq/api:215" "@alq/shared:209" "@alq/web:811" "@alq/email:16" "@alq/site:12"; do
  pkg="${pair%%:*}"; min="${pair##*:}"
  line="$(nocolor "$TMP/unit.out" | grep -E "^$pkg:test: +Tests +" | tail -1)"
  re='Tests +([0-9]+) passed \(([0-9]+)\)'
  if [[ $line =~ $re ]] && [ "${BASH_REMATCH[1]}" = "${BASH_REMATCH[2]}" ] && [ "${BASH_REMATCH[1]}" -ge "$min" ]; then
    SUMMARY+=("PASS  $pkg unit tests all passed, >= $min (${BASH_REMATCH[1]})")
  else SUMMARY+=("FAIL  $pkg unit tests -> ${line:-<no Tests line>} (need >= $min, all passed)"); fi
done
step "build (root)"            pnpm build
pass_if "export: one page, default build is noindex (robots Disallow, empty sitemap)" '[ -f $SITE/out/index.html ] && grep -q "noindex" $SITE/out/index.html && grep -q "Disallow: /" $SITE/out/robots.txt && ! grep -q "<loc>" $SITE/out/sitemap.xml'
pass_if "JSON-LD with the three PEN offers and the FAQ" 'grep -o "\"price\":\"[0-9.]*\"" $SITE/out/index.html | sort -u | tr "\n" " " | grep -q "129.00" && grep -q "FAQPage" $SITE/out/index.html && grep -q "\"priceCurrency\":\"PEN\"" $SITE/out/index.html'
pass_if "without NEXT_PUBLIC_DEMO_URL the demo button asks by WhatsApp" 'grep -q "Pedir una demostración" $SITE/out/index.html'
(cd $SITE && NEXT_PUBLIC_SITE_INDEXING=on NEXT_PUBLIC_DEMO_URL=https://demo.acadexy.app pnpm build >"$TMP/indexed" 2>&1); code=$?
record "site build with indexing on + demo URL" "$code"
pass_if "indexed build: robots Allow + sitemap, index meta, demo link" 'grep -q "Allow: /" $SITE/out/robots.txt && grep -q "<loc>https://acadexy.app</loc>" $SITE/out/sitemap.xml && ! grep -q "noindex" $SITE/out/index.html && grep -q "https://demo.acadexy.app/" $SITE/out/index.html'
(cd $SITE && NEXT_PUBLIC_DEMO_URL=http://demo.example.com pnpm build >"$TMP/badurl" 2>&1); code=$?
pass_if "a non-https demo URL fails the build" '[ "$code" -ne 0 ] && grep -q "must use https" "$TMP/badurl"'
(cd $SITE && pnpm build >/dev/null 2>&1)
fi

if want 4; then
section "4. STATIC CHECKS"
pass_if "GSAP plugins registered only in src/lib/gsap.ts (skill gsap-plugins)" '[ "$(grep -rl "registerPlugin" $SITE/src | tr "\n" " ")" = "$SITE/src/lib/gsap.ts " ]'
pass_if "every animated component uses useGSAP with scope and gsap.matchMedia (skills gsap-react, gsap-core)" 'for f in $(grep -rl "useGSAP(" $SITE/src/components); do grep -q "scope: root" "$f" && grep -q "gsap.matchMedia()" "$f" && grep -q "mm.revert()" "$f" || exit 1; done'
pass_if "no useEffect for GSAP, no markers, no left/top tweens (skills gsap-react, gsap-scrolltrigger, gsap-performance)" '! grep -rnE "useEffect|markers: *true|\{ *(top|left|width|height): " $SITE/src/components'
pass_if "prices, limits and trial days not hard-coded in the components" '! grep -rnE "(79|129|199|790|1 ?290|1 ?990)\b|7 días|TRIAL_DAYS = " $SITE/src/components $SITE/src/app/page.tsx'
pass_if "no academy brand used (brand.ts untouched, no BRAND import)" 'git diff --quiet HEAD -- packages/shared/src/brand.ts && ! grep -rn "BRAND" $SITE/src'
pass_if "every sport photo and the hero/family photos exist in both widths" 'for id in futbol voley natacion basquet karate apoderada; do for w in 520 960; do [ -f $SITE/public/fotos/$id-$w.webp ] || exit 1; done; done; [ -f $SITE/public/fotos/entrada-720.webp ] && [ -f $SITE/public/fotos/entrada-1340.webp ]'
pass_if "Caddy: CSP, HSTS, non-root, www -> apex" 'grep -q "Content-Security-Policy" $SITE/Caddyfile && grep -q "Strict-Transport-Security" $SITE/Caddyfile && grep -q "^USER 1000:1000" $SITE/Dockerfile && grep -q "redir @www" $SITE/Caddyfile'
pass_if "CI docker job builds and checks the site image" 'grep -q "apps/site/Dockerfile -t alq-site" .github/workflows/ci.yml && grep -q "alq-api alq-web alq-ops alq-site" .github/workflows/ci.yml'
pass_if "no API, database or other app changes" 'git diff --quiet HEAD -- apps/api apps/web apps/e2e packages turbo.json package.json pnpm-workspace.yaml'
tracked_env="$(git ls-files | grep -E '(^|/)\.env' | grep -v '\.example$' || true)"
pass_if "no .env tracked" '[ -z "$tracked_env" ]'
step "pnpm audit --prod"       pnpm audit --prod
fi

if want 5; then
section "5. DOCKER IMAGE (opt-in)"
step "docker build site"       docker build -f apps/site/Dockerfile -t alq-site-verify .
pass_if "image runs as non-root and holds the export" '[ "$(docker run --rm --entrypoint id alq-site-verify -u)" != "0" ] && docker run --rm --entrypoint sh alq-site-verify -c "test -f /srv/index.html && test -f /srv/og.png"'
fi

section "SUMMARY"
printf '%s\n' "${SUMMARY[@]}"
echo "passed: $(printf '%s\n' "${SUMMARY[@]}" | grep -c '^PASS')  failed: $(printf '%s\n' "${SUMMARY[@]}" | grep -c '^FAIL')"
if printf '%s\n' "${SUMMARY[@]}" | grep -q '^FAIL'; then echo "RESULT: FAIL"; else echo "RESULT: PASS"; fi
rm -rf "$TMP"
