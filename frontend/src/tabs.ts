/** 탭 정의는 여기 한 곳에서만 한다. 상단 메뉴(App)와 홈의 메뉴 카드(Home)가 이것을 읽어 쓴다. */
export const TABS = [
  { id: 'learn', label: '학습', icon: '📘', what: '개념부터 단계별로 차근차근. 처음이라면 여기부터' },
  { id: 'scenario', label: '시나리오', icon: '🎬', what: '신입 직원의 첫 주를 따라가며 체험해요' },
  { id: 'compare', label: '비교', icon: '🔍', what: '내 질문 하나를 모든 단계에 한꺼번에 물어봐요' },
  { id: 'eval', label: '평가', icon: '📊', what: '단계별 점수를 한 표에서 비교해요' },
  { id: 'docs', label: '문서', icon: '📄', what: 'AI가 참고하는 규정집을 직접 읽어 봐요' },
] as const

export type Tab = (typeof TABS)[number]['id']
/** 홈은 탭 목록(TABS)에는 없고, 상단 메뉴 첫 버튼 'ax' 를 누르면 나오는 페이지다. */
export type Page = Tab | 'home'
