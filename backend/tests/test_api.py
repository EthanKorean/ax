import base64

import pytest
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import padding
from fastapi.testclient import TestClient

from app.config import Settings, load_settings
from app.llm import LlmError
from app.providers import DEFAULT_MODEL
from app.main import create_app


@pytest.fixture()
def client(settings, tmp_path, monkeypatch):
    for k in ("GEMINI_API_KEY", "ANTHROPIC_API_KEY"):  # 개발자 환경에 키가 있어도 실제 호출로 번지지 않게
        monkeypatch.delenv(k, raising=False)
    s = Settings(
        settings.docs_dir,
        settings.questions_file,
        tmp_path / "results",
        settings.lessons_dir,
        None,
        "fake",
        "fake",
        "medium",
        4,
    )
    return TestClient(create_app(s), base_url="http://localhost")


def test_health_and_lists(client):
    h = client.get("/api/health").json()
    assert h["status"] == "ok" and h["llm"]["mode"] == "fake" and h["documents"] == 14
    assert len(client.get("/api/stages").json()) == 5
    assert len(client.get("/api/docs").json()) == 14
    assert len(client.get("/api/lessons").json()) == 7
    assert client.get("/api/docs/nope").status_code == 404


def test_ask_all_stages(client):
    r = client.post("/api/ask", json={"question": "재택근무는 주 몇 회 가능한가요?"}).json()
    assert [a["stage"] for a in r["answers"]] == [0, 1, 2, 3, 4] and all(a["ok"] for a in r["answers"])


@pytest.mark.parametrize(
    "body",
    [
        {"question": ""},
        {"question": "  "},
        {"question": "x" * 501},
        {"question": "a", "stages": [9]},
        {"question": "a", "stages": [1, 1]},
        {"question": "a", "stages": []},
    ],
)
def test_ask_validation(client, body):
    assert client.post("/api/ask", json=body).status_code == 422


def test_host_header_checked(client):
    assert client.get("/api/health", headers={"host": "evil.example"}).status_code == 400


def test_eval_latest_404_then_served(client, settings):
    assert client.get("/api/eval/latest").status_code == 404


def test_llm_error_is_friendly(settings, tmp_path, monkeypatch):
    s = Settings(
        settings.docs_dir, settings.questions_file, tmp_path, settings.lessons_dir, None, "fake", "fake", "medium", 4
    )
    app = create_app(s)
    from app import main

    def boom(self, question, stage_id):
        raise LlmError("auth", "키가 올바르지 않습니다")

    monkeypatch.setattr(main.Pipeline, "answer", boom)
    a = (
        TestClient(app, base_url="http://localhost")
        .post("/api/ask", json={"question": "a", "stages": [1]})
        .json()["answers"][0]
    )
    assert a["ok"] is False and a["kind"] == "auth"


def test_rate_limit(settings, tmp_path):
    s = Settings(
        settings.docs_dir, settings.questions_file, tmp_path, settings.lessons_dir, None, "fake", "fake", "medium", 4
    )
    c = TestClient(create_app(s), base_url="http://localhost")
    codes = [c.post("/api/ask", json={"question": "a", "stages": [0]}).status_code for _ in range(32)]
    assert codes.count(429) == 2


def test_claude_mode_without_key_fails_at_startup(monkeypatch):
    import pytest

    from app.config import load_settings

    monkeypatch.setenv("AX_LLM", "claude")
    monkeypatch.delenv("ANTHROPIC_API_KEY", raising=False)
    with pytest.raises(ValueError, match="ANTHROPIC_API_KEY"):
        load_settings()


def test_blank_env_values_fall_back_to_defaults(monkeypatch):
    from app.config import load_settings

    for k in ("AX_MODEL", "AX_EFFORT", "AX_TOP_K", "AX_LLM"):
        monkeypatch.setenv(k, "")
    monkeypatch.delenv("ANTHROPIC_API_KEY", raising=False)
    monkeypatch.delenv("GEMINI_API_KEY", raising=False)
    s = load_settings()
    assert s.llm == "fake"  # AX_LLM= 도 auto 로 본다(키가 없으면 가짜 LLM)
    monkeypatch.setenv("AX_LLM", "fake")
    assert (s.model, s.effort, s.top_k) == (DEFAULT_MODEL["fake"], "medium", 4)  # 비워 두면 그 제공자의 기본 모델
    monkeypatch.setenv("AX_TOP_K", "abc")
    with pytest.raises(ValueError, match="AX_TOP_K"):
        load_settings()


def test_invalid_effort_fails_at_startup(monkeypatch):
    from app.config import load_settings

    monkeypatch.setenv("AX_LLM", "fake")
    monkeypatch.setenv("AX_EFFORT", "ultra")
    with pytest.raises(ValueError, match="AX_EFFORT"):
        load_settings()


