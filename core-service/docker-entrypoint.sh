#!/bin/sh
# Inside the container, 127.0.0.1 is the container itself. A DSN written for the
# host (as in core-service/.env) is pointed at the host machine instead.
DB_DSN=$(printf '%s' "$DB_DSN" | sed -e 's/@tcp(127\.0\.0\.1:/@tcp(host.docker.internal:/' -e 's/@tcp(localhost:/@tcp(host.docker.internal:/')
export DB_DSN
exec /app/server "$@"
