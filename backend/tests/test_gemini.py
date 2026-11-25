import pytest

from app.llm import GeminiClient, LlmError


def _client(monkeypatch, data):
    c = GeminiClient("gemini-3.5-flash-lite", "k" * 20)
    monkeypatch.setattr(c, "_post", lambda body: data)
    return c


def test_정상_응답은_생각_조각을_빼고_토큰을_합산한다(monkeypatch):
    c = _client(
        monkeypatch,
        {
            "candidates": [
                {"finishReason": "STOP", "content": {"parts": [{"text": "생각", "thought": True}, {"text": " 답 "}]}}
            ],
            "usageMetadata": {"promptTokenCount": 10, "candidatesTokenCount": 5, "thoughtsTokenCount": 7},
        },
    )
    r = c.complete(system="s", user="u")
    assert (r.text, r.input_tokens, r.output_tokens, r.refused) == ("답", 10, 12, False)


def test_안전_필터와_길이_제한(monkeypatch):
    assert _client(monkeypatch, {"promptFeedback": {"blockReason": "SAFETY"}}).complete(system="s", user="u").refused
    assert _client(monkeypatch, {"candidates": [{"finishReason": "SAFETY"}]}).complete(system="s", user="u").refused
    with pytest.raises(LlmError) as e:
        _client(monkeypatch, {"candidates": [{"finishReason": "MAX_TOKENS"}]}).complete(system="s", user="u")
    assert e.value.kind == "truncated"
    with pytest.raises(LlmError):
        _client(monkeypatch, {}).complete(system="s", user="u")
