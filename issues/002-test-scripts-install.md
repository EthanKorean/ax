# 002. 패키지가 늘면 시험 스크립트가 안내 없이 실패

- 상태: 열림
- 상황: API 키 암호화로 `cryptography`, `node-forge` 가 추가됐다. 예전에 설치한 환경에서 `git pull` 뒤 `./scripts/test.sh`·`./scripts/e2e.sh` 를 바로 돌리면 모듈 오류가 난다. `./run.sh` 는 알아서 설치하므로 해당 없음.
- 임시 해결: `./install.sh` 를 먼저 실행
- 할 일: 두 스크립트에서 `install_needed` 로 검사해 안내한다.
