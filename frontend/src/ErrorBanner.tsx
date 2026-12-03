import type { ReactNode } from 'react'

/** 오류 배너. 내용이 없으면 아무것도 그리지 않는다. */
export function ErrorBanner({ children }: { children?: ReactNode }) {
  if (!children) return null
  return (
    <div className="banner bad" role="alert">
      {children}
    </div>
  )
}
