# syntax=docker/dockerfile:1
# B14 · Scheduled jobs on Railway (cron services, one schedule per service, all from this image):
#   ops.sh billing | maintenance | reminders   -> POST http://api.railway.internal:4000/api/v1/cron/<job>
#   ops.sh backup                              -> pg_dump -Fc of the database to the db-backups bucket
#   ops.sh photos-copy | photos-purge           -> files of one academy (B42, by hand, never a cron)
# Each run does its job and exits (non-zero on failure, so Railway marks the run as failed).
# Build from the REPO ROOT:   docker build -f docker/ops/Dockerfile -t alq-ops .
FROM alpine:3.23
RUN apk add --no-cache bash curl ca-certificates postgresql18-client rclone tzdata \
  && adduser -D -u 10001 ops
COPY --chmod=0755 docker/ops/ops.sh /usr/local/bin/ops.sh
USER ops
WORKDIR /home/ops
# No ENTRYPOINT: Railway's start command (e.g. "ops.sh billing") replaces CMD either way.
CMD ["ops.sh", "help"]
