#!/usr/bin/env bash
# 가상환경·패키지·.env 를 만든다(키는 묻지 않음)
#
#   ./install.sh           설치
#   ./install.sh --check   설치가 필요하면 종료 코드 1
#
# run.sh 가 필요할 때 알아서 실행한다.
set -euo pipefail
cd "$(dirname "$0")/.."
# shellcheck disable=SC1091
. ./scripts/lib/common.sh

case "${1:-}" in
  "") ;;
  --check) if install_needed; then info "설치가 필요합니다: ./install.sh"; exit 1; else info "설치되어 있습니다."; exit 0; fi ;;
  -h|--help) sed -n '2,7p' "$0" | sed 's/^# \{0,1\}//'; exit 0 ;;
  *) die "알 수 없는 옵션: $1" ;;
esac

command -v openssl >/dev/null || die "openssl 이 필요합니다."
command -v node >/dev/null && command -v npm >/dev/null || die "Node.js(npm)가 필요합니다. https://nodejs.org 또는 brew install node"
python_ok || die "Python 3.10 이상이 필요합니다(python3 --version 확인). macOS: brew install python"

info "1/3 파이썬 가상환경과 패키지"
[ -d backend/.venv ] || python3 -m venv backend/.venv
backend/.venv/bin/python -m pip install --quiet --upgrade pip
backend/.venv/bin/python -m pip install --quiet -r backend/requirements-dev.txt

info "2/3 프론트엔드 패키지"
(cd frontend && npm install --no-audit --no-fund --silent)

info "3/3 .env (포트·모델 같은 비밀이 아닌 설정)"
if [ -f .env ]; then info ".env 가 이미 있어 그대로 둡니다."; else cp .env.example .env; info ".env 를 만들었습니다."; fi

deps_fingerprint > .install-stamp  # 성공했을 때만 기록
info "설치를 마쳤습니다. 다음: ./run.sh  →  http://localhost:${AX_FRONTEND_PORT:-7100}"
