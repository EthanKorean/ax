import { useEffect, useState } from 'react'
import type { EvalStatus, Health } from './types'

export interface LiveStatus {
  health: Health
  eval: EvalStatus
}

/**
 * 서버가 웹소켓(/ws/status)으로 1초마다 밀어 주는 상태(현재 모델, 평가 진행률).
 * 연결이 끊기면 connected 가 false 가 되어 화면이 서버가 꺼진 것을 바로 알 수 있다(핑 역할).
 * 끊기면 2초 뒤에 다시 연결을 시도한다.
 */
export function useServerStatus() {
  const [live, setLive] = useState<LiveStatus | null>(null)
  const [connected, setConnected] = useState(false)

  useEffect(() => {
    let alive = true
    let ws: WebSocket | null = null
    let timer: number | undefined

    const open = () => {
      const proto = window.location.protocol === 'https:' ? 'wss' : 'ws'
      ws = new WebSocket(`${proto}://${window.location.host}/ws/status`)
      ws.onopen = () => {
        if (alive) setConnected(true)
      }
      ws.onmessage = (e) => {
        try {
          if (alive) setLive(JSON.parse(e.data) as LiveStatus)
        } catch {
          /* 형식이 틀린 메시지는 무시한다 */
        }
      }
      ws.onclose = () => {
        if (!alive) return
        setConnected(false)
        timer = window.setTimeout(open, 2000)
      }
    }
    open()

    return () => {
      alive = false
      window.clearTimeout(timer)
      ws?.close()
    }
  }, [])

  return { live, connected }
}
