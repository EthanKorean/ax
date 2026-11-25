import { useEffect, useState } from 'react'
import { api } from './api'
import type { GlossaryTerm } from './types'

let cached: Promise<GlossaryTerm[]> | null = null

/** 용어 사전은 서버(lessons/glossary.json) 한 곳에서 받아 온다. */
export function useGlossary(): GlossaryTerm[] {
  const [terms, setTerms] = useState<GlossaryTerm[]>([])
  useEffect(() => {
    cached ??= api<GlossaryTerm[]>('/api/glossary').catch((e) => {
      cached = null
      throw e
    })
    cached.then(setTerms).catch(() => setTerms([])) // 사전이 없어도 레슨은 그대로 읽힌다
  }, [])
  return terms
}
