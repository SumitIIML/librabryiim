#!/bin/sh
set -eu

if [ "$#" -ne 1 ]; then
    printf '%s\n' 'Usage: sh deploy/serv00-start.sh RESERVED_TCP_PORT' >&2
    exit 2
fi
port=$1
case "$port" in
    ''|*[!0-9]*|??????*) printf '%s\n' 'Provide a valid reserved TCP port.' >&2; exit 2 ;;
esac
if [ "$port" -lt 1024 ] || [ "$port" -gt 64000 ]; then
    printf '%s\n' 'The reserved TCP port must be between 1024 and 64000.' >&2
    exit 2
fi
cd "$(dirname "$0")/.."
umask 077
export GYANODYA_SECURE_COOKIE=1
export GYANODYA_SEED_DEMO=0
exec .venv/bin/python -m uvicorn backend.main:app --host 127.0.0.1 --port "$port" --no-proxy-headers

