"""학습 레슨(마크다운) 읽기. 파일은 GitHub 에서 그대로 읽히고, 앱의 학습 탭은 같은 파일을 섹션별로 보여 준다.

형식:
  ---
  stage: 1            (0~4. 단계와 연결되지 않는 레슨은 생략)
  title: 제목
  duration: 20분
  try: 질문 하나 | 질문 둘      (레슨 안에서 바로 물어볼 질문)
  short: 목록에 보일 짧은 이름   (단계가 없는 레슨용. 생략하면 제목)
  badge: 목록의 동그라미 표시    (단계가 없는 레슨용. 생략하면 ★)
  ---
  ## 섹션 제목
  본문(문단, '- ' 목록, '1. ' 번호 목록)
"""

from __future__ import annotations

import re
from dataclasses import dataclass, field
from pathlib import Path


@dataclass
class Section:
    title: str
    body: str


@dataclass
class Lesson:
    id: str
    stage: int | None
    title: str
    duration: str
    short: str = ""  # 목록에 보일 짧은 이름(단계 없는 레슨)
    badge: str = "★"  # 목록의 동그라미 표시(단계 없는 레슨)
    try_questions: list[str] = field(default_factory=list)
    sections: list[Section] = field(default_factory=list)


_FRONT = re.compile(r"\A---\n(.*?)\n---\n", re.S)
_H2 = re.compile(r"^##\s+(.+)$", re.M)


def parse_lesson(lesson_id: str, text: str) -> Lesson:
    meta: dict[str, str] = {}
    m = _FRONT.match(text)
    body = text
    if m:
        for line in m.group(1).splitlines():
            if ":" in line:
                k, v = line.split(":", 1)
                meta[k.strip()] = v.strip()
        body = text[m.end() :]
    heads = list(_H2.finditer(body))
    sections = [
        Section(h.group(1).strip(), body[h.end() : (heads[i + 1].start() if i + 1 < len(heads) else len(body))].strip())
        for i, h in enumerate(heads)
    ]
    stage = meta.get("stage", "").strip()
    return Lesson(
        id=lesson_id,
        stage=int(stage) if stage.isdigit() else None,
        title=meta.get("title", lesson_id),
        duration=meta.get("duration", ""),
        short=meta.get("short", ""),
        badge=meta.get("badge", "") or "★",
        try_questions=[q.strip() for q in meta.get("try", "").split("|") if q.strip()],
        sections=sections,
    )


def load_lessons(directory: Path) -> list[Lesson]:
    if not directory.is_dir():
        return []
    # 레슨 파일은 '00-이름.md' 처럼 숫자로 시작한다(README.md 같은 안내 문서는 레슨이 아니다).
    files = sorted(p for p in directory.glob("*.md") if re.match(r"\d\d-", p.name))
    return [parse_lesson(p.stem, p.read_text(encoding="utf-8")) for p in files]
