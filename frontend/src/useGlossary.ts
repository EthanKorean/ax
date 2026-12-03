import { api } from './api'
import { cachedResource } from './cachedResource'
import type { GlossaryTerm } from './types'

/** 용어 사전(서버의 lessons/glossary.json). 없어도 레슨은 읽힌다. */
export const useGlossary = cachedResource<GlossaryTerm[]>(() => api<GlossaryTerm[]>('/api/glossary'), [])
