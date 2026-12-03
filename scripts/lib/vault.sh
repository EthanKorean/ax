#!/usr/bin/env bash
# 비밀값을 DEK 로 암호화해 보관하는 모듈(bash 3.2 호환).
#  - 암호문: .secrets.enc (git 제외)
#  - DEK   : ~/.config/ax/dek.key (권한 600, 처음 쓸 때 생성)
#  - 방식  : AES-256-CBC + PBKDF2. 첫 줄 매직 문자열로 키가 맞는지 확인
#  - 형식  : KEY=VALUE 한 줄씩(대문자/숫자/_)
#  - 한계  : DEK 가 노출되면 소용없다. 로컬 개발용만.
#  - 위치 변경(테스트용): AX_VAULT_FILE, AX_DEK_FILE

VAULT_MAGIC="AXVAULT1"
VAULT_FILE="${AX_VAULT_FILE:-$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)/.secrets.enc}"
DEK_FILE="${AX_DEK_FILE:-${XDG_CONFIG_HOME:-$HOME/.config}/ax/dek.key}"
_VAULT_OPTS="-aes-256-cbc -pbkdf2 -iter 200000"

vault_valid_key() { # 로케일 문제로 [A-Z] 대신 문자를 나열
  case "$1" in
    ""|*[!ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789_]*|[0123456789_]*) return 1 ;;
  esac
  return 0
}

# DEK 가 없으면 만든다(암호문만 있으면 멈춘다)
vault_dek_ensure() {
  if [ -f "$DEK_FILE" ]; then
    [ -s "$DEK_FILE" ] || { echo "[vault] DEK 파일이 비어 있습니다: $DEK_FILE" >&2; return 1; }
    return 0
  fi
  if [ -f "$VAULT_FILE" ]; then
    echo "[vault] 암호문(${VAULT_FILE})은 있는데 DEK(${DEK_FILE})가 없습니다. DEK 를 복구하거나 암호문을 지우고 다시 저장하세요." >&2
    return 1
  fi
  local dir
  dir="$(dirname "$DEK_FILE")"
  if [ ! -d "$dir" ]; then
    (umask 077; mkdir -p "$dir") || return 1
    chmod 700 "$dir"
  fi
  (umask 077; openssl rand -base64 32 > "$DEK_FILE") || { rm -f "$DEK_FILE"; return 1; }
  chmod 600 "$DEK_FILE"
}

# 복호화한 평문을 stdout 으로(없으면 빈 출력)
_vault_plain() {
  [ -f "$VAULT_FILE" ] || return 0
  [ -f "$DEK_FILE" ] || { echo "[vault] DEK 가 없습니다: $DEK_FILE" >&2; return 1; }
  local out
  out="$(openssl enc -d $_VAULT_OPTS -pass "file:$DEK_FILE" -in "$VAULT_FILE" 2>/dev/null)" ||
    { echo "[vault] 복호화에 실패했습니다(DEK 가 다르거나 파일이 손상됨): $VAULT_FILE" >&2; return 1; }
  case "$out" in
    "$VAULT_MAGIC"*) ;;
    *) echo "[vault] 복호화 결과가 올바르지 않습니다(DEK 가 다름): $VAULT_FILE" >&2; return 1 ;;
  esac
  printf '%s\n' "$out" | sed 1d
}

# stdin 의 KEY=VALUE 를 암호화해 저장(임시 파일 → 바꿔치기)
_vault_write() {
  local body tmp
  body="$(cat)"
  vault_dek_ensure || return 1
  tmp="$(umask 077; mktemp "${VAULT_FILE}.XXXXXX")" || return 1
  if { printf '%s\n' "$VAULT_MAGIC"; if [ -n "$body" ]; then printf '%s\n' "$body"; fi; } |
      openssl enc $_VAULT_OPTS -salt -pass "file:$DEK_FILE" -out "$tmp"; then
    chmod 600 "$tmp"
    mv -f "$tmp" "$VAULT_FILE"
  else
    rm -f "$tmp"
    return 1
  fi
}

