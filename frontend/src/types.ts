export interface Health {
  status: string
  llm: { mode: 'claude' | 'fake'; model: string; effort: string | null }
  documents: number
  questions: number
  stages: number
  gate_min_score: number | null
}
export interface StageInfo { id: number; name: string; summary: string }
export interface Source {
  n: number; chunk_id: string; doc_id: string; doc_title: string; heading: string
  text: string; score: number; cited: boolean
}
export interface AnswerOk {
  ok: true; stage: number; question: string; answer: string; sources: Source[]; queries: string[]
  abstained: boolean; gated: boolean; refused: boolean; llm_calls: number
  input_tokens: number; output_tokens: number; latency_ms: number; cached: boolean; model: string
}
export interface AnswerErr { ok: false; stage: number; error: string; kind: string }
export type AskAnswer = AnswerOk | AnswerErr
export interface DocInfo { id: string; title: string; status: string; revised: string; active: boolean; chars: number }
export interface DocFull extends DocInfo { text: string }
export interface Question {
  id: string; category: string; question: string; answerable: boolean
  must: string[][]; traps: string[]; gold_docs: string[]; computed: boolean; derivation: string; note: string
}
export interface Section { title: string; body: string }
export interface Lesson {
  id: string; stage: number | null; title: string; duration: string
  try_questions: string[]; sections: Section[]
}
export interface Metrics {
  answerable: number; unanswerable: number; errors: number
  accuracy: number | null; missed_rate: number | null; wrong_rate: number | null
  abstain_accuracy: number | null; hallucination_rate: number | null
  hit_at_1: number | null; hit_at_3: number | null; mrr: number | null
  citation_rate: number | null; citation_precision: number | null
  latency_mean_ms: number | null; latency_p50_ms: number | null
  llm_calls: number; input_tokens: number; output_tokens: number; cost_usd: number | null
}
export interface ResultSource { n: number; chunk_id: string; doc_id: string; doc_title: string; heading: string; score: number; cited: boolean }
export interface QResult {
  qid: string; category: string; question: string; answerable: boolean
  outcome: 'correct' | 'abstained' | 'wrong' | 'hallucinated' | 'error'
  answer: string; sources: ResultSource[]; queries: string[]
  retrieval_rank?: number | null; gated?: boolean; error?: string | null; trap_hit?: boolean
}
export interface StageRun {
  id: number; name: string; summary: string; has_citations: boolean
  metrics: Metrics; results: QResult[]
  diff_from_previous?: { fixed: string[]; regressed: string[] }
}
export interface EvalRun {
  run_id: string; created_at: string; mode: 'claude' | 'fake'; model: string; effort: string | null
  top_k: number; gate_min_score: number | null; questions: number
  corpus: { documents: number; characters: number }; stages: StageRun[]
}
