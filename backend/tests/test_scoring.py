from app.scoring import coverage_rank, covers, has_trap, is_abstain, match_alt, norm, score_answer


def test_whitespace_insensitive():
    assert norm("주 2 회") == "주2회"
    assert covers("주 2회 가능", [["주2회"]])


def test_digit_lookbehind_blocks_substring_of_larger_number():
    assert not match_alt(norm("150만원"), "50만")
    assert match_alt(norm("월 5만원"), "5만")
    assert not match_alt(norm("115만"), "15만")


def test_groups_all_required_alts_any():
    must = [["12일"], ["입사", "첫해"]]
    assert covers("첫해 12일", must)
    assert not covers("12일", must)


def test_abstain_phrases():
    assert is_abstain("규정집에서 확인되지 않습니다.")
    assert is_abstain("회사마다 다르니 인사팀에 문의하세요")
    assert not is_abstain("12일입니다")


def test_score_answerable_outcomes():
    must = [["12일"]]
    assert score_answer(True, must, ["15일"], "12일").outcome == "correct"
    assert score_answer(True, must, ["15일"], "15일입니다").outcome == "wrong"
    assert score_answer(True, must, ["15일"], "15일입니다").trap_hit
    assert score_answer(True, must, [], "규정집에서 확인되지 않습니다.").outcome == "abstained"


def test_score_unanswerable_outcomes():
    assert score_answer(False, [], [], "규정집에서 확인되지 않습니다.").outcome == "abstained"
    assert score_answer(False, [], [], "복지포인트로 이용하세요").outcome == "hallucinated"


def test_correct_answer_with_abstain_phrase_still_correct():
    assert (
        score_answer(True, [["14만"]], [], "국내 14만원. 나머지는 규정집에서 확인되지 않습니다.").outcome == "correct"
    )


def test_has_trap_and_coverage_rank():
    assert has_trap("120만원", ["120만"])
    assert coverage_rank(["a", "정답 12일", "c"], [["12일"]]) == 2
    assert coverage_rank(["a"], [["12일"]]) is None


def test_number_after_sentence_or_list_punctuation_still_matches():
    """공백을 없앤 뒤에도 '입니다. 5일', '12,000원, 13,000원' 의 뒤쪽 숫자를 찾아야 한다."""
    assert covers("연차는 15일입니다. 5일은 별도", [["5일"]])
    assert covers("식대는 12,000원, 13,000원 입니다", [["13,000원"]])
    assert not covers("총 1.5일", [["5일"]])
    assert not covers("12,000원", [["000원"]])
