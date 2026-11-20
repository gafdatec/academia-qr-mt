#!/usr/bin/env bash
# =============================================================================
# B15 verification (bulk load of students and guardians from the client's Excel, decision 28),
# run by the HUMAN from the repo root:
#   bash scripts/verify-b15.sh 2>&1 | tee verify-b15.log
# Paste ONLY the SUMMARY block in the chat.
# Read-only for source code. It deletes build artifacts and node_modules, applies the B15
# migration to the DEV database, RESETS the TEST database (via test:int), runs the e2e suite on
# the TEST database and starts the built API on :4096 against the TEST database (smoke data gets
# unique names, never the dev DB). Section 3 deletes node_modules and reinstalls (frozen lockfile).
# =============================================================================
set -u
ROOT="$(git rev-parse --show-toplevel 2>/dev/null)" || { echo "Run inside the repo"; exit 1; }
cd "$ROOT" || exit 1
TMP="$(mktemp -d)"
declare -a SUMMARY=()
API=apps/api
DBP=packages/database
# Smoke port: VERIFY_SMOKE_PORT, else the first free one of 4096-4099 (Kilo Code may hold 4096).
port_busy() { (exec 3<>"/dev/tcp/127.0.0.1/$1") 2>/dev/null; }
SMOKE_PORT="${VERIFY_SMOKE_PORT:-}"
if [ -z "$SMOKE_PORT" ]; then
  for p in 4096 4097 4098 4099; do port_busy "$p" || { SMOKE_PORT=$p; break; }; done
  SMOKE_PORT="${SMOKE_PORT:-4096}"
fi
BASE="http://127.0.0.1:$SMOKE_PORT/api/v1"
ORIGIN_OK="http://localhost:3000"
COMPOSE=(docker compose --env-file .env -f docker/docker-compose.yml)
J='content-type: application/json'
XLSX='content-type: application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
# Sections to run (default all). Example: VERIFY_SECTIONS="8 9" bash scripts/verify-b15.sh
SECTIONS=" ${VERIFY_SECTIONS:-1 2 3 4 5 6 7 8 9} "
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

# vitest_ok <file> <min>: last "Tests  N passed (N)" line, all passed (no failed/skipped) and N >= min
vitest_ok() {
  local line re='Tests +([0-9]+) passed \(([0-9]+)\)'
  line="$(nocolor "$1" | grep -E '^ *Tests +' | tail -1)"
  VITEST_LINE="${line:-<no Tests line>}"
  [[ $line =~ $re ]] || return 1
  [ "${BASH_REMATCH[1]}" = "${BASH_REMATCH[2]}" ] && [ "${BASH_REMATCH[1]}" -ge "$2" ]
}

TEST_DB_URL="$(env_value TEST_DATABASE_URL "$DBP/.env")"
TEST_DB_NAME="${TEST_DB_URL##*/}"; TEST_DB_NAME="${TEST_DB_NAME%%\?*}"
IM=$API/src/modules/imports
MIG=$DBP/prisma/migrations/20261118000000_b15_imports/migration.sql

if want 1; then
section "1. ENVIRONMENT"
echo "date: $(date -Iseconds)"
echo "node: $(node -v)  pnpm: $(pnpm -v 2>&1)  docker: $(docker version --format '{{.Server.Version}}' 2>&1)"
echo; git log --oneline -3; echo; git status --short
fi

