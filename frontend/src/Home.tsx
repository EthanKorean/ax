import { useState } from 'react'
import { CompanyName } from './CompanyName'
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
    {
      fact: 'stages',
      count: stages.length || '–',
      unit: '단계',
      title: stages.length ? `${stages.length}단계` : '단계',
    },
    { fact: 'docs', count: health?.documents ?? '–', unit: '개 규정 문서', title: '규정 문서' },
    { fact: 'questions', count: health?.questions ?? '–', unit: '개 질문', title: '평가 질문' },
  ]
  return (
    <div className="home">
      <section className="hero">
        <p className="eyebrow">AX 실습</p>
        <h2>사내 규정 챗봇, 한 단계씩 고쳐 보며 배워요</h2>
        <p className="lead">
          그냥 물어보면 그럴듯하게 틀리는 AI를, 회사 규정대로 답하도록 조금씩 고쳐 봅니다. 고칠 때마다 같은 질문으로
          채점해서 얼마나 나아졌는지 <b>숫자로</b> 확인해요.
        </p>
        <div className="hero-actions">
          <button className="primary" onClick={() => onGo('learn')}>
            학습 시작하기
          </button>
          <button className="ghost" onClick={() => onGo('scenario')}>
            이야기로 먼저 둘러보기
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
          <h3>무엇을 하나요?</h3>
          <ul>
            <li>
              회사 규정을 엉뚱하게 답하던 AI 챗봇을 <b>한 단계에 한 가지씩</b> 고쳐 봅니다.
            </li>
            <li>
              "좀 나아진 것 같은데?"가 아니라 <b>점수</b>로 확인합니다.
            </li>
            <li>
              {health?.company ? (
                <>
                  가상 회사 <CompanyName name={health.company} />의
                </>
              ) : (
                '가상 회사의'
              )}{' '}
              규정집으로 직접 질문해 볼 수 있어요.
            </li>
          </ul>
        </section>

        <section className="info-card">
          <span className="info-icon" aria-hidden>
            🙋
          </span>
          <h3>이런 분께 추천해요</h3>
          <ul>
            <li>회사 일에 AI를 써 보고 싶은데 어디서부터 시작할지 모르는 분</li>
            <li>ChatGPT에 회사 일을 물었다가 엉뚱한 답을 받아 본 분</li>
            <li>사내 문서로 답하는 챗봇(RAG)을 직접 만들어 보려는 기획자·개발자</li>
            <li>AI로 "좋아졌다"를 숫자로 확인해 팀에 설명해야 하는 분</li>
          </ul>
          <p className="muted small">코딩을 몰라도 화면만 보며 따라올 수 있어요.</p>
        </section>

        <section className="info-card">
          <span className="info-icon" aria-hidden>
            🧭
          </span>
          <h3>이렇게 둘러보세요</h3>
          <ol>
            <li>
              <b>학습</b> 탭의 "기본 개념"에서 꼭 필요한 말부터 짚고
            </li>
            <li>
              <b>시나리오</b>나 레슨의 "직접 해 보기"에서 질문을 던져 본 다음
            </li>
            <li>
              <b>평가</b> 탭에서 단계별 점수를 나란히 비교해 보세요
            </li>
          </ol>
        </section>
      </div>

      <h3 className="section-title">바로 가기</h3>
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
        이 소개 화면은 왼쪽 위 <b>ax</b>를 누르면 언제든 다시 볼 수 있어요.
      </p>
    </div>
  )
}
