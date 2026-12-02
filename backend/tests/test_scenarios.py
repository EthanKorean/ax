def test_intro_가_문자열이면_검증이_잡는다():
    from app.scenarios import Scenario, validate_scenarios

    bad = Scenario(id="s", title="t", intro="문자열", scenes=[])  # type: ignore[arg-type]
    assert any("intro" in p for p in validate_scenarios([bad], []))
