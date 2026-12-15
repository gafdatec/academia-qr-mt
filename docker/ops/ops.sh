#!/usr/bin/env bash
# B14 · Railway cron jobs (see docker/ops/Dockerfile and docs/deploy/railway.md).
# Never prints secrets: CRON_SECRET, DIRECT_URL and bucket keys only travel in env vars.
set -Eeuo pipefail

log() { printf '%s ops %s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$*"; }
die() { log "FAILED: $*"; exit 1; }
need() { for v in "$@"; do [ -n "${!v:-}" ] || die "variable $v is not set"; done; }

# One call of the job. The answer (small JSON summary: counts only, no personal data) goes to $1.
cron_call() {
  local out="$1" job="$2" url code
  url="${API_INTERNAL_URL%/}/api/v1/cron/${job}"
  # Header from stdin: the secret never appears in the process list.
  code="$(printf 'Authorization: Bearer %s\n' "$CRON_SECRET" | curl -sS -o "$out" -w '%{http_code}' \
    --max-time "${CRON_TIMEOUT_SECONDS:-300}" --retry 3 --retry-delay 10 --retry-all-errors \
    -X POST -H @- -H 'Accept: application/json' "$url")" || die "$job: request failed"
  log "$job -> HTTP $code $(head -c 600 "$out" | tr -d '\n')"
  [ "$code" = "200" ] || die "$job answered HTTP $code"
}

# Number of a key of the answer, 0 when it is not there (a dedicated installation has none).
count_of() { sed -nE "s/.*\"$2\":([0-9]+).*/\1/p" "$1" | grep . || echo 0; }

# B41 · in a pool the API runs the job academy by academy within a time budget and skips what is
# already done today, so calling it again goes on with the rest. Failed academies get two more
# tries; if one still fails the run ends with an error (Railway shows it).
cron_job() {
  local job="$1" pending failed calls=0 retries=0
  need API_INTERNAL_URL CRON_SECRET
  out="$(mktemp)" # not local: the EXIT trap runs after this function
  trap 'rm -f "$out"' EXIT
  while :; do
    cron_call "$out" "$job"
    pending="$(count_of "$out" academiesPending)"
    failed="$(count_of "$out" academiesFailed)"
    [ "$pending" = 0 ] && [ "$failed" = 0 ] && return 0
    calls=$((calls + 1))
    [ "$calls" -lt "${CRON_MAX_CALLS:-30}" ] || die "$job: $pending academies left"
    if [ "$pending" = 0 ]; then
      retries=$((retries + 1))
      [ "$retries" -le 2 ] || die "$job: $failed academies failed"
      sleep "${CRON_RETRY_SECONDS:-10}"
    fi
  done
}

backup() {
  need DIRECT_URL BACKUP_S3_ENDPOINT BACKUP_S3_BUCKET BACKUP_S3_ACCESS_KEY_ID BACKUP_S3_SECRET_ACCESS_KEY
  local keep_days="${BACKUP_RETENTION_DAYS:-30}"
  local stamp day key file
  stamp="$(date -u +%Y%m%dT%H%M%SZ)"
  day="$(date -u +%Y/%m/%d)"
  key="${day}/alq-${stamp}.dump"
  file="$(mktemp -d)/alq.dump"
  export RCLONE_CONFIG_DST_TYPE=s3 RCLONE_CONFIG_DST_PROVIDER=Other \
    RCLONE_CONFIG_DST_ENDPOINT="$BACKUP_S3_ENDPOINT" \
    RCLONE_CONFIG_DST_REGION="${BACKUP_S3_REGION:-auto}" \
    RCLONE_CONFIG_DST_ACCESS_KEY_ID="$BACKUP_S3_ACCESS_KEY_ID" \
    RCLONE_CONFIG_DST_SECRET_ACCESS_KEY="$BACKUP_S3_SECRET_ACCESS_KEY" \
    RCLONE_CONFIG_DST_FORCE_PATH_STYLE="${BACKUP_S3_PATH_STYLE:-false}" \
    RCLONE_CONFIG_DST_NO_CHECK_BUCKET=true RCLONE_CONFIG=/dev/null

  log "backup: pg_dump (custom format, compressed)"
  pg_dump --format=custom --compress=6 --no-owner --no-privileges --file="$file" "$DIRECT_URL" \
    || die "pg_dump failed"
  pg_restore --list "$file" >/dev/null || die "the dump is not readable"
  log "backup: $(du -h "$file" | cut -f1) -> ${BACKUP_S3_BUCKET}/${key}"
  rclone copyto --s3-no-check-bucket "$file" "dst:${BACKUP_S3_BUCKET}/${key}" || die "upload failed"
  rclone lsf "dst:${BACKUP_S3_BUCKET}/${key}" | grep -q . || die "uploaded object not found"
  rm -rf "$(dirname "$file")"
  log "backup: deleting dumps older than ${keep_days} days"
  rclone delete --min-age "${keep_days}d" --include 'alq-*.dump' "dst:${BACKUP_S3_BUCKET}" \
    || die "retention cleanup failed"
  log "backup: OK"
}

case "${1:-help}" in
  billing | maintenance | reminders | email | purge) cron_job "$1" ;;
  backup) backup ;;
  *)
    echo "usage: ops.sh billing|maintenance|reminders|email|purge|backup" >&2
    exit 2
    ;;
esac
