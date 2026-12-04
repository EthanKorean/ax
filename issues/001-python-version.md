# 001. Python 3.10 에서 설치 실패

- 상태: 열림
- 상황: README·CLAUDE.md·`scripts/lib/common.sh` 는 Python 3.10 이상을 허용하지만, `fastapi==0.165.0` 은 3.11 이상이 필요해 `./install.sh` 가 실패한다.
- 임시 해결: Python 3.12 로 `backend/.venv` 를 만든 뒤 `./install.sh`
- 할 일: 안내와 검사를 3.11 이상으로 올리거나, 의존성 버전을 낮춘다.
