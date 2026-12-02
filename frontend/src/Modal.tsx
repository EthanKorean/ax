import { useEffect, useRef, type ReactNode } from 'react'

/**
 * 가운데에 뜨는 팝업. 어디서든 재사용한다.
 * Esc 키나 바깥 영역 클릭, 닫기 버튼으로 닫히고, 열리면 닫기 버튼에 초점이 가고 닫히면 원래 있던 곳으로 돌아간다.
 */
export function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const closeRef = useRef<HTMLButtonElement>(null)
  // 부모가 매번 새 함수를 넘겨도(서버 상태로 1초마다 다시 그려진다) 초점을 다시 빼앗지 않도록 최신 onClose 만 ref 로 들고 있는다
  const onCloseRef = useRef(onClose)
  onCloseRef.current = onClose

  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null
    closeRef.current?.focus()
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCloseRef.current()
    }
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('keydown', onKey)
      opener?.focus()
    }
  }, [])

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" role="dialog" aria-modal="true" aria-label={title} onClick={(e) => e.stopPropagation()}>
        <header className="modal-head">
          <h3>{title}</h3>
          <button ref={closeRef} className="modal-close" onClick={onClose} aria-label="닫기">
            ✕
          </button>
        </header>
        <div className="modal-body">{children}</div>
      </div>
    </div>
  )
}
