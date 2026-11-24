from app.bm25 import Bm25Index, tokenize
from app.chunking import fixed_chunks, heading_chunks
from app.corpus import parse_document

DOC = "# 제목\n- 상태: 시행 중\n- 최종 개정: 2025-01-01\n\n## 연차\n입사 첫해 12일.\n\n## 재택\n주 2회 가능.\n"


def test_heading_chunks_split_by_h2_with_header():
    d = parse_document("x", DOC)
    cs = heading_chunks(d)
    assert [c.heading for c in cs] == ["연차", "재택"]
    assert cs[0].text.startswith("「제목 > 연차」(시행 중, 최종 개정 2025-01-01)")
    assert "12일" in cs[0].text and "주 2회" not in cs[0].text


def test_fixed_chunks_overlap_and_cover():
    d = parse_document("x", "가" * 700)
    cs = fixed_chunks(d, size=300, overlap=40)
    assert len(cs) == 3 and all(len(c.text) <= 300 for c in cs)


def test_fixed_chunks_rejects_bad_overlap():
    import pytest

    with pytest.raises(ValueError):
        fixed_chunks(parse_document("x", "a"), size=10, overlap=10)


def test_tokenize_korean_numbers():
    t = tokenize("재택근무를 13,000원 WFH")
    assert "재택근무를" in t and "재택" in t and "13000" in t and "wfh" in t


def test_bm25_ranks_relevant_first_and_skips_zero():
    d = parse_document("x", DOC)
    idx = Bm25Index(heading_chunks(d))
    top = idx.search("재택 며칠", 3)
    assert top[0][0].heading == "재택"
    assert idx.search("zzzz", 3) == []
