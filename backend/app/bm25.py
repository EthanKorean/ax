"""키워드 검색(BM25). 라이브러리 없이 직접 구현했다.

한국어는 조사가 붙어 단어가 달라지므로(재택근무는/재택근무를) 3글자 이상 단어는 통째로와 글자 2개 단위(bigram)를 함께 색인한다.
한 글자 한글(조사 등)은 버린다. 숫자는 쉼표를 뗀다(13,000 -> 13000).
"""

from __future__ import annotations

import math
import re
from collections import Counter

from .chunking import Chunk

_TOKEN = re.compile(r"[0-9]+(?:[.,][0-9]+)*|[A-Za-z]+|[가-힣]+")


def tokenize(text: str) -> list[str]:
    out: list[str] = []
    for m in _TOKEN.finditer(text.lower()):
        t = m.group()
        if "가" <= t[0] <= "힣":
            if len(t) < 2:
                continue
            out.append(t)
            if len(t) >= 3:
                out.extend(t[i : i + 2] for i in range(len(t) - 1))
        else:
            out.append(t.replace(",", ""))
    return out


class Bm25Index:
    def __init__(self, chunks: list[Chunk], k1: float = 1.5, b: float = 0.75):
        self.chunks = chunks
        self.k1, self.b = k1, b
        self._tf = [Counter(tokenize(c.text)) for c in chunks]
        self._len = [sum(tf.values()) for tf in self._tf]
        self._avg = (sum(self._len) / len(self._len)) if self._len else 0.0
        df: Counter[str] = Counter()
        for tf in self._tf:
            df.update(tf.keys())
        n = len(chunks)
        self._idf = {t: math.log(1 + (n - d + 0.5) / (d + 0.5)) for t, d in df.items()}

    def scores(self, query: str) -> list[float]:
        q = Counter(tokenize(query))
        out = []
        for tf, ln in zip(self._tf, self._len):
            s = 0.0
            for term in q:
                f = tf.get(term)
                if not f:
                    continue
                denom = f + self.k1 * (1 - self.b + self.b * ln / (self._avg or 1.0))
                s += self._idf[term] * (f * (self.k1 + 1)) / denom
            out.append(s)
        return out

    def search(self, query: str, k: int) -> list[tuple[Chunk, float]]:
        sc = self.scores(query)
        order = sorted(range(len(sc)), key=lambda i: (-sc[i], i))
        return [(self.chunks[i], sc[i]) for i in order[:k] if sc[i] > 0]
