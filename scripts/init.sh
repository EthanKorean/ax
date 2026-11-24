#!/usr/bin/env bash
# 처음 한 번 실행하는 설정: 파이썬 가상환경, 프론트 패키지, .env, (선택) Anthropic API 키 보관.
#
#   ./scripts/init.sh           설치하고, 보관된 API 키가 없으면 물어본다(건너뛰면 가짜 LLM 으로 동작)
#   ./scripts/init.sh --ask     보관된 API 키가 있어도 새로 입력받는다
#   ./scripts/init.sh --no-key  API 키를 묻지 않는다(설치만)
#
# API 키는 임의로 만들지 않고 사용자가 직접 입력한 값만 쓴다(숨김 입력). 입력값은 DEK 로 암호화해 .secrets.enc 에 보관한다.
set -euo pipefail
cd "$(dirname "$0")/.."
# shellcheck disable=SC1091
. ./scripts/lib/common.sh
# shellcheck disable=SC1091
. ./scripts/lib/vault.sh
# shellcheck disable=SC1091
. ./scripts/lib/secrets.sh

ask=0; nokey=0
for a in "$@"; do
  case "$a" in
    --ask) ask=1 ;;
    --no-key) nokey=1 ;;
    -h|--help) sed -n '2,9p' "$0" | sed 's/^# \{0,1\}//'; exit 0 ;;
    *) die "알 수 없는 옵션: $a" ;;
  esac
done

command -v openssl >/dev/null || die "openssl 이 필요합니다."
command -v node >/dev/null && command -v npm >/dev/null || die "Node.js(npm)가 필요합니다. https://nodejs.org 또는 brew install node"
python_ok || die "Python 3.10 이상이 필요합니다(python3 --version 확인). macOS: brew install python"

info "1/4 파이썬 가상환경과 패키지"
[ -d backend/.venv ] || python3 -m venv backend/.venv
backend/.venv/bin/python -m pip install --quiet --upgrade pip
backend/.venv/bin/python -m pip install --quiet -r backend/requirements-dev.txt

info "2/4 프론트엔드 패키지"
(cd frontend && npm install --no-audit --no-fund --silent)

info "3/4 .env (포트·모델 같은 비밀이 아닌 설정)"
if [ -f .env ]; then info ".env 가 이미 있어 그대로 둡니다."; else cp .env.example .env; info ".env 를 만들었습니다."; fi

info "4/4 Anthropic API 키"
have=0
if [ -f "$VAULT_FILE" ] && vault_get ANTHROPIC_API_KEY >/dev/null 2>&1; then have=1; fi
if [ "$nokey" = 1 ]; then
  info "키 입력을 건너뜁니다. 가짜 LLM 으로 화면을 먼저 볼 수 있습니다."
elif [ "$have" = 1 ] && [ "$ask" = 0 ]; then
  info "보관된 키가 있습니다. 다시 입력하려면 --ask"
elif [ ! -t 0 ]; then
  info "대화형 터미널이 아니라 키를 묻지 않습니다. 나중에 ./scripts/init.sh --ask 를 직접 실행하세요(키는 환경변수로 넘기지 않는 것을 권합니다)."
else
  if [ -f "$VAULT_FILE" ] && ! vault_available; then  # DEK 를 잃었거나 다르면 vault_set 이 기존 암호문을 못 읽어 새 키를 영영 저장할 수 없다
    moved="$VAULT_FILE.unreadable"
    [ ! -e "$moved" ] || moved="$moved.$(date +%Y%m%d-%H%M%S)"  # 먼저 옮겨 둔 암호문(복구 가능성)을 덮어쓰지 않는다
    mv -f "$VAULT_FILE" "$moved"
    info "기존 암호문을 풀 수 없어 ${moved} 로 옮겼습니다(DEK 를 복구하면 되살릴 수 있습니다). 새로 입력합니다."
  fi
  echo "  실제 Claude 로 평가하려면 API 키가 필요합니다. 입력은 화면에 보이지 않고, 암호화되어 .secrets.enc 에 보관됩니다." >&2
  echo "  키가 없거나 나중에 하려면 그냥 Enter(가짜 LLM 으로 동작합니다)." >&2
  while :; do
    IFS= read -r -s -p "  ANTHROPIC_API_KEY: " key; echo >&2
    [ -n "$key" ] || { info "건너뜁니다."; break; }
    if reason="$(secret_invalid_reason "$key" 256)"; then
      IFS= read -r -s -p "  확인(다시 입력): " key2; echo >&2
      [ "$key" = "$key2" ] || { echo "  두 입력이 다릅니다. 다시 입력하세요." >&2; continue; }
      vault_set ANTHROPIC_API_KEY "$key"
      info "보관했습니다(암호문: $VAULT_FILE, DEK: $DEK_FILE)."
      break
    else
      echo "  $reason 다시 입력하세요(건너뛰려면 Enter)." >&2
    fi
  done
  unset key key2
fi

echo
info "끝났습니다. 다음: ./scripts/run.sh  →  http://localhost:${AX_FRONTEND_PORT:-7100}"
