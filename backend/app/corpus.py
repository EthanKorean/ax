"""규정집(마크다운) 읽기. 문서 맨 위의 '- 상태:', '- 최종 개정:' 줄을 메타데이터로 읽는다."""

from __future__ import annotations

import re
from dataclasses import dataclass
from pathlib import Path


@dataclass(frozen=True)
class Document:
    id: str  # 파일 이름(확장자 제외)
    title: str
    status: str  # 시행 중 | 폐기 ...
    revised: str  # 최종 개정(갱신)일. 없으면 ''
    text: str

    @property
    def is_active(self) -> bool:
        return not self.status.startswith("폐기")


_STATUS = re.compile(r"^-\s*상태:\s*(.+)$", re.M)
_REVISED = re.compile(r"^-\s*최종\s*(?:개정|갱신):\s*(\S+)", re.M)
_TITLE = re.compile(r"^#\s+(.+)$", re.M)


def parse_document(doc_id: str, text: str) -> Document:
    title = _TITLE.search(text)
    status = _STATUS.search(text)
    revised = _REVISED.search(text)
    return Document(
        id=doc_id,
        title=title.group(1).strip() if title else doc_id,
        status=status.group(1).strip() if status else "",
        revised=revised.group(1).strip() if revised else "",
        text=text,
    )


def load_documents(directory: Path) -> list[Document]:
    if not directory.is_dir():
        raise FileNotFoundError(f"규정집 폴더가 없습니다: {directory}")
    files = sorted(p for p in directory.glob("*.md") if p.is_file())
    if not files:
        raise FileNotFoundError(f"규정집 폴더에 .md 문서가 없습니다: {directory}")
    return [parse_document(p.stem, p.read_text(encoding="utf-8")) for p in files]
