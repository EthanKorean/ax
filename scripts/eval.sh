#!/usr/bin/env bash
# 같은 질문 세트로 단계 0~4를 모두 돌려 결과를 eval/results/ 에 저장한다(평가 화면이 이 파일을 읽는다).
#   ./scripts/eval.sh                 실제 LLM(Claude 키가 있으면 Claude, 없으면 Gemini. AX_LLM=gemini 로 고정 가능)으로 실행. 예상 비용을 보여 주고 y 를 받아야 시작한다
#   ./scripts/eval.sh --yes           확인 없이 실행(비용이 듭니다)
#   ./scripts/eval.sh --fake          가짜 LLM(무료, 화면 시연용 결과이며 실제 성능이 아님)
#   ./scripts/eval.sh --stages 1,2    일부 단계만     ./scripts/eval.sh --limit 5   앞 5문항만(시험용. 일부만 돌린 결과는 저장하지 않는다)
# 같은 요청은 backend/data/llm-cache 에 저장되어 다시 돌려도 다시 과금되지 않는다.
set -euo pipefail
cd "$(dirname "$0")/.."
# shellcheck disable=SC1091
. ./scripts/lib/common.sh

[ -x backend/.venv/bin/python ] || die "먼저 ./scripts/init.sh 를 실행하세요."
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
