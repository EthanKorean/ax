import pytest
from fastapi.testclient import TestClient

from app.config import Settings, load_settings
from app.llm import LlmError
from app.main import create_app


@pytest.fixture()
def client(settings, tmp_path):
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
    assert len(client.get("/api/lessons").json()) == 6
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
    s = load_settings()
    assert s.llm == "fake"  # AX_LLM= 도 auto 로 본다(키가 없으면 가짜 LLM)
    monkeypatch.setenv("AX_LLM", "fake")
    assert (s.model, s.effort, s.top_k) == ("claude-opus-5-5", "medium", 4)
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
    assert (s.llm, s.model, s.effort_label, s.real) == ("gemini", "gemini-2.5-flash", None, True)
    monkeypatch.setenv("AX_LLM", "auto")
    assert load_settings().llm == "gemini"  # Claude 키가 없고 Gemini 키만 있으면 자동으로 gemini
