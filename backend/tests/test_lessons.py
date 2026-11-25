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
            and titles[-1] == "면접에서 말하기"
        )
        assert 1 <= len(l.try_questions) <= 4
