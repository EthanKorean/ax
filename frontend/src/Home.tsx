import { useState } from 'react'
import { FactDetails, type Fact } from './FactDetails'
import { Modal } from './Modal'
import type { Health } from './types'
import { TABS, type Tab } from './tabs'
import { useStages } from './useStages'

type Go = (tab: Tab) => void

export function Home({ health, onGo }: { health: Health | null; onGo: Go }) {
  const [open, setOpen] = useState<Fact | null>(null)
  const stages = useStages()
  const FACTS: { fact: Fact; count: string | number; unit: string; title: string }[] = [
    { fact: 'stages', count: stages.length || '–', unit: '단계', title: `${stages.length}단계` },
    { fact: 'docs', count: health?.documents ?? '–', unit: '개 규정 문서', title: '규정 문서' },
    { fact: 'questions', count: health?.questions ?? '–', unit: '개 질문', title: '평가 질문' },
  ]
  return (
    <div className="home">
      <section className="hero">
        <p className="eyebrow">AX 실습</p>
        <h2>AI 챗봇을 5단계로 개선하며 배우는 실습</h2>
        <p className="lead">
          회사 규정에 정확히 답하도록 챗봇을 단계별로 고치고, 나아진 정도를 <b>숫자로</b> 확인합니다.
        </p>
        <div className="hero-actions">
          <button className="primary" onClick={() => onGo('learn')}>
            학습 시작하기
          </button>
          <button className="ghost" onClick={() => onGo('scenario')}>
            시나리오로 먼저 체험
          </button>
        </div>
        <ul className="facts" aria-label="이 앱의 규모 (눌러서 자세히 보기)">
          {FACTS.map((f) => (
            <li key={f.fact}>
              <button className="fact" onClick={() => setOpen(f.fact)} aria-label={`${f.title} 자세히 보기`}>
                <b>{f.count}</b>
                {f.unit}
              </button>
            </li>
          ))}
        </ul>
      </section>

      <div className="info-cards">
        <section className="info-card">
          <span className="info-icon" aria-hidden>
            🎯
          </span>
          <h3>이 페이지의 목적</h3>
          <ul>
            <li>
              AI 챗봇이 회사 규정을 정확히 답하도록 <b>단계별로 개선</b>해 봅니다.
            </li>
            <li>
              나아진 정도를 느낌이 아니라 <b>숫자</b>로 확인합니다.
            </li>
            <li>{health?.company ? `가상 회사 ${health.company}의` : '가상 회사의'} 규정집으로 직접 체험합니다.</li>
          </ul>
        </section>

        <section className="info-card">
          <span className="info-icon" aria-hidden>
            🙋
          </span>
          <h3>이런 분께 적합합니다</h3>
          <ul>
            <li>AI 도입(AX)에 처음 관심이 생긴 분</li>
            <li>ChatGPT는 써 봤지만 "회사 일에는 왜 틀리지?"가 궁금한 분</li>
            <li>사내 문서로 답하는 챗봇(RAG)을 만들어 보려는 기획자·개발자</li>
            <li>AI로 "좋아졌다"를 숫자로 확인해 팀에 설명해야 하는 분</li>
          </ul>
          <p className="muted small">코딩을 몰라도 화면만으로 따라올 수 있습니다.</p>
        </section>

        <section className="info-card">
          <span className="info-icon" aria-hidden>
            🧭
          </span>
          <h3>이런 순서로 보세요</h3>
          <ol>
            <li>
              <b>학습</b>의 "기본 개념"으로 AI·RAG·할루시네이션을 먼저 익힌다
            </li>
            <li>
              <b>시나리오</b>나 학습의 "직접 해 보기"로 질문해 본다
            </li>
            <li>
              <b>평가</b>에서 5단계 점수를 비교한다
            </li>
          </ol>
        </section>
      </div>

      <h3 className="section-title">메뉴</h3>
      <div className="menu-cards">
        {TABS.map((m) => (
          <button key={m.id} className="menu-card" onClick={() => onGo(m.id)}>
            <span className="menu-icon" aria-hidden>
              {m.icon}
            </span>
            <span className="menu-name">{m.label}</span>
            <span className="menu-what">{m.what}</span>
          </button>
        ))}
      </div>

      {open && (
        <Modal title={FACTS.find((f) => f.fact === open)?.title ?? ''} onClose={() => setOpen(null)}>
          <FactDetails
            fact={open}
            onOpenTab={(tab) => {
              setOpen(null)
              onGo(tab)
            }}
          />
        </Modal>
      )}

      <p className="muted small home-note">
        이 소개는 상단 메뉴의 <b>ax</b>를 누르면 언제든 다시 볼 수 있습니다.
        {health?.llm.mode === 'fake' && (
          <>
            {' '}
            지금은 시연용 가짜 AI라 답이 실제와 다릅니다. 오른쪽 위 <b>모델</b> 버튼에서 API 키를 넣으면 실제 AI로 볼 수
            있습니다.
          </>
        )}
      </p>
    </div>
  )
}
