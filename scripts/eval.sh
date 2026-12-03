#!/usr/bin/env bash
# 단계 0~4를 평가해 eval/results/ 에 저장한다.
#   ./scripts/eval.sh               실제 LLM. 예상 비용을 보고 y 로 시작
#   ./scripts/eval.sh --yes         확인 없이(비용 발생)
#   ./scripts/eval.sh --fake        가짜 LLM(무료)
#   ./scripts/eval.sh --stages 1,2  일부 단계(저장 안 함)
#   ./scripts/eval.sh --limit 5     앞 5문항(저장 안 함)
# 같은 요청은 캐시돼 다시 과금되지 않는다.
set -euo pipefail
cd "$(dirname "$0")/.."
# shellcheck disable=SC1091
. ./scripts/lib/common.sh

[ -x backend/.venv/bin/python ] || die "먼저 ./install.sh 를 실행하세요."
load_env
args=()
for a in "$@"; do
  if [ "$a" = "--fake" ]; then export AX_LLM=fake; else args+=("$a"); fi
done
if [ "${AX_LLM:-auto}" != fake ]; then
  load_api_key
  [ -n "${ANTHROPIC_API_KEY:-}${GEMINI_API_KEY:-}" ] || die "API 키가 없어 실제 평가를 할 수 없습니다. ./scripts/init.sh --ask(Claude) 또는 ./scripts/vault.sh set GEMINI_API_KEY(Gemini 무료 등급)로 키를 보관하거나, 시연용으로 --fake 를 쓰세요."
  info "API 키: ${api_key_source}"
fi
cd backend
exec .venv/bin/python -m app.evaluate ${args[@]+"${args[@]}"}
