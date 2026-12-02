from app.lessons import load_lessons, parse_lesson


def test_parse_front_matter_and_sections():
    t = "---\nstage: 2\ntitle: T\nduration: 5분\ntry: a | b\n---\n## 목표\n본문\n## 정리\n끝\n"
    l = parse_lesson("x", t)
    assert (l.stage, l.title, l.try_questions) == (2, "T", ["a", "b"]) and [s.title for s in l.sections] == [
        "목표",
        "정리",
    ]


def test_readme_is_not_a_lesson(settings):
    assert "README" not in [l.id for l in load_lessons(settings.lessons_dir)]


def test_real_lessons_cover_stages_and_have_flow(settings):
    ls = [l for l in load_lessons(settings.lessons_dir) if l.stage is not None]
    assert sorted(l.stage for l in ls) == [0, 1, 2, 3, 4]
    for l in ls:
        titles = [s.title for s in l.sections]
        assert (
            titles[0] == "한 줄 목표"
            and "가설" in titles
            and "직접 해 보기" in titles
            and titles[-1] == "업무에서 설명하기"
        )
        assert 1 <= len(l.try_questions) <= 4


def test_용어_사전은_형식이_맞고_용어가_겹치지_않는다(settings):
    import json

    terms = json.loads((settings.lessons_dir / "glossary.json").read_text(encoding="utf-8"))
    assert terms and all(t["term"] and t["words"] and t["definition"] for t in terms)
    words = [w for t in terms for w in t["words"]]
    assert len(words) == len(set(words)), "같은 말이 두 용어에 들어 있으면 어느 설명을 보일지 알 수 없다"


def test_단계_없는_레슨은_짧은_이름과_표시를_가진다():
    t = "---\ntitle: 긴 제목 — 설명\nduration: 5분\nshort: 짧게\nbadge: ▶\n---\n## 본문\n내용\n"
    l = parse_lesson("x", t)
    assert (l.stage, l.short, l.badge) == (None, "짧게", "▶")
    d = parse_lesson("y", "---\ntitle: T\nduration: 5분\n---\n## 본문\n내용\n")
    assert (d.short, d.badge) == ("", "★")  # 생략하면 제목·★ 로 보인다(화면에서 대체)