def test_gemini_모드는_키가_있을_때만_켜지고_claude_모델명이_남아도_기본_모델을_쓴다(monkeypatch):
    for k in ("AX_MODEL", "AX_LLM", "ANTHROPIC_API_KEY", "GEMINI_API_KEY"):
        monkeypatch.delenv(k, raising=False)
    monkeypatch.setenv("AX_LLM", "gemini")
    with pytest.raises(ValueError, match="GEMINI_API_KEY"):
        load_settings()
    monkeypatch.setenv("GEMINI_API_KEY", "x" * 20)
    monkeypatch.setenv("AX_MODEL", "claude-opus-5-5")
    s = load_settings()
    assert (s.llm, s.model, s.effort_label, s.real) == ("gemini", "gemini-3.5-flash-lite", None, True)
    monkeypatch.setenv("AX_LLM", "auto")
    assert load_settings().llm == "gemini"  # Claude 키가 없고 Gemini 키만 있으면 자동으로 gemini


def test_화면에서_제공자를_바꾸고_키는_돌려주지_않는다(client):
    opts = client.get("/api/llm").json()
    assert opts["current"] == {"provider": "fake", "model": "fake"}
    assert {p["id"] for p in opts["providers"]} == {"gemini", "claude", "fake"}
    assert "api_key" not in str(opts) and all("key_env" not in p for p in opts["providers"])
    # 키 없이 gemini 로 바꾸면 거부, 이전 설정 유지
    assert client.post("/api/llm", json={"provider": "gemini", "model": "gemini-3.5-flash-lite"}).status_code == 400
    assert client.get("/api/health").json()["llm"]["mode"] == "fake"
    # 형식이 틀린 키·모델·제공자 거부
    bad = [
        {"provider": "gemini", "model": "gemini-3.5-flash-lite", "api_key_enc": _encrypt(client, "짧음")},
        {"provider": "gemini", "model": "../x", "api_key_enc": _encrypt(client, "x" * 20)},
        {"provider": "nope", "model": "m"},
    ]
    assert all(client.post("/api/llm", json=b).status_code == 400 for b in bad)
    # 가짜로 되돌리기는 키 없이 된다
    assert client.post("/api/llm", json={"provider": "fake", "model": "fake"}).status_code == 200


def _encrypt(client, plain: str) -> str:
    pem = client.get("/api/llm/public-key").json()["public_key"]
    oaep = padding.OAEP(mgf=padding.MGF1(hashes.SHA256()), algorithm=hashes.SHA256(), label=None)
    return base64.b64encode(serialization.load_pem_public_key(pem.encode()).encrypt(plain.encode(), oaep)).decode()


def test_API_키는_암호화해_보내야_받는다(client):
    fake = {"provider": "fake", "model": "fake"}
    secret = "k" * 256  # 허용하는 가장 긴 키
    r = client.post("/api/llm", json={**fake, "api_key_enc": _encrypt(client, secret)})
    assert r.status_code == 200 and secret not in r.text
    assert next(p for p in r.json()["providers"] if p["id"] == "fake")["has_key"]
    # 평문 필드는 거절
    r = client.post("/api/llm", json={**fake, "api_key": secret})
    assert r.status_code == 422 and secret not in r.text and "새로고침" in r.json()["error"]
    # 암호문이 아니거나 깨진 값은 거절
    for broken in ("평문", "aGVsbG8=", "A" * 512):
        r = client.post("/api/llm", json={**fake, "api_key_enc": broken})
        assert r.status_code == 400 and "복호화" in r.json()["error"]


def test_초기화는_처음_설정으로_되돌린다(client):
    assert client.post("/api/llm", json={"provider": "fake", "model": "fake"}).status_code == 200
    r = client.post("/api/llm/reset", json={})
    assert r.status_code == 200 and r.json()["current"] == {"provider": "fake", "model": "fake"}
    assert all(not p["has_key"] for p in r.json()["providers"])


def test_시나리오_장면은_정답_여부를_판정해_돌려준다(client):
    sc = client.get("/api/scenarios").json()
    assert sc and all(c["stages"] for s in sc for c in s["scenes"])
    r = client.post("/api/scenes/ask", json={"scenario_id": sc[0]["id"], "scene_id": sc[0]["scenes"][0]["id"]}).json()
    assert r["answerable"] is True and len(r["answers"]) == len(sc[0]["scenes"][0]["stages"])
    assert all(a["ok"] and a["verdict"] in ("correct", "abstained", "wrong", "hallucinated") for a in r["answers"])
    assert client.post("/api/scenes/ask", json={"scenario_id": "nope", "scene_id": "x"}).status_code == 404


