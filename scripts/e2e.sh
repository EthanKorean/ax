#!/usr/bin/env bash
# 화면(Playwright) 시험. 가짜 LLM 과 시험 전용 포트(7110/7111)를 쓰므로 비용이 없고 실행 중인 앱과 겹치지 않는다.
# 처음이면 브라우저를 한 번 받는다(npx playwright install chromium).
set -euo pipefail
cd "$(dirname "$0")/.."
[ -x backend/.venv/bin/python ] && [ -d frontend/node_modules ] || { echo "먼저 ./scripts/init.sh 를 실행하세요." >&2; exit 1; }
for p in 7110 7111; do
  if lsof -nP -iTCP:"$p" -sTCP:LISTEN >/dev/null 2>&1; then echo "시험용 포트 $p 가 사용 중입니다." >&2; exit 1; fi
done
tmp="$(mktemp -d)"; trap 'rm -rf "$tmp"' EXIT
export AX_E2E_RESULTS="$tmp/results"
(cd backend && AX_LLM=fake AX_CACHE_DIR=off AX_RESULTS_DIR="$AX_E2E_RESULTS" .venv/bin/python -m app.evaluate --stages 0,1,2,3,4 --workers 1 >/dev/null)
cd frontend
npx playwright install chromium >/dev/null 2>&1 || true
npx playwright test "$@"  # exec 를 쓰면 EXIT 트랩이 실행되지 않아 임시 폴더가 남는다