if want 2; then
section "2. B15 FILES"
for f in packages/shared/src/imports.ts packages/shared/src/import-labels.ts packages/shared/src/imports.spec.ts \
         $MIG $DBP/test/b15-checks.int.spec.ts \
         $API/src/infra/import/xlsx-reader.ts $API/src/infra/import/xlsx-xml.ts $API/src/infra/import/xml-scan.ts \
         $API/src/infra/import/xlsx-reader.spec.ts \
         $IM/import-apply.ts $IM/import-build.ts $IM/import-cells.ts $IM/import-columns.ts $IM/import-file.ts \
         $IM/import-plan.ts $IM/import-plan-catalog.ts $IM/import-rows.ts $IM/import-snapshot.ts $IM/import-summary.ts \
         $IM/imports.controller.ts $IM/imports.module.ts $IM/imports.service.ts \
         $IM/imports-file.spec.ts $IM/imports-plan.spec.ts \
         $API/test/b15-imports.e2e-spec.ts $API/test/support/import-xlsx.ts $API/test/support/import-fixtures.ts \
         $API/test/fixtures/plantilla-vacia.xlsx $API/test/fixtures/plantilla-con-datos.xlsx \
         docs/modules/b15-imports.md; do
  if [ -f "$f" ]; then echo "ok  $f"; else echo "MISSING $f"; SUMMARY+=("FAIL  missing $f"); fi
done
pass_if "ARQUITECTURA bumped to v2.24 (B15, decision 28, roadmap B15/F17, permission row; older notes kept)" 'grep -q "Versión 2.24" docs/ARQUITECTURA.md && grep -q "Cambios v2.24 (B15)" docs/ARQUITECTURA.md && grep -q "Cambios v2.23 (F19)" docs/ARQUITECTURA.md && grep -q "^28\. \*\*Carga masiva desde Excel\*\*" docs/ARQUITECTURA.md && grep -q "^| \*\*B15\*\* |" docs/ARQUITECTURA.md && grep -q "^| \*\*F17\*\* |" docs/ARQUITECTURA.md && grep -q "^| Carga masiva desde Excel (B15) | ✅ | — | — | — | — |" docs/ARQUITECTURA.md'
big="$(find $API/src $API/test packages/shared/src packages/email/src $DBP/test apps/web/src \( -name '*.ts' -o -name '*.tsx' \) -exec wc -l {} + | awk '$2 != "total" && $1 > 300')"
echo "files over 300 lines: ${big:-(none)}"
pass_if "source files < 300 lines" '[ -z "$big" ]' "$(echo "$big" | awk '{print $2}' | tr '\n' ' ')"
n_it=$(grep -cE '^\s*it\(' $API/src/infra/import/xlsx-reader.spec.ts $IM/imports-file.spec.ts $IM/imports-plan.spec.ts $API/test/b15-imports.e2e-spec.ts packages/shared/src/imports.spec.ts | awk -F: '{s+=$2} END {print s}')
pass_if "B15 specs (unit + e2e) have >= 18 tests" '[ "${n_it:-0}" -ge 18 ]' "found $n_it"
fi

if want 3; then
section "3. CLEAN STATE + PIPELINE (from the ROOT)"
rm -rf node_modules apps/*/node_modules packages/*/node_modules apps/web/.next apps/*/dist packages/*/dist \
       .turbo packages/database/src/generated
step "install --frozen"        pnpm install --frozen-lockfile
step "db:generate"             pnpm db:generate
step "lint"                    pnpm lint
step "typecheck (root)"        pnpm typecheck
step "test (root, unit)"       pnpm test
for pair in "@alq/api:156" "@alq/shared:160" "@alq/web:569" "@alq/email:7"; do
  pkg="${pair%%:*}"; min="${pair##*:}"
  line="$(nocolor "$TMP/out" | grep -E "^$pkg:test: +Tests +" | tail -1)"
  re='Tests +([0-9]+) passed \(([0-9]+)\)'
  if [[ $line =~ $re ]] && [ "${BASH_REMATCH[1]}" = "${BASH_REMATCH[2]}" ] && [ "${BASH_REMATCH[1]}" -ge "$min" ]; then
    SUMMARY+=("PASS  $pkg unit tests all passed, >= $min (${BASH_REMATCH[1]})")
  else SUMMARY+=("FAIL  $pkg unit tests -> ${line:-<no Tests line>} (need >= $min, all passed)"); fi
