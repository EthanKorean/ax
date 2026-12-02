import { useCallback, useEffect, useState } from 'react'
import { api } from './api'
import { Compare } from './Compare'
import { Docs } from './Docs'
import { Evaluate } from './Evaluate'
import { Home } from './Home'
import { Learn } from './Learn'
import { LlmSettings } from './LlmSettings'
import { GITHUB_URL } from './links'
import { useServerStatus } from './useServerStatus'
import { Scenarios } from './Scenarios'
import { TABS, type Page } from './tabs'
import type { Health } from './types'

const fromHash = (): Page => {
  const h = window.location.hash.replace('#', '')
  return TABS.find((t) => t.id === h)?.id ?? 'home'
}

export interface Prefill {
  question: string
  nonce: number
}

export function App() {
  const [tab, setTab] = useState<Page>(fromHash)
  const { live, connected } = useServerStatus()
  const [httpHealth, setHttpHealth] = useState<Health | null>(null)
  const [down, setDown] = useState<string | null>(null)
  const [prefill, setPrefill] = useState<Prefill | null>(null)

  const go = useCallback((t: Page) => {
    window.location.hash = t
    setTab(t)
  }, [])
  useEffect(() => {
    const on = () => setTab(fromHash())
    window.addEventListener('hashchange', on)
    return () => window.removeEventListener('hashchange', on)
  }, [])

  const loadHealth = useCallback(
    () =>
      api<Health>('/api/health')
        .then((h) => {
          setHttpHealth(h)
          setDown(null)
        })
        .catch((e: Error) => {
          setHttpHealth(null)
          setDown(e.message)
        }),
    [],
  )
  // 웹소켓이 연결돼 있으면 서버가 상태를 밀어 주므로 따로 묻지 않는다. 연결이 없을 때만 HTTP 로 확인한다
  // (서버가 꺼졌는지 알려 주는 배너도 여기서 나온다).
  useEffect(() => {
    if (connected) {
      setDown(null)
      return
    }
    loadHealth()
    const t = setInterval(loadHealth, 3000)
    return () => clearInterval(t)
  }, [connected, loadHealth])
  const health = connected && live ? live.health : (httpHealth ?? live?.health ?? null) // 끊긴 사이에도 마지막 값을 유지해 화면이 초기화되지 않게 한다

  const modelKey = `${health?.llm.mode}/${health?.llm.model}` // 모델이 바뀌면 이전 모델의 답이 남지 않게 화면 상태를 새로 시작한다
  const tryQuestion = (q: string) => {
    setPrefill({ question: q, nonce: Date.now() })
    go('compare')
  }

  return (
    <div className="app">
      <header className="top">
        <nav aria-label="화면">
          <button
            className={tab === 'home' ? 'tab home-tab on' : 'tab home-tab'}
            aria-current={tab === 'home' ? 'page' : undefined}
            aria-label="홈으로(ax 소개)"
            title="ax 소개 보기"
            onClick={() => go('home')}
          >
            ax
          </button>
          {TABS.map((t) => (
            <button
              key={t.id}
              className={tab === t.id ? 'tab on' : 'tab'}
              aria-current={tab === t.id ? 'page' : undefined}
              onClick={() => go(t.id)}
            >
              {t.label}
            </button>
          ))}
        </nav>
        <div className="brand">
          <h1 className="sr-only">ax — AI 챗봇 개선 실습</h1>
          <span>회사 규정에 답하는 AI 챗봇을 한 단계씩 고쳐 보고, 얼마나 나아졌는지 점수로 확인해요</span>
        </div>
        <div className="top-right">
          <a className="gh-link" href={GITHUB_URL} target="_blank" rel="noreferrer" aria-label="GitHub 저장소 열기">
            GitHub
          </a>
          <LlmSettings health={health} onChanged={loadHealth} />
        </div>
      </header>

      {down && (
        <div className="banner bad" role="alert">
          ⚠ {down}
        </div>
      )}
      {health?.llm.mode === 'fake' && (
        <div className="banner warn" role="status">
          지금은 <b>시연용 가짜 AI</b>가 답하고 있어요. 화면은 모두 써 볼 수 있지만, 답과 점수는 실제 성능이
          아닙니다. 진짜 AI로 바꾸려면 오른쪽 위 <b>모델</b> 버튼에서 API 키를 넣어 주세요.
        </div>
      )}

      <main>
        {tab === 'home' && <Home health={health} onGo={go} />}
        {tab === 'learn' && <Learn key={modelKey} onTry={tryQuestion} onGo={go} />}
        {tab === 'scenario' && <Scenarios key={modelKey} onCompare={tryQuestion} />}
        {tab === 'compare' && (
          <Compare key={modelKey} prefill={prefill} onConsume={() => setPrefill(null)} health={health} />
        )}
        {tab === 'eval' && <Evaluate health={health} liveEval={connected ? live?.eval : null} />}
        {tab === 'docs' && <Docs company={health?.company} />}
      </main>
    </div>
  )
}
