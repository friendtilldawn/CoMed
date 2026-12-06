#!/bin/sh
# Make /data writable for the app user, then drop root privileges.
# Works whether /data is a TrueNAS host path or a Docker named volume.
set -e
mkdir -p "$DATA_DIR"
if [ "$(id -u)" = "0" ]; then
  chown -R "$PUID:$PGID" "$DATA_DIR" 2>/dev/null || echo "warning: could not chown $DATA_DIR (continuing)"
  exec setpriv --reuid="$PUID" --regid="$PGID" --clear-groups \
    python -m uvicorn app.main:app --host 0.0.0.0 --port "$PORT" --proxy-headers --forwarded-allow-ips="*"
fi
exec python -m uvicorn app.main:app --host 0.0.0.0 --port "$PORT" --proxy-headers --forwarded-allow-ips="*"
