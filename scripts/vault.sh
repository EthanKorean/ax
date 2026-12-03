#!/usr/bin/env bash
# 암호화 보관함 명령 (모듈: scripts/lib/vault.sh)
#
#   ./scripts/vault.sh set KEY      숨김 입력으로 저장(파이프 가능)
#   ./scripts/vault.sh get KEY      값 출력(스크립트용. 화면·로그에 남기지 말 것)
#   ./scripts/vault.sh list         키 이름만
#   ./scripts/vault.sh delete KEY   키 삭제
#   ./scripts/vault.sh path         암호문과 DEK 위치

set -euo pipefail
cd "$(dirname "$0")/.."
# shellcheck disable=SC1091
. ./scripts/lib/vault.sh
# shellcheck disable=SC1091
. ./scripts/lib/secrets.sh # secret_invalid_reason

usage() { sed -n '2,8p' "$0" | sed 's/^# \{0,1\}//'; exit "${1:-1}"; }

case "${1:-}" in
  set)
    k="${2:-}"; [ -n "$k" ] || usage
    if [ -t 0 ]; then
      IFS= read -r -s -p "${k} 값 (화면에 표시되지 않음): " v; echo >&2
      IFS= read -r -s -p "${k} 값 (확인): " v2; echo >&2
      [ "$v" = "$v2" ] || { echo "두 입력이 다릅니다." >&2; exit 1; }
    else
      IFS= read -r v || true # 개행 없는 EOF 에도 set -e 로 죽지 않게
    fi
    case "$k" in
      ANTHROPIC_API_KEY|GEMINI_API_KEY)
        reason="$(secret_invalid_reason "$v" 256)" || { echo "[vault] $k: $reason" >&2; exit 1; } ;;
    esac
    vault_set "$k" "$v"
    echo "저장했습니다: $k  (암호문: $VAULT_FILE)" >&2 ;;
  get)
    [ -n "${2:-}" ] || usage
    vault_get "$2" || { echo "[vault] 값을 읽지 못했습니다: $2" >&2; exit 1; }
    if [ -t 1 ]; then echo; fi ;; # 터미널일 때만 줄바꿈(&& 는 종료 코드 1)
  list)   vault_keys ;;
  delete) [ -n "${2:-}" ] || usage; vault_delete "$2"; echo "삭제했습니다: $2" >&2 ;;
  path)   echo "암호문: $VAULT_FILE"; echo "DEK   : $DEK_FILE" ;;
  -h|--help|help) usage 0 ;;
  *) usage ;;
esac
