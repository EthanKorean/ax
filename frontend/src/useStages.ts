import { useEffect, useState } from 'react'
import { api } from './api'
import type { StageInfo } from './types'

/** 단계 이름·설명은 서버(/api/stages)가 유일한 출처다. 화면은 여기서 받아 쓰고 따로 적어 두지 않는다. */
let cached: Promise<StageInfo[]> | null = null

export function useStages(): StageInfo[] {
  const [stages, setStages] = useState<StageInfo[]>([])
  useEffect(() => {
    cached ??= api<StageInfo[]>('/api/stages').catch((e) => {
      cached = null // 실패는 저장하지 않아 다음에 다시 시도한다
      throw e
    })
    cached.then(setStages).catch(() => setStages([]))
  }, [])
  return stages
}