done
step "build (root)"            pnpm build
rm -rf packages/database/src/generated packages/*/dist apps/*/dist .turbo
step "race check (turbo build+typecheck+test)" pnpm turbo run build typecheck test
gen_count="$(nocolor "$TMP/out" | grep -c 'Generated Prisma Client')"
pass_if "race check: prisma generate ran exactly once" '[ "$gen_count" = "1" ]' "ran $gen_count times"
fi

if want 4; then
section "4. DOCKER"
step "docker compose up (--wait healthy)" pnpm db:up
fi

if want 5; then
section "5. MIGRATIONS (dev DB): deploy B15 + drift"
step "db:deploy (dev)"         pnpm --filter @alq/database db:deploy
pass_if "db:deploy applied 20261118000000_b15_imports or up to date" 'grep -qE "20261118000000_b15_imports|No pending migrations" "$TMP/out" && ! grep -qiE "error|failed" "$TMP/out"'
step "db:drift"                pnpm --filter @alq/database db:drift
pass_if "no drift (empty migration)" 'grep -q "This is an empty migration" "$TMP/out"'
fi

if want 6; then
section "6. DATABASE INTEGRATION (resets the test db)"
step "database test:int"       pnpm --filter @alq/database --fail-if-no-match test:int --reporter=default
if vitest_ok "$TMP/out" 54; then SUMMARY+=("PASS  test:int all passed, >= 54 ($VITEST_LINE)"); else SUMMARY+=("FAIL  test:int -> $VITEST_LINE (need >= 54, all passed)"); fi
pass_if "test:int ran b15-checks and security (RLS on every table)" 'nocolor "$TMP/out" | grep -q "b15-checks.int.spec.ts" && nocolor "$TMP/out" | grep -q "security.int.spec.ts"'
fi

if want 7; then
section "7. API E2E (TEST database + Redis)"
case "$TEST_DB_NAME" in *_test) echo "ok  test db: $TEST_DB_NAME";; *) SUMMARY+=("FAIL  TEST_DATABASE_URL missing or not *_test");; esac
DATABASE_URL="$TEST_DB_URL" step "api test:e2e" pnpm --filter @alq/api --fail-if-no-match test:e2e --reporter=default
if vitest_ok "$TMP/out" 280; then SUMMARY+=("PASS  e2e all passed, >= 280 ($VITEST_LINE)"); else SUMMARY+=("FAIL  e2e -> $VITEST_LINE (need >= 280, all passed)"); fi
for f in b15-imports guardians student-guardians family-accounts enrollments billing rbac http-core; do
  pass_if "e2e ran $f" 'nocolor "$TMP/out" | grep -q "$f.e2e-spec.ts"'
done
fi

if want 8; then
section "8. INDEPENDENT RUNTIME SMOKE (built API on :$SMOKE_PORT, TEST database)"
if [ -n "${VERIFY_PSQL_URL:-}" ]; then   # Claude's sandbox has no docker: plain psql
  pgq() { psql -q -v ON_ERROR_STOP=1 -At "$VERIFY_PSQL_URL" "$@"; }
else
  pgq() { "${COMPOSE[@]}" exec -T postgres sh -c 'psql -q -v ON_ERROR_STOP=1 -At -U "$POSTGRES_USER" -d "$0" "$@"' "$TEST_DB_NAME" "$@"; }
fi
sql() { printf '%s\n' "$1" | pgq "${@:2}" 2>>"$TMP/sql.err"; }
[ -f "$API/dist/main.js" ] || (cd $API && pnpm build >/dev/null 2>&1)

