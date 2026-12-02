// 백엔드 API 응답의 모양. 필드 이름은 백엔드(JSON)와 같아야 하므로 snake_case 를 그대로 쓴다.

/** 어떤 LLM 으로 돌고 있는가. fake 는 키 없이 화면만 보는 시연용이다. */
export type LlmMode = 'claude' | 'gemini' | 'fake'

/** 질문 하나를 채점한 결과. error 는 호출 실패라 정답률 계산에서 뺀다. */
export type Outcome = 'correct' | 'abstained' | 'wrong' | 'hallucinated' | 'error'

// ---------------------------------------------------------------- 상태·단계

export interface Health {
  status: string
  company: string // 가상 회사 이름(서버의 COMPANY 한 곳에서 정한다)
  llm: {
    mode: LlmMode
    model: string
    effort: string | null // Claude 에만 있다
  }
  documents: number
  questions: number
  stages: number
  gate_min_score: number | null
}

export interface StageInfo {
  id: number
  name: string
  summary: string
}

// ---------------------------------------------------------------- 질문하기

/** 답변이 참고한 문서 조각. */
export interface Source {
  n: number // 답변 속 인용 번호 [n]
  chunk_id: string
  doc_id: string
  doc_title: string
  heading: string
  text: string
  score: number
  cited: boolean // 답변이 실제로 인용했는가
}

export interface AnswerOk {
  ok: true
  stage: number
  question: string
  answer: string
  sources: Source[]
  queries: string[] // 검색에 쓴 질의(3단계부터 확장된 질의가 들어간다)
  abstained: boolean // "규정집에서 확인되지 않습니다"라고 답했는가
  gated: boolean // 검색 점수가 낮아 모델을 부르지 않고 거른 경우
  refused: boolean // 모델의 안전 장치가 거절한 경우
  llm_calls: number
  input_tokens: number
  output_tokens: number
  latency_ms: number
  cached: boolean
  model: string
}

export interface AnswerErr {
  ok: false
  stage: number
  error: string // 화면에 그대로 보여 줄 한국어 메시지
  kind: string // auth, rate_limit 같은 원인 구분
}

export type AskAnswer = AnswerOk | AnswerErr

/** 레슨 본문에서 풀어 주는 용어. words 중 하나가 본문에 나오면 설명을 보여 준다. */
export interface GlossaryTerm {
  term: string // 사전에 보이는 이름
  words: string[] // 본문에서 찾을 말
  definition: string
}

// ---------------------------------------------------------------- 시나리오

export interface Scene {
  id: string
  qid: string
  question: string // 장면에서 민준이 묻는 말
  title: string
  situation: string // 이야기 속 상황
  stages: number[] // 비교해서 보여 줄 단계
  stuck: string // 앞 단계에서 막힌 것
  changed: string[] // 이번 단계에서 바꾼 것
  expected: string // 사람이 읽는 정답 설명
  watch: string // 이 장면에서 무엇을 볼지
}

export interface Scenario {
  id: string
  title: string
  intro: string[] // 소개를 짧은 항목으로
  scenes: Scene[]
}

/** 장면 하나에 한 단계가 답한 결과. verdict 는 평가 질문의 정답·함정 문구로 자동 판정한다. */
export type SceneAnswer = (AnswerOk & { verdict: Outcome }) | AnswerErr

export interface SceneResult {
  question: string
  answerable: boolean
  answers: SceneAnswer[]
}

/** 화면에서 시작한 평가 작업의 상태(서버가 웹소켓으로도 밀어 준다). */
export interface EvalStatus {
  state: 'idle' | 'running' | 'done' | 'error' | 'cancelled'
  done: number
  total: number
  message: string
  mode: 'claude' | 'gemini' | 'fake' | null // 이 작업을 돌린 종류. 끝나면 이 종류의 결과를 불러온다
  started_at?: number | null // 작업을 시작한 시각. 이전 작업의 상태와 구분하는 데 쓴다
}

// ---------------------------------------------------------------- LLM 설정

export interface LlmProvider {
  id: string
  name: string
  note: string
  models: string[]
  needs_key: boolean
  has_key: boolean // 키가 서버에 있는지만 알려 준다(값은 받지 않는다)
  key_url: string | null
}

export interface LlmOptions {
  current: { provider: string; model: string }
  providers: LlmProvider[]
}

// ---------------------------------------------------------------- 문서

export interface DocInfo {
  id: string
  title: string
  status: string
  revised: string
  active: boolean
  chars: number
}

export interface DocFull extends DocInfo {
  text: string
}

// ---------------------------------------------------------------- 평가 질문

export interface Question {
  id: string
  category: string
  question: string
  answerable: boolean // false 면 규정집에 답이 없는 질문(모른다고 해야 정답)
  must: string[][] // 정답에 들어 있어야 할 문구(안쪽 배열은 같은 뜻의 대체 표현)
  traps: string[] // 들어 있으면 틀린 문구
  gold_docs: string[] // 근거 문서
  computed: boolean // 계산이 필요한 질문인가
  derivation: string // 계산 과정
  note: string
}

// ---------------------------------------------------------------- 학습

export interface Section {
  title: string
  body: string
}

export interface Lesson {
  id: string
  stage: number | null
  title: string
  duration: string
  short: string // 목록에 보일 짧은 이름(단계 없는 레슨)
  badge: string // 목록의 동그라미 표시(단계 없는 레슨)
  try_questions: string[]
  sections: Section[]
}

// ---------------------------------------------------------------- 평가 결과

/** 한 단계의 지표. 비율은 0~1, 해당 없으면 null. */
export interface Metrics {
  // 질문 수
  answerable: number
  unanswerable: number
  errors: number

  // 정답
  accuracy: number | null
  missed_rate: number | null
  wrong_rate: number | null

  // 모른다고 해야 할 질문
  abstain_accuracy: number | null
  hallucination_rate: number | null

  // 검색
  hit_at_1: number | null
  hit_at_3: number | null
  mrr: number | null

  // 인용
  citation_rate: number | null
  citation_precision: number | null

  // 속도·비용
  latency_mean_ms: number | null
  latency_p50_ms: number | null
  llm_calls: number
  input_tokens: number
  output_tokens: number
  cost_usd: number | null
}

export interface ResultSource {
  n: number
  chunk_id: string
  doc_id: string
  doc_title: string
  heading: string
  score: number
  cited: boolean
}

export interface QResult {
  qid: string
  category: string
  question: string
  answerable: boolean
  outcome: Outcome
  answer: string
  sources: ResultSource[]
  queries: string[]
  retrieval_rank?: number | null // 근거 문서가 검색 결과 몇 번째에 있었나
  gated?: boolean
  error?: string | null
  trap_hit?: boolean
}

export interface StageRun {
  id: number
  name: string
  summary: string
  has_citations: boolean
  metrics: Metrics
  results: QResult[]
  diff_from_previous?: {
    fixed: string[] // 앞 단계에서 틀렸다가 고쳐진 질문 id
    regressed: string[] // 앞 단계에서 맞았다가 새로 틀린 질문 id
  }
}

export interface EvalRun {
  run_id: string
  created_at: string
  mode: LlmMode
  model: string
  effort: string | null
  top_k: number
  gate_min_score: number | null
  questions: number
  corpus: {
    documents: number
    characters: number
  }
  stages: StageRun[]
}
