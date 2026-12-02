/** 탭 정의는 여기 한 곳에서만 한다. 상단 메뉴(App)와 홈의 메뉴 카드(Home)가 이것을 읽어 쓴다. */
export const TABS = [
  { id: 'learn', label: '학습', icon: '📘', what: '개념부터 단계별로 배운다. 처음이면 여기서 시작' },
  { id: 'scenario', label: '시나리오', icon: '🎬', what: '신입 직원 이야기로 체험한다' },
  { id: 'compare', label: '비교', icon: '🔍', what: '내 질문을 5단계에 한꺼번에 물어본다' },
  { id: 'eval', label: '평가', icon: '📊', what: '5단계 점수를 한눈에 비교한다' },
  { id: 'docs', label: '문서', icon: '📄', what: 'AI가 참고하는 규정집을 본다' },
] as const

export type Tab = (typeof TABS)[number]['id']
/** 홈은 탭 목록(TABS)에는 없고, 상단 메뉴 첫 버튼 'ax' 를 누르면 나오는 페이지다. */
export type Page = Tab | 'home'
