#!/usr/bin/env bash
# install.sh, init.sh, run.sh, eval.sh, test.sh 가 공유하는 함수. macOS 기본 bash 3.2 호환.

die() { echo "[ax] $*" >&2; exit 1; }
info() { echo "[ax] $*" >&2; }

# 설치에 영향을 주는 파일(파이썬 패키지 목록, 프론트 패키지 잠금 파일)의 지문. 이 값이 바뀌면 다시 설치해야 한다.
deps_fingerprint() {
  cat backend/requirements.txt backend/requirements-dev.txt frontend/package.json frontend/package-lock.json 2>/dev/null \
    | { shasum -a 256 2>/dev/null || sha256sum; } | cut -d' ' -f1
}

# 설치가 안 돼 있거나, 마지막 설치 뒤 패키지 목록이 바뀌었으면 0(= 설치 필요)
install_needed() {
  [ -x backend/.venv/bin/python ] && [ -d frontend/node_modules ] || return 0
  [ "$(cat .install-stamp 2>/dev/null)" = "$(deps_fingerprint)" ] || return 0
  return 1
}

# .env 에서 AX_ 로 시작하는 설정만 읽는다(source 하지 않으므로 .env 에 쉘 코드가 있어도 실행되지 않는다). 이미 지정된 환경변수가 우선.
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

# 보관함에 ANTHROPIC_API_KEY 가 있으면 이 프로세스의 환경변수로만 올린다(출력·기록하지 않는다).
# 이미 환경에 있으면 그대로 두고, 보관된 값이 규칙을 어기면 올리지 않고 알린다.
load_api_key() {
  # shellcheck disable=SC1091
  . ./scripts/lib/vault.sh
  # shellcheck disable=SC1091
  . ./scripts/lib/secrets.sh
  api_key_source=""
  local name
  for name in ANTHROPIC_API_KEY GEMINI_API_KEY; do _load_one_key "$name"; done
}

_load_one_key() { # 이름 하나를 환경 또는 보관함에서 올린다. 올리면 api_key_source 를 채운다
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
