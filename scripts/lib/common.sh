#!/usr/bin/env bash
# 스크립트 공용 함수(bash 3.2 호환)

die() { echo "[ax] $*" >&2; exit 1; }
info() { echo "[ax] $*" >&2; }

# 패키지 목록의 지문. 바뀌면 다시 설치
deps_fingerprint() {
  cat backend/requirements.txt backend/requirements-dev.txt frontend/package.json frontend/package-lock.json 2>/dev/null \
    | { shasum -a 256 2>/dev/null || sha256sum; } | cut -d' ' -f1
}

# 설치가 필요하면 0
install_needed() {
  [ -x backend/.venv/bin/python ] && [ -d frontend/node_modules ] || return 0
  [ "$(cat .install-stamp 2>/dev/null)" = "$(deps_fingerprint)" ] || return 0
  return 1
}

# .env 의 AX_ 설정만 읽는다(source 안 함). 기존 환경변수 우선
load_env() {
  local f="${1:-.env}" line k v
  [ -f "$f" ] || return 0
  while IFS= read -r line || [ -n "$line" ]; do
    line="${line%$'\r'}"
    case "$line" in AX_[A-Z0-9_]*=*) ;; *) continue ;; esac
    k="${line%%=*}"; v="${line#*=}"
    case "$k" in *[!A-Z0-9_]*) continue ;; esac
    v="${v%% #*}"; v="$(printf '%s' "$v" | sed -e 's/^[[:space:]]*//' -e 's/[[:space:]]*$//')"
    [ -n "${!k:-}" ] || export "$k=$v"
  done < "$f"
}

# 보관된 키를 환경변수로만 올린다(출력 안 함). 기존 값 우선
load_api_key() {
  # shellcheck disable=SC1091
  . ./scripts/lib/vault.sh
  # shellcheck disable=SC1091
  . ./scripts/lib/secrets.sh
  api_key_source=""
  local name
  for name in ANTHROPIC_API_KEY GEMINI_API_KEY; do _load_one_key "$name"; done
}

_load_one_key() { # 올리면 api_key_source 를 채운다
  local name="$1" cur v
  cur="${!name:-}"
  if [ -n "$cur" ]; then api_key_source="${api_key_source:-환경변수}"; return 0; fi
  [ -f "$VAULT_FILE" ] || return 0
  if ! v="$(vault_get "$name" 2>/dev/null)"; then
    vault_available || info "보관함을 풀지 못했습니다(DEK 가 없거나 다릅니다). ./scripts/init.sh --ask 로 다시 입력하세요. 지금은 가짜 LLM 으로 동작합니다."
    return 0
  fi
  if secret_invalid_reason "$v" 256 >/dev/null; then
    export "$name=$v"; api_key_source="${api_key_source:-보관함}"
  else
    info "보관된 $name 가 규칙에 맞지 않아 쓰지 않습니다. ./scripts/init.sh --ask 로 다시 입력하세요."
  fi
}

port_busy() { # 포트가 이미 쓰이는가
  lsof -nP -iTCP:"$1" -sTCP:LISTEN >/dev/null 2>&1
}

python_ok() { # python3 가 3.10 이상인가
  python3 -c 'import sys; sys.exit(0 if sys.version_info >= (3, 10) else 1)' 2>/dev/null
}