vault_set() { # KEY VALUE
  local k="$1" v="$2" cur
  vault_valid_key "$k" || { echo "[vault] 키 이름은 대문자로 시작하고 대문자/숫자/_ 만 쓸 수 있습니다: $k" >&2; return 1; }
  [ -n "$v" ] || { echo "[vault] 빈 값은 저장하지 않습니다: $k" >&2; return 1; }
  case "$v" in
    *$'\n'*|*$'\r'*) echo "[vault] 줄바꿈이 든 값은 저장할 수 없습니다: $k" >&2; return 1 ;;
  esac
  cur="$(_vault_plain)" || return 1
  { printf '%s\n' "$cur" | sed -e "/^${k}=/d" -e '/^$/d'; printf '%s=%s\n' "$k" "$v"; } | _vault_write
}

vault_get() { # KEY -> 값만 stdout (줄바꿈 없음). 없으면 1
  local k="$1" plain val
  vault_valid_key "$k" || { echo "[vault] 키 이름이 올바르지 않습니다: $k" >&2; return 1; }
  plain="$(_vault_plain)" || return 1
  val="$(printf '%s\n' "$plain" | sed -n "s/^${k}=//p" | head -n 1)"
  [ -n "$val" ] || return 1
  printf '%s' "$val"
}

vault_delete() { # KEY
  local k="$1" cur
  vault_valid_key "$k" || { echo "[vault] 키 이름이 올바르지 않습니다: $k" >&2; return 1; }
  cur="$(_vault_plain)" || return 1
  grep -q "^${k}=" <<<"$cur" || { echo "[vault] 없는 키입니다: $k" >&2; return 1; }
  printf '%s\n' "$cur" | sed -e "/^${k}=/d" -e '/^$/d' | _vault_write
}

vault_keys() { # 저장된 키 이름만(값은 출력하지 않음)
  local plain
  plain="$(_vault_plain)" || return 1
  printf '%s\n' "$plain" | sed -n 's/=.*//p'
}

# 암호문이 있고 DEK 로 풀리는가
vault_available() {
  [ -f "$VAULT_FILE" ] && [ -f "$DEK_FILE" ] && _vault_plain >/dev/null 2>&1
}

# 저장된 값을 환경변수로 올린다(이미 있는 값은 유지).
# 결과: VAULT_LOADED, VAULT_LOADED_KEYS, VAULT_REJECTED_KEYS
# VAULT_VALIDATOR: 값 검사 함수(실패하면 올리지 않음)
vault_export_presets() { # KEY...
  local k name v
  VAULT_LOADED=0; VAULT_LOADED_KEYS=""; VAULT_REJECTED_KEYS=""
  for k in "$@"; do
    name="${VAULT_ENV_PREFIX-}$k"
    [ -n "${!name:-}" ] && continue
    v="$(vault_get "$k" 2>/dev/null)" || continue
    if [ -n "${VAULT_VALIDATOR:-}" ] && ! "$VAULT_VALIDATOR" "$v" >/dev/null 2>&1; then
      VAULT_REJECTED_KEYS="${VAULT_REJECTED_KEYS:+$VAULT_REJECTED_KEYS }$k"
      continue
    fi
    export "$name=$v"
    VAULT_LOADED=$((VAULT_LOADED + 1))
    VAULT_LOADED_KEYS="${VAULT_LOADED_KEYS:+$VAULT_LOADED_KEYS }$k"
  done
  return 0
}

# 현재 환경의 값을 저장(빈 값·자리표시 제외). 결과: VAULT_SAVED
vault_save_secrets() { # KEY...
  local k v
  VAULT_SAVED=""
  for k in "$@"; do
    v="${!k:-}"
    case "$v" in ""|unused-existing-volume|placeholder-unused) continue ;; esac
    vault_set "$k" "$v" || return 1
    VAULT_SAVED="${VAULT_SAVED:+$VAULT_SAVED }$k"
  done
  return 0
}
