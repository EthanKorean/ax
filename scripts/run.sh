#!/usr/bin/env bash
# 백엔드와 프론트엔드를 함께 실행. Ctrl+C 로 둘 다 끈다.
#   ./scripts/run.sh          기본
#   ./scripts/run.sh --fake   가짜 LLM(무료)
set -euo pipefail
cd "$(dirname "$0")/.."
# shellcheck disable=SC1091
. ./scripts/lib/common.sh

if [ ! -f .install-stamp ] && [ -x backend/.venv/bin/python ] && [ -d frontend/node_modules ]; then
  deps_fingerprint > .install-stamp  # 이전 버전 설치: 지문만 기록
fi
if install_needed; then
  info "설치가 필요해 먼저 설치합니다(처음에는 몇 분 걸릴 수 있습니다)."
  ./scripts/install.sh
fi
load_env
export AX_FRONTEND_PORT="${AX_FRONTEND_PORT:-7100}" AX_BACKEND_PORT="${AX_BACKEND_PORT:-7101}"
if [ "${1:-}" = "--fake" ]; then export AX_LLM=fake; else load_api_key; fi

for p in "$AX_FRONTEND_PORT" "$AX_BACKEND_PORT"; do
  port_busy "$p" && die "포트 $p 를 이미 다른 프로그램이 쓰고 있습니다(이전에 실행한 ax 일 수 있습니다: lsof -nP -iTCP:$p -sTCP:LISTEN)."
done

pids=""
cleanup() { trap - EXIT; for p in $pids; do kill "$p" 2>/dev/null || true; done; wait 2>/dev/null || true; }
trap "exit 130" INT; trap "exit 143" TERM; trap cleanup EXIT  # 정리는 EXIT 트랩이 한다

(cd backend && exec .venv/bin/python -m uvicorn app.main:create_app --factory --host 127.0.0.1 --port "$AX_BACKEND_PORT") & pids="$!"
(cd frontend && exec npx vite) & pids="$pids $!"

mode="가짜 LLM(시연용)"
if [ "${AX_LLM:-auto}" != fake ]; then
  if [ "${AX_LLM:-auto}" = gemini ] || { [ "${AX_LLM:-auto}" = auto ] && [ -z "${ANTHROPIC_API_KEY:-}" ] && [ -n "${GEMINI_API_KEY:-}" ]; }; then
    mode="Gemini, 키: ${api_key_source:-환경변수}"
  elif [ -n "${ANTHROPIC_API_KEY:-}" ]; then
    mode="Claude, 키: ${api_key_source:-환경변수}"
  fi
fi
info "LLM: $mode"
info "화면: http://localhost:$AX_FRONTEND_PORT   (끄기: Ctrl+C)"
# 하나가 죽으면 함께 끈다(bash 3.2 에는 wait -n 이 없음)
while :; do
  for p in $pids; do
    kill -0 "$p" 2>/dev/null || die "프로세스($p)가 종료되어 함께 끕니다. 위의 오류 메시지를 확인하세요."
  done
  sleep 1
done