def test_시나리오_데이터가_평가_질문과_맞는다(settings, questions):
    from app.scenarios import load_scenarios, validate_scenarios

    scenarios = load_scenarios(settings.questions_file.parent / "scenarios.json")
    assert validate_scenarios(scenarios, questions) == []


def test_ask_는_평가_질문과_같은_문장이면_정답_판정을_붙인다(client):
    known = client.post(
        "/api/ask", json={"question": "재택근무는 일주일에 며칠까지 할 수 있나요?", "stages": [1]}
    ).json()
    assert known["answerable"] is True and known["answers"][0]["verdict"] in ("correct", "abstained", "wrong")
    free = client.post("/api/ask", json={"question": "점심 메뉴 추천해 주세요", "stages": [1]}).json()
    assert free["answerable"] is None and "verdict" not in free["answers"][0]


def test_화면에서_평가를_시작하면_끝난_뒤_결과가_저장되어_읽힌다(client):
    import time

    assert client.get("/api/eval/latest").status_code == 404
    est = client.post("/api/eval/estimate").json()
    assert est["questions"] == 51 and est["stages"] == 5 and est["calls"] > 0
    assert client.post("/api/eval/start", content="x", headers={"content-type": "text/plain"}).status_code == 415
    assert client.post("/api/eval/start", json={}).status_code == 200
    for _ in range(100):
        st = client.get("/api/eval/status").json()
        if st["state"] != "running":
            break
        time.sleep(0.1)
    assert st["state"] == "done" and st["done"] == st["total"] == 255, st
    latest = client.get("/api/eval/latest").json()
    assert latest["mode"] == "fake" and len(latest["stages"]) == 5


def test_auto_는_두_키가_모두_있으면_claude_를_고른다(monkeypatch):
    for k in ("AX_MODEL", "AX_LLM"):
        monkeypatch.delenv(k, raising=False)
    monkeypatch.setenv("AX_LLM", "auto")
    monkeypatch.setenv("ANTHROPIC_API_KEY", "x" * 20)
    monkeypatch.setenv("GEMINI_API_KEY", "y" * 20)
    assert load_settings().llm == "claude"


def test_최근_결과는_mode_를_주면_그_종류만_찾는다(tmp_path):
    from app.evaluate import load_latest, save_run

    save_run({"run_id": "20260101-000000", "mode": "claude", "marker": "c"}, tmp_path)
    save_run({"run_id": "20260102-000000", "mode": "gemini", "marker": "g"}, tmp_path)
    assert load_latest(tmp_path)["marker"] == "c"  # 기본: 실제 Claude 결과 우선
    assert load_latest(tmp_path, "gemini")["marker"] == "g"  # 방금 돌린 종류를 지정하면 그 결과
    assert load_latest(tmp_path, "fake") is None


def test_웹소켓은_상태를_밀어_주고_다른_사이트의_접속은_거절한다(client):
    from starlette.websockets import WebSocketDisconnect

    import os

    port = int(os.environ.get("AX_FRONTEND_PORT") or 7100)  # 서버가 허용하는 화면 포트와 같은 값을 쓴다
    local = {
        "host": "localhost",
        "origin": f"http://localhost:{port}",
    }  # 시험 클라이언트는 웹소켓에 testserver 호스트를 쓴다
    with client.websocket_connect("/ws/status", headers=local) as ws:
        msg = ws.receive_json()
    assert msg["health"]["status"] == "ok" and msg["eval"]["state"] in ("idle", "running", "done", "error", "cancelled")
    with pytest.raises(WebSocketDisconnect) as e:  # 다른 사이트의 페이지가 접속하려 하면 받아 주지 않고 닫는다
        with client.websocket_connect("/ws/status", headers={**local, "origin": "http://evil.example"}):
            pass
    assert e.value.code == 1008


def test_재시도_대기는_평가_스레드의_중단_신호에만_멈춘다():
    import threading
    import time

    from app.llm import GeminiClient, LlmError, StoppableClient

    c = GeminiClient("m", "k" * 20)

    class Sleeper:  # 재시도 대기 중인 클라이언트를 흉내 낸다
        model = "m"

        def cache_id(self):
            return "s"

        def complete(self, **_):
            c._sleep(60)

    stop = threading.Event()
    stop.set()
    start = time.monotonic()
    with pytest.raises(LlmError) as e:  # 평가가 쓰는 StoppableClient 를 거치면 바로 멈춘다
        StoppableClient(Sleeper(), stop).complete(system="", user="")
    assert e.value.kind == "cancelled" and time.monotonic() - start < 1
    start = time.monotonic()
    c._sleep(0.3)  # 일반 호출은 같은 신호가 켜져 있어도 영향받지 않고 정해진 시간만큼 기다린다
    assert time.monotonic() - start >= 0.25
