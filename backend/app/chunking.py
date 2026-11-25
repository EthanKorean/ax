"""문서를 조각(chunk)으로 자른다. 두 방식을 비교하는 것이 이 프로젝트의 단계 1 → 2 이다.

- fixed_chunks  : 글자 수로 기계적으로 자른다(1단계). 문장 중간에서 잘리고 어느 문서의 무엇인지 모른다.
- heading_chunks: '## 소제목' 단위로 자르고, 조각 앞에 「문서 > 소제목」과 상태·개정일을 붙인다(2단계).
"""

from __future__ import annotations

import re
from dataclasses import dataclass

from .corpus import Document


@dataclass(frozen=True)
class Chunk:
    id: str
    doc_id: str
    doc_title: str
    heading: str  # 고정 길이 조각은 ''
    text: str  # 검색 색인과 프롬프트에 들어가는 글


def fixed_chunks(doc: Document, size: int = 300, overlap: int = 40) -> list[Chunk]:
    if size <= overlap:
        raise ValueError("size 는 overlap 보다 커야 합니다")
    text, out, start, n = doc.text, [], 0, 0
    while start < len(text):
        piece = text[start : start + size].strip()
        if piece:
            n += 1
            out.append(Chunk(f"{doc.id}#{n}", doc.id, doc.title, "", piece))
        if start + size >= len(text):
            break
        start += size - overlap
    return out


_SECTION = re.compile(r"^##\s+(.+)$", re.M)


def heading_chunks(doc: Document) -> list[Chunk]:
    matches = list(_SECTION.finditer(doc.text))
    meta = f"{doc.status}" + (f", 최종 개정 {doc.revised}" if doc.revised else "")
    out = []
    for i, m in enumerate(matches):
        end = matches[i + 1].start() if i + 1 < len(matches) else len(doc.text)
        body = doc.text[m.end() : end].strip()
        if not body:
            continue
        heading = m.group(1).strip()
        out.append(
            Chunk(f"{doc.id}#{i + 1}", doc.id, doc.title, heading, f"「{doc.title} > {heading}」({meta})\n{body}")
        )
    return out
