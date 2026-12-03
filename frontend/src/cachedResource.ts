import { useEffect, useState } from 'react'

/** 한 번만 불러와 화면들이 같이 쓰는 훅을 만든다. 실패는 캐시하지 않고, 받을 때까지 empty 인 채 3초마다 다시 시도한다. */
export function cachedResource<T>(load: () => Promise<T>, empty: T) {
  let cached: Promise<T> | null = null
  return function useResource(): T {
    const [value, setValue] = useState(empty)
    useEffect(() => {
      let alive = true
      let timer: number | undefined
      const read = () => {
        cached ??= load().catch((e) => {
          cached = null
          throw e
        })
        cached
          .then((v) => {
            if (alive) setValue(v)
          })
          .catch(() => {
            if (alive) timer = window.setTimeout(read, 3000)
          })
      }
      read()
      return () => {
        alive = false
        window.clearTimeout(timer)
      }
    }, [])
    return value
  }
}
