# ax 프로젝트 규칙

사내 규정 Q&A(RAG)를 단계 0~4로 조금씩 개선하며 **같은 질문 51개로 전후를 숫자로 비교**하는 학습·포트폴리오 프로젝트(AX 직무 지원용). Python(FastAPI) + React(Vite, TS) 단일 앱. 구조·결과는 README, 학습 순서는 `lessons/`.

## 환경
- 포트: 프론트 **7100**, 백엔드 **7101**(127.0.0.1 에만 바인드), 화면 시험 7110/7111. macOS 의 7000 번은 AirPlay(ControlCenter)가 쓰므로 피한다.
- Python 3.10+, Node, openssl 필요. 모델 기본 `claude-opus-5-5`(`AX_MODEL`), 생각은 모델이 알아서 하고 깊이는 `AX_EFFORT`(medium)만 조절한다.
- Claude 호출은 `backend/app/llm.py` 한 곳. 안전 분류기 거절 시 서버 폴백(`fallbacks="default"`, 베타 헤더)을 켜 둔 것은 의도다. 키가 없으면 가짜 LLM(`AX_LLM=fake`)으로 동작하고 화면이 그렇게 표시한다.

## 프로젝트 셋팅 ("프로젝트 구성 셋팅해줘" / "실행해줘")
1. `./scripts/init.sh` 가 가상환경·패키지·`.env` 를 처리한다. 포트 7100/7101 이 비었는지 확인한다.
2. **API 키는 절대 임의로 만들거나 대신 넣지 않는다.** 사용자가 `! ./scripts/init.sh --ask` 로 직접 입력한다(숨김 입력). 키는 DEK 로 암호화돼 `.secrets.enc` 에 보관된다. 환경변수로 넘기는 방법은 값이 대화에 남으므로 권하지 않는다.
3. 키가 없어도 `./scripts/run.sh` 로 화면은 볼 수 있다(가짜 LLM, 숫자는 실제 성능이 아님).
4. 실행 후 `http://localhost:7100` 을 확인하고, 된 것·건너뛴 것·사용자가 할 것을 정리해 알린다.

## 비용 규칙 (중요)
- 실제 Claude 평가(`./scripts/eval.sh`)는 돈이 든다(51문항×5단계, 약 $4~5). **사용자 승인 없이 `--yes` 로 돌리지 않는다.** 예상 비용을 먼저 알린다. 같은 요청은 `backend/data/llm-cache` 에 캐시된다.
- 테스트와 화면 시험은 가짜 LLM 이라 무료다. 개발 중 확인은 `--fake` 나 pytest 로 한다.
- 결과 숫자는 실측 파일(`eval/results/*-claude.json`)에서만 가져온다. README·레슨에 측정하지 않은 숫자를 쓰지 않는다.

## 비밀 보관함(vault)
- 암호문 `.secrets.enc`(git 제외) + 저장소 밖 DEK `~/.config/ax/dek.key`. 모듈 `scripts/lib/vault.sh`, 명령 `scripts/vault.sh`, 시험 `scripts/test-vault.sh`(기본 bash 와 `/bin/bash` 3.2 둘 다).
- 보관된 값은 `run.sh`·`eval.sh` 가 환경변수로만 올린다. 값을 출력·로그·커밋에 남기지 않고, `.secrets.enc`·DEK 는 읽어 보여 주지 않는다.
- DEK 노출 시 소용없다는 한계는 감수한 설계다. 더 얹지 않는다.

## 구조 규칙
- 단계는 **한 번에 한 가지만** 바꾸는 것이 원칙이다(`pipeline.py` 의 `STAGES`). 전후 차이의 원인을 말할 수 있어야 한다. 현재 4단계는 여러 장치를 묶은 예외이며 README·레슨 4에 그렇게 적혀 있다. 새 단계를 더할 때는 한 가지씩 더한다.
- 평가 질문(`eval/questions.json`)의 표현을 프롬프트 예시에 쓰지 않는다(데이터 누수). 임계값(`gate.py`)을 평가 결과를 보고 점수가 오르도록 조정하지 않는다(과적합). 현재 값은 세트의 분포를 참고해 보수적으로 정했다는 한계를 문서에 밝혀 두었다.
- 질문·문서를 고치면 `backend/tests/test_data.py` 가 정답 문구가 근거 문서에 있는지 검사한다. 계산이 필요한 질문은 `computed` + `derivation` 을 적는다.
- 레슨(`lessons/NN-이름.md`)은 앱의 학습 탭이 그대로 읽는다. 형식은 `lessons/README.md`, 섹션 순서는 테스트가 검사한다.

## 검증
- `./scripts/test.sh`: pytest + 보관함 + 프론트 타입·빌드. 화면은 `./scripts/e2e.sh`(Playwright). 모양을 바꿨으면 스크린샷(라이트/다크, 모바일 폭)을 열어 직접 본다.

## 커밋
- 커밋/푸시는 사용자가 요청할 때만. 메시지는 `feat:` / `fix:` / `docs:` / `chore:` 로 시작하고 큰 범주로 묶는다. `Co-Authored-By` 줄은 넣지 않는다(사용자 규칙이 기본 안내보다 우선).

## 코드 리뷰
- 커밋·푸시 전에는 항상 `/code-review`(high, --fix)를 수정이 안 나올 때까지 반복하고, 리뷰가 실행하지 않았다고 한 검증은 직접 돌린다.
- 초기화 방식이 바뀌어 이전 버전 사용자가 `git pull` 뒤 해야 할 일이 생기면 README 에 "이전 버전에서 업데이트"를 적고 스크립트가 경고하게 한다.