TS="$(date +%s)"
SMOKE_PW="Smk-${TS}-Pw9x"
HASH="$(cd $API && node -e 'import("@node-rs/argon2").then(async (a) => process.stdout.write(await a.hash(process.argv[1])))' "$SMOKE_PW" 2>"$TMP/hash.err")"
mkuser() { sql "INSERT INTO users (id, username, email, password_hash, role, status, first_name, last_name, must_change_password, updated_at) VALUES (gen_random_uuid(), :'u', :'u', :'h', :'r', 'ACTIVE', 'Smoke', 'Bquince', false, now()) RETURNING id;" -v u="$1" -v h="$HASH" -v r="$2"; }
mksite() { sql "INSERT INTO sites (id, code, name, address, district, updated_at) VALUES (gen_random_uuid(), :'c', :'n', 'Av. Prueba 123', 'San Borja', now()) RETURNING id;" -v c="$1" -v n="$2"; }
login() { curl -s -o "$TMP/login.json" -w '%{http_code}' -c "$3" -H "$J" -H "Origin: $ORIGIN_OK" \
            -d "{\"username\":\"$1\",\"password\":\"$2\"}" "$BASE/auth/login"; }
upload() {  # upload <jar> <path> <file> -> status; body in $TMP/res.json
  curl -s -o "$TMP/res.json" -w '%{http_code}' -b "$1" -X POST -H "$XLSX" -H "Origin: $ORIGIN_OK" --data-binary "@$3" "$BASE$2"
}
req() { curl -s -o "$TMP/res.json" -w '%{http_code}' -b "$1" -X "$2" -H "Origin: $ORIGIN_OK" "$BASE$3"; }
jget() { node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{let v;try{v=process.argv[1].split(".").reduce((a,k)=>a==null?a:a[k],JSON.parse(s))}catch{v=""};process.stdout.write(v==null?"":typeof v==="object"?JSON.stringify(v):String(v))})' "$1" <"$TMP/res.json"; }
dni() { printf '%08d' $(( (RANDOM * 32768 + RANDOM) % 90000000 + 10000000 )); }
# mkxlsx <out> <site name> <guardian dni> <student dni> <last name>: a workbook like the template
mkxlsx() { (cd $API && node --input-type=module -e '
const { zipSync, strToU8 } = await import("fflate");
const [out, site, g, s, last] = process.argv.slice(1);
const esc = (v) => String(v).replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;");
const col = (i) => String.fromCharCode(65 + i);
const sheet = (rows) => `<?xml version="1.0"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${rows.map((r, i) => `<row r="${i + 1}">${r.map((v, c) => v === null ? "" : typeof v === "number" ? `<c r="${col(c)}${i + 1}"><v>${v}</v></c>` : `<c r="${col(c)}${i + 1}" t="inlineStr"><is><t>${esc(v)}</t></is></c>`).join("")}</row>`).join("")}</sheetData></worksheet>`;
const day = (iso) => Math.round((Date.parse(iso + "T00:00:00Z") - Date.UTC(1899, 11, 30)) / 864e5);
const today = new Date(Date.now() - 5 * 3600e3).toISOString().slice(0, 10);
const sheets = {
  Grupos: [["N°","Local *","Nombre del grupo *","Categoría","Año de nacimiento desde","Año de nacimiento hasta","Profesor","Cupo máximo","Día *","Hora inicio *","Hora fin *","Cancha / lugar"],
           [1, site, "Smoke B15", "Sub-10", 2014, 2016, "Prof Smoke", 20, "Martes", "16:00", "17:00", null]],
  Planes: [["N°","Local *","Nombre del plan *","Monto S/ *","Forma de cobro *","Día de vencimiento (solo mes calendario)","Descripción"],
           [1, site, "Mensualidad Smoke", 100, "Cada 30 días desde la inscripción", null, null]],
  Apoderados: [["N°","Tipo de documento *","N° de documento *","Apellidos *","Nombres *","Celular *","Correo electrónico *","Dirección","Recibir comunicados por correo","Autoriza tratamiento de datos (Ley 29733) *","Autoriza uso de imagen del menor"],
               [1, "DNI", g, last, "Rosa", "987654321", `rosa.${g}@example.com`, null, "Sí", "No", "No"]],
  Alumnos: [["N°","Local *","Apellidos *","Nombres *","Tipo de documento *","N° de documento *","Fecha de nacimiento *","Fecha de inscripción *","Grupo *","Plan de cuota","Descuento S/","Motivo del descuento","Fecha del próximo pago","Deuda pendiente hoy S/","Uniforme entregado","DNI apoderado principal *","Parentesco apoderado principal *"],
            [1, site, last, "Mateo", "DNI", s, day("2015-04-10"), day("2025-02-03"), "Smoke B15", "Mensualidad Smoke", null, null, day(today), 30, "Sí", g, "Madre"],
            [2, site, last, "Lucia", "DNI", "123", day("2015-04-10"), day("2025-02-03"), "Smoke B15", null, null, null, null, null, null, g, "Madre"]],
};
const names = Object.keys(sheets);
const files = {
  "[Content_Types].xml": strToU8(`<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/></Types>`),
  "xl/workbook.xml": strToU8(`<?xml version="1.0"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${names.map((n, i) => `<sheet name="${n}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join("")}</sheets></workbook>`),
  "xl/_rels/workbook.xml.rels": strToU8(`<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${names.map((n, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join("")}</Relationships>`),
};
names.forEach((n, i) => { files[`xl/worksheets/sheet${i + 1}.xml`] = strToU8(sheet(sheets[n])); });
(await import("node:fs")).writeFileSync(out, zipSync(files));
' "$@"); }

if [ -z "$HASH" ]; then
  cat "$TMP/hash.err"; SUMMARY+=("FAIL  smoke: could not hash password with @node-rs/argon2")
elif curl -s -o /dev/null "$BASE/health" 2>/dev/null; then
  echo "!! port $SMOKE_PORT already in use"; SUMMARY+=("FAIL  port $SMOKE_PORT busy")
else
  mkdir -p "$TMP/storage"
  SMOKE_QR_KEY="$(node -e 'process.stdout.write(require("node:crypto").randomBytes(32).toString("base64url"))')"
  (cd $API && DATABASE_URL="$TEST_DB_URL" PORT=$SMOKE_PORT NODE_ENV=development LOG_LEVEL=info \
     STORAGE_DRIVER=local STORAGE_LOCAL_DIR="$TMP/storage" QR_SIGNING_PRIVATE_KEY="$SMOKE_QR_KEY" \
     CRON_SECRET= MAIL_PROVIDER=log MAIL_AUTO_DISPATCH=false MAILTRAP_API_TOKEN= \
     MAILTRAP_SANDBOX_INBOX_ID= MAIL_FROM= MAIL_FROM_NAME= MAIL_REPLY_TO= \
     EMAIL_ENABLED_TEMPLATES= exec node --env-file-if-exists=.env dist/main.js >"$TMP/api.log" 2>&1) &
  API_PID=$!
  for _ in $(seq 1 40); do curl -s -o /dev/null "$BASE/health" && break; sleep 0.5; done

  SITE_NAME="Smoke Quince $TS"
  SITE_A="$(mksite "ZQ-$((RANDOM % 900 + 100))" "$SITE_NAME")"
  SYS_U="smoke15.sys.$TS@example.com"; GEN_U="smoke15.gen.$TS@example.com"
  SYS_ID="$(mkuser "$SYS_U" SYSTEM_ADMIN)"; GEN_ID="$(mkuser "$GEN_U" GENERAL_ADMIN)"
  pass_if "smoke: fixture site/users inserted (test db)" '[ -n "$SITE_A" ] && [ -n "$SYS_ID" ] && [ -n "$GEN_ID" ]' "$(tail -3 "$TMP/sql.err" 2>/dev/null | tr '\n' ' ')"
  for who in SYS GEN; do u="${who}_U"; login "${!u}" "$SMOKE_PW" "$TMP/$who" >/dev/null; done

  G_DNI="$(dni)"; S_DNI="$(dni)"; LAST="Quince$TS Smoke"
  mkxlsx "$TMP/load.xlsx" "$SITE_NAME" "$G_DNI" "$S_DNI" "$LAST" 2>"$TMP/mkxlsx.err"
  pass_if "smoke: test workbook written" '[ -s "$TMP/load.xlsx" ]' "$(head -3 "$TMP/mkxlsx.err" | tr '\n' ' ')"

  c1="$(upload "$TMP/GEN" "/imports/preview" "$TMP/load.xlsx")"; k1="$(jget code)"
  c2="$(req "$TMP/GEN" GET /imports)"
  pass_if "GENERAL_ADMIN: preview 403, history 403 (SYSTEM_ADMIN only)" '[ "$c1" = "403" ] && [ "$c2" = "403" ]' "got $c1 $k1 / $c2"
  c1="$(upload "$TMP/SYS" "/imports/preview?fileName=smoke.xlsx" "$TMP/load.xlsx")"
  SHA="$(jget sha256)"; created="$(jget summary.students.created)"; skipped="$(jget summary.students.skipped)"
  pending="$(jget summary.guardians.consentPending)"; issue="$(node -e 'const b=JSON.parse(require("fs").readFileSync(process.argv[1]));process.stdout.write((b.issues||[]).filter(i=>i.sheet==="Alumnos"&&i.row===3).map(i=>i.code).join(","))' "$TMP/res.json")"
  n0="$(sql "SELECT count(*) FROM students WHERE last_name = :'l';" -v l="$LAST")"
  leakp="$(grep -c "$S_DNI\|$G_DNI\|Mateo" "$TMP/res.json")"
  pass_if "preview: 1 student to create, 1 skipped (bad DNI, row 3), consent pending 1, nothing written, no cell values in the answer" '[ "$c1" = "200" ] && [ "${#SHA}" = "64" ] && [ "$created$skipped$pending" = "111" ] && [[ $issue == *INVALID_DOCUMENT* ]] && [ "$n0" = "0" ] && [ "$leakp" = "0" ]' "got $c1 sha=${#SHA} created=$created skipped=$skipped pending=$pending issue=$issue written=$n0 leak=$leakp"

  c1="$(upload "$TMP/SYS" "/imports?fileName=smoke.xlsx&sha256=$(printf 'a%.0s' {1..64})" "$TMP/load.xlsx")"; k1="$(jget code)"
  c2="$(upload "$TMP/SYS" "/imports?fileName=smoke.xlsx&sha256=$SHA" "$TMP/load.xlsx")"; BATCH="$(jget id)"
  c3="$(upload "$TMP/SYS" "/imports?fileName=smoke.xlsx&sha256=$SHA" "$TMP/load.xlsx")"; k3="$(jget code)"
  pass_if "load: other sha -> 409 IMPORT_PREVIEW_MISMATCH, same file -> 201, again -> 409 IMPORT_ALREADY_APPLIED" '[ "$c1$k1" = "409IMPORT_PREVIEW_MISMATCH" ] && [ "$c2" = "201" ] && [ "$c3$k3" = "409IMPORT_ALREADY_APPLIED" ]' "got $c1 $k1 / $c2 / $c3 $k3"
  row="$(sql "SELECT concat_ws('|', (SELECT count(*) FROM enrollments e WHERE e.student_id = s.id AND e.billing_anchor_date = (now() AT TIME ZONE 'America/Lima')::date), (SELECT string_agg(c.concept::text || ':' || c.amount::text, ',' ORDER BY c.concept) FROM charges c WHERE c.student_id = s.id), (SELECT count(*) FROM uniform_deliveries u WHERE u.student_id = s.id), (SELECT bool_and(g.data_consent_at IS NULL) FROM student_guardians sg JOIN guardians g ON g.id = sg.guardian_id WHERE sg.student_id = s.id), (SELECT count(*) FROM group_schedules gs JOIN groups gr ON gr.id = gs.group_id WHERE gr.site_id = s.site_id AND gr.coach_name = 'Prof Smoke')) FROM students s WHERE s.document_number = :'d';" -v d="$S_DNI")"
  pass_if "loaded: enrollment anchored today, monthly fee + debt charge, uniform, guardian consent pending, group schedule" '[ "$row" = "1|MONTHLY_FEE:100.00,OTHER:30.00|1|t|1" ]' "got $row"
  audit="$(sql "SELECT count(*) FROM audit_logs WHERE action = 'IMPORT' AND entity_id = :'b' AND after::text NOT LIKE '%' || :'d' || '%' AND after::text NOT LIKE '%Mateo%';" -v b="$BATCH" -v d="$S_DNI")"
  c1="$(req "$TMP/SYS" GET "/imports/$BATCH")"; sk="$(jget skipped.length)"
  pass_if "audit IMPORT without names or documents; history shows the skipped row" '[ "$audit" = "1" ] && [ "$c1$sk" = "2001" ]' "audit=$audit history=$c1 skipped=$sk"
  printf 'nombre;dni\nAna;12345678\n' >"$TMP/bad.csv"
  c1="$(upload "$TMP/SYS" "/imports/preview" "$TMP/bad.csv")"; k1="$(jget code)"
  pass_if "a CSV renamed as Excel -> 422 IMPORT_FILE_INVALID" '[ "$c1$k1" = "422IMPORT_FILE_INVALID" ]' "got $c1 $k1"

  kill "$API_PID" 2>/dev/null; wait "$API_PID" 2>/dev/null
  echo "--- api log (last 12 lines)"; tail -n 12 "$TMP/api.log"
  leak=0
  for s in "$SMOKE_PW" "$SYS_U" "$S_DNI" "$G_DNI" "rosa.$G_DNI" "Quince$TS" "Mateo" "$SMOKE_QR_KEY" "alq_at=" "alq_rt="; do
    [ -n "$s" ] && grep -qF "$s" "$TMP/api.log" && { echo "!! log contains: ${s:0:4}…"; leak=1; }
  done
  pass_if "smoke: logs contain no passwords, documents, names, emails or cookies" '[ "$leak" = "0" ]'
fi
[ -s "$TMP/sql.err" ] && { echo "--- psql errors"; tail -n 10 "$TMP/sql.err"; SUMMARY+=("FAIL  smoke: psql errors (see above)"); }
fi

if want 9; then
section "9. STATIC SAFETY CHECKS"
pass_if "migration: import_batches with RLS, API roles revoked, sha256 CHECK, enum IMPORT" 'grep -q "ALTER TABLE public.import_batches ENABLE ROW LEVEL SECURITY" $MIG && grep -q "REVOKE ALL ON public.import_batches" $MIG && grep -q "import_batches_sha256_hex CHECK" $MIG && grep -q "ADD VALUE .IMPORT." $MIG'
pass_if "only one new migration; previous migrations untouched" '[ "$(git ls-files -o --exclude-standard $DBP/prisma/migrations | tr "\n" " ")" = "$MIG " ] && git diff --quiet HEAD -- $DBP/prisma/migrations'
pass_if "permission imports = SYSTEM_ADMIN only; matrix otherwise unchanged" 'grep -q "imports: { read: \[.SYSTEM_ADMIN.\], write: \[.SYSTEM_ADMIN.\] }," packages/shared/src/permissions.ts && [ "$(git diff HEAD -- packages/shared/src/permissions.ts | grep -cE "^-[^-]")" = "0" ]'
pass_if "every imports route declares @Permission(imports) (4 routes, no @Public)" '[ "$(grep -c "@Permission(.imports., .\(read\|write\).)" $IM/imports.controller.ts)" = "4" ] && ! grep -q "@Public" $IM/imports.controller.ts'
pass_if "reader inflates only the needed parts with size limits; never evaluates formulas" 'grep -q "filter" $API/src/infra/import/xlsx-reader.ts && grep -q "MAX_TOTAL_BYTES = 40_000_000" $API/src/infra/import/xlsx-reader.ts && ! grep -rnE "eval\(|new Function|<f>" $API/src/infra/import'
pass_if "B15.1: XML read with the linear scanner (no lazy regex over element bodies), relationship targets only under xl/, duplicate sheets refused" 'grep -q "export function\* elements" $API/src/infra/import/xml-scan.ts && ! grep -qF "[\s\S]*?" $API/src/infra/import/xlsx-xml.ts $API/src/infra/import/xlsx-reader.ts && grep -qF "segments.includes("  $API/src/infra/import/xlsx-reader.ts && grep -q "SHEET_DUPLICATE" $API/src/infra/import/xlsx-reader.ts'
pass_if "B15.1: the load locks the groups (capacity like EnrollmentsService) and maps other unique violations to CONFLICT" 'grep -q "FOR UPDATE OF g" $IM/import-snapshot.ts && grep -q "this.plan(tx, bytes, today, true)" $IM/imports.service.ts && grep -q "HttpStatus.CONFLICT, .CONFLICT." $IM/imports.service.ts'
pass_if "load: one transaction with advisory lock, re-parses the file, checks the preview sha256" 'grep -q "pg_advisory_xact_lock" $IM/imports.service.ts && grep -q "IMPORT_PREVIEW_MISMATCH" $IM/imports.service.ts && grep -q "this.plan(tx, bytes, today)" $IM/imports.service.ts'
pass_if "issues never carry cell values (ImportIssue has no value field); no logging in the module" '! grep -nE "value\??:" packages/shared/src/imports.ts && ! grep -rnE "Logger|console\." $IM $API/src/infra/import'
pass_if "money writes of imported students take lockBilling first" 'grep -c "lockBilling(tx" $IM/import-apply.ts | grep -qE "^[2-9]"'
pass_if "every raw query parameterized (no Unsafe)" '! grep -rnE "(queryRawUnsafe|executeRawUnsafe)" $API/src'
pub="$(grep -rlE '^\s*@Public\(\)' $API/src --include='*.ts' | sort | tr '\n' ' ')"
pass_if "@Public unchanged (auth, health, local storage, cron controllers)" '[ "$pub" = "$API/src/infra/storage/local-storage.controller.ts $API/src/modules/auth/auth.controller.ts $API/src/modules/billing/billing.controller.ts $API/src/modules/health/health.controller.ts $API/src/modules/notifications/notifications.controller.ts " ]' "$pub"
pass_if "no dependency changes" 'git diff --quiet HEAD -- package.json pnpm-lock.yaml apps/*/package.json packages/*/package.json pnpm-workspace.yaml'
tracked_env="$(git ls-files | grep -E '(^|/)\.env' | grep -v '\.example$' || true)"
pass_if "no .env tracked" '[ -z "$tracked_env" ]'
pass_if "guards still registered globally in order" 'grep -A12 "providers: \[" $API/src/common/auth/auth-core.module.ts | grep -o "useClass: [A-Za-z]*" | tr "\n" " " | grep -q "OriginGuard useClass: AuthGuard useClass: RateLimitGuard useClass: ReadOnlyGuard useClass: PermissionGuard useClass: SiteScopeGuard"'
step "web build"               pnpm --filter web build
rm -rf apps/web/.next
step "pnpm audit --prod"       pnpm audit --prod
fi

section "SUMMARY"
printf '%s\n' "${SUMMARY[@]}"
echo "passed: $(printf '%s\n' "${SUMMARY[@]}" | grep -c '^PASS')  failed: $(printf '%s\n' "${SUMMARY[@]}" | grep -c '^FAIL')"
if printf '%s\n' "${SUMMARY[@]}" | grep -q '^FAIL'; then echo "RESULT: FAIL"; else echo "RESULT: PASS"; fi
rm -rf "$TMP"
