#!/usr/bin/env bash
# 전체 시험: 파이썬(pytest) + 보관함 + 프론트 타입/빌드. 화면 시험은 ./scripts/e2e.sh
set -euo pipefail
cd "$(dirname "$0")/.."
[ -x backend/.venv/bin/python ] || { echo "먼저 ./scripts/init.sh 를 실행하세요." >&2; exit 1; }
echo "== pytest"; (cd backend && .venv/bin/python -m pytest -q)
echo "== 보관함 (bash)"; ./scripts/test-vault.sh | tail -1
echo "== 보관함 (/bin/bash)"; /bin/bash ./scripts/test-vault.sh | tail -1
echo "== 프론트 타입 검사"; (cd frontend && npx tsc --noEmit)
echo "== 프론트 빌드"; (cd frontend && npx vite build >/dev/null)
echo "모두 통과"
