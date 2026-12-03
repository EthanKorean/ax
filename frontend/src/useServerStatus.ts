import { useEffect, useState } from 'react'
import type { EvalStatus, Health } from './types'

export interface LiveStatus {
  health: Health
  eval: EvalStatus
}

/** 웹소켓(/ws/status)으로 1초마다 받는 서버 상태. 끊기면 connected=false, 2초 뒤 재연결. */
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
