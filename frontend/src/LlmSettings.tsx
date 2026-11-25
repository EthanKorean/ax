import { useEffect, useState } from 'react'
import { api } from './api'
import type { Health, LlmOptions } from './types'

/** 헤더의 'LLM' 버튼과 설정 패널. 제공자·모델을 고르고 API 키를 넣는다. 키는 서버 메모리에만 보관된다. */
export function LlmSettings({ health, onChanged }: { health: Health | null; onChanged: () => void }) {
  const [open, setOpen] = useState(false)
  const [options, setOptions] = useState<LlmOptions | null>(null)
  const [provider, setProvider] = useState('')
  const [model, setModel] = useState('')
  const [apiKey, setApiKey] = useState('')
  const [save, setSave] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!open) return
    setError(null)
    api<LlmOptions>('/api/llm')
      .then((o) => {
        setOptions(o)
        setProvider(o.current.provider)
        setModel(o.current.model)
      })
      .catch((e: Error) => setError(e.message))
  }, [open])

  const chosen = options?.providers.find((p) => p.id === provider)

  const pickProvider = (id: string) => {
    setProvider(id)
    setModel(options?.providers.find((p) => p.id === id)?.models[0] ?? '')
    setApiKey('')
    setError(null)
  }

  const apply = async () => {
    setBusy(true)
    setError(null)
    try {
      const res = await api<LlmOptions & { saved?: boolean }>('/api/llm', {
        provider,
        model,
        api_key: apiKey.trim() || undefined,
        save,
      })
      const wantedSave = save && apiKey.trim() !== '' && !!chosen?.needs_key
      setApiKey('') // 화면에 남겨 두지 않는다
      onChanged()
      if (wantedSave && !res.saved) {
        // 적용은 됐지만 보관함 저장이 실패했다. 조용히 닫으면 서버를 다시 켠 뒤에야 알게 된다
        setError('적용했지만 암호화 저장에는 실패했습니다. 서버를 다시 켜면 키를 다시 입력해야 합니다.')
        return
      }
      setOpen(false)
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const reset = async () => {
    if (!window.confirm('화면에서 입력한 키를 지우고, 모델 설정을 처음 상태로 되돌릴까요?')) return
    setBusy(true)
    setError(null)
    try {
      const o = await api<LlmOptions>('/api/llm/reset', {})
      setOptions(o)
      setProvider(o.current.provider)
      setModel(o.current.model)
      setApiKey('')
      onChanged()
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const label = health ? (health.llm.mode === 'fake' ? '가짜 LLM' : health.llm.model) : 'LLM'

  return (
    <div className="llm">
      <button className="llm-btn" aria-expanded={open} onClick={() => setOpen(!open)}>
        모델: <b>{label}</b> ▾
      </button>
      {open && (
        <div className="llm-panel" role="dialog" aria-label="LLM 설정">
          {!options ? (
            <p className="muted small">{error ?? '불러오는 중…'}</p>
          ) : (
            <>
              <div className="llm-row" role="radiogroup" aria-label="제공자">
                {options.providers.map((p) => (
                  <button
                    key={p.id}
                    role="radio"
                    aria-checked={provider === p.id}
                    className={provider === p.id ? 'chip on' : 'chip'}
                    onClick={() => pickProvider(p.id)}
                  >
                    {p.name}
                  </button>
                ))}
              </div>
              {chosen && <p className="muted small">{chosen.note}</p>}

              <label className="llm-field">
                모델
                <select value={model} onChange={(e) => setModel(e.target.value)}>
                  {chosen?.models.map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                </select>
              </label>

              {chosen?.needs_key && (
                <label className="llm-field">
                  API 키
                  <input
                    type="password"
                    autoComplete="off"
                    value={apiKey}
                    placeholder={chosen.has_key ? '이미 있음(바꾸려면 새 키 입력)' : '여기에 붙여넣기'}
                    onChange={(e) => setApiKey(e.target.value)}
                  />
                  <span className="muted small">
                    키는 로그에 남기지 않습니다.{' '}
                    {chosen.key_url && (
                      <a href={chosen.key_url} target="_blank" rel="noreferrer">
                        키 발급 받기
                      </a>
                    )}
                  </span>
                </label>
              )}
              {chosen?.needs_key && (
                <label className="llm-check">
                  <input type="checkbox" checked={save} onChange={(e) => setSave(e.target.checked)} /> 암호화해
                  저장(서버를 다시 켜도 유지)
                </label>
              )}

              {error && (
                <p className="banner bad" role="alert">
                  {error}
                </p>
              )}
              <div className="llm-row">
                <button className="primary" disabled={busy || !model} onClick={apply}>
                  {busy ? '확인 중…' : '적용'}
                </button>
                <button onClick={() => setOpen(false)}>닫기</button>
                <button
                  className="reset"
                  disabled={busy}
                  onClick={reset}
                  title="화면에서 입력한 키를 지우고 처음 상태로"
                >
                  초기화
                </button>
              </div>
            </>
          )}
        </div>
      )}
    </div>
  )
}
