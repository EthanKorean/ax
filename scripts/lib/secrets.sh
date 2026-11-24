#!/usr/bin/env bash
# ANTHROPIC_API_KEY 검증 규칙. vault.sh, init.sh 가 source 한다. macOS 기본 bash 3.2 호환.
# API 키는 영문/숫자/-/_ 로 이뤄지고 길이는 100자 안팎이다. 쉘에 그대로 전개되므로 공백·따옴표·$·백틱 등은 거부한다.

SECRET_MIN=8

# 실패 시 사유를 stdout 으로 출력하고 1 반환.
secret_invalid_reason() { # value maxbytes
  local v="$1" max="$2" bytes
  bytes="$(printf '%s' "$v" | wc -c | tr -d ' ')"
  if [ "$bytes" -lt "$SECRET_MIN" ]; then echo "${SECRET_MIN}자 이상이어야 합니다."; return 1; fi
  if [ "$bytes" -gt "$max" ]; then echo "최대 ${max}바이트까지 가능합니다."; return 1; fi
  if printf '%s' "$v" | LC_ALL=C grep -q '[^ -~]'; then echo "영문/숫자/기호(ASCII)만 사용할 수 있습니다."; return 1; fi
  case "$v" in
    *[\'\"\\\$\`\ ]*) echo "작은따옴표 ' 큰따옴표 \" 역슬래시 \\ 달러 \$ 백틱 \` 공백은 사용할 수 없습니다."; return 1 ;;
  esac
  return 0
}
