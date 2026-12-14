#!/usr/bin/env sh
set -e

cd "$(dirname "$0")"
if [ ! -x .venv/bin/python ]; then
    python3 -m venv .venv
fi
.venv/bin/python -m pip --disable-pip-version-check install -r requirements.txt

if [ ! -f frontend/dist/index.html ] || [ "$1" = "--rebuild" ]; then
    npm --prefix frontend ci
    npm --prefix frontend run build
fi

if [ -z "$PORT" ]; then PORT=8000; fi
exec .venv/bin/python -m uvicorn backend.main:app --host 127.0.0.1 --port "$PORT"

