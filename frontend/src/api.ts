export class ApiError extends Error {
  constructor(
    message: string,
    public status = 0,
  ) {
    super(message)
  }
}

/** 서버가 꺼져 있으면 프록시가 'Internal Server Error' 같은 글자를 돌려준다. 그대로 보여 주지 않고 알아볼 수 있는 말로 바꾼다. */
export async function api<T>(path: string, body?: unknown): Promise<T> {
  let res: Response
  try {
    res = await fetch(
      path,
      body === undefined
        ? undefined
        : {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(body),
          },
    )
  } catch {
    throw new ApiError('서버에 연결할 수 없습니다. 백엔드가 꺼져 있을 수 있어요(./scripts/run.sh).')
  }
  const text = await res.text()
  let data: unknown = null
  try {
    data = text ? JSON.parse(text) : null
  } catch {
    /* JSON 이 아님 */
  }
  if (!res.ok) {
    const msg = (data as { error?: string } | null)?.error
    if (msg) throw new ApiError(msg, res.status)
    if (res.status === 422) throw new ApiError('입력이 올바르지 않습니다. 질문은 1~500자로 적어 주세요.', 422)
    throw new ApiError(
      res.status >= 500
        ? '백엔드에 문제가 있거나 꺼져 있습니다. ./scripts/run.sh 로 다시 실행해 보세요.'
        : `요청이 실패했습니다(${res.status}).`,
      res.status,
    )
  }
  return data as T
}
