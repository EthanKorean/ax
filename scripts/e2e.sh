#!/usr/bin/env bash
# 화면(Playwright) 시험. 가짜 LLM, 포트 7110/7111.
set -euo pipefail
cd "$(dirname "$0")/.."
[ -x backend/.venv/bin/python ] && [ -d frontend/node_modules ] || { echo "먼저 ./install.sh 를 실행하세요." >&2; exit 1; }
for p in 7110 7111; do
  if lsof -nP -iTCP:"$p" -sTCP:LISTEN >/dev/null 2>&1; then echo "시험용 포트 $p 가 사용 중입니다." >&2; exit 1; fi
done
tmp="$(mktemp -d)"; trap 'rm -rf "$tmp"' EXIT
export AX_E2E_RESULTS="$tmp/results"
(cd backend && AX_LLM=fake AX_CACHE_DIR=off AX_RESULTS_DIR="$AX_E2E_RESULTS" .venv/bin/python -m app.evaluate --stages 0,1,2,3,4 --workers 1 >/dev/null)
cd frontend
npx playwright install chromium >/dev/null 2>&1 || true
npx playwright test "$@"  # exec 쓰면 EXIT 트랩이 안 돈다
