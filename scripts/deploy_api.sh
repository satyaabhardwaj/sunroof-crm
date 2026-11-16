#!/bin/sh
# Deploy the FastAPI backend to the Vercel project "sunrooof-api" (production).
# Vercel would build the Next.js screens if it saw package.json, so this deploys a clean copy of only the
# backend files. Key files (*.env, keys.env) are never copied; settings live in the Vercel project.
#   sh scripts/deploy_api.sh
set -e
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
STAGE="$ROOT/.vercel-api-build"
rm -rf "$STAGE" && mkdir -p "$STAGE"
for dir in backend core mail measurement/backend ai sign; do
  mkdir -p "$STAGE/$dir"
  rsync -a --exclude '__pycache__' --exclude 'tests' --exclude '*.env' --exclude 'keys.env' --exclude 'env-path.txt' \
        --exclude 'react' --exclude 'node_modules' "$ROOT/$dir/" "$STAGE/$dir/"
done
cp "$ROOT/requirements.txt" "$ROOT/requirements-backend.txt" "$ROOT/.python-version" "$STAGE/"
# Vercel installs from pyproject.toml when present: list the backend's pinned packages there, with no build step.
{
  echo '[project]'
  echo 'name = "sunrooof-api"'
  echo 'version = "1.0.0"'
  echo 'requires-python = ">=3.12"'
  echo 'dependencies = ['
  grep -vE '^\s*(#|$|-)' "$ROOT/requirements-backend.txt" | sed 's/.*/  "&",/'
  echo ']'
  echo ''
  echo '[tool.vercel]'
  echo 'entrypoint = "backend.server:app"'
  echo ''
  echo '[tool.vercel.fastapi.static]'
  echo 'cdn = false'
} > "$STAGE/pyproject.toml"
python3 - "$ROOT/vercel.api.json" "$STAGE/vercel.json" <<'PY'
import json, sys
config = json.load(open(sys.argv[1]))
config["buildCommand"] = "python3 -c \"print('Backend: no build step')\""
json.dump(config, open(sys.argv[2], "w"), indent=2)
PY
if find "$STAGE" -name '*.env' -o -name 'keys.env' | grep -q .; then echo "Refusing: a key file was copied." >&2; exit 1; fi
PATH="$PATH:$HOME/.local/node/bin" vercel deploy --prod --project sunrooof-api --cwd "$STAGE" --yes
