"""LLM 제공자·모델 정보를 정하는 유일한 곳. 모델 이름이나 키 환경변수를 바꿀 때는 여기만 고친다.

각 제공자의 models 첫 번째가 기본 모델이다(AX_MODEL 을 비워 두면 이 값을 쓴다).
화면의 선택지로도 쓰이며, 목록에 없는 모델 이름도 형식(main.MODEL_RULE)에 맞으면 받는다.
"""

PROVIDERS = {
    "gemini": {
        "name": "Gemini",
        "key_env": "GEMINI_API_KEY",
        "key_url": "https://aistudio.google.com/apikey",
        "note": "무료 등급이 있습니다(분당·일일 요청 한도).",
        "models": ["gemini-3.5-flash-lite", "gemini-3.8-flash", "gemini-3.5-flash"],
    },
    "claude": {
        "name": "Claude",
        "key_env": "ANTHROPIC_API_KEY",
        "key_url": "https://console.anthropic.com/settings/keys",
        "note": "유료(선불 크레딧)입니다.",
        "models": ["claude-opus-5-5", "claude-sonnet-5-5", "claude-haiku-5-5"],
    },
    "fake": {
        "name": "가짜 LLM",
        "key_env": None,
        "key_url": None,
        "note": "무료·시연용. 숫자는 실제 성능이 아닙니다.",
        "models": ["fake"],
    },
}

DEFAULT_MODEL = {name: p["models"][0] for name, p in PROVIDERS.items()}
KEY_ENV = {name: p["key_env"] for name, p in PROVIDERS.items() if p["key_env"]}  # 키가 필요한 제공자만
