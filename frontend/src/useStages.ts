import { useEffect, useState } from 'react'
import { api } from './api'
import type { StageInfo } from './types'

/** 단계 이름·설명은 /api/stages 에서만 받는다. */
let cached: Promise<StageInfo[]> | null = null

export function useStages(): StageInfo[] {
  const [stages, setStages] = useState<StageInfo[]>([])
  useEffect(() => {
    cached ??= api<StageInfo[]>('/api/stages').catch((e) => {
      cached = null // 실패는 캐시 안 함
      throw e
    })
    cached.then(setStages).catch(() => setStages([]))
  }, [])
  return stages
}
