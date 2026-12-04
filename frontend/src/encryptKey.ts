import forge from 'node-forge'
import { api } from './api'

const MAX_BYTES = 318 // RSA-3072, OAEP-SHA256

/**
 * API 키를 서버 공개키(RSA-OAEP, SHA-256)로 암호화해 base64 로 돌려준다.
 * 브라우저 내장 crypto.subtle 은 localhost 가 아닌 HTTP 주소(서버를 IP·프록시로 열어 접속하는 경우)에서는 쓸 수 없어 node-forge 를 쓴다.
 */
export async function encryptApiKey(plain: string): Promise<string> {
  const bytes = forge.util.encodeUtf8(plain)
  // RSA 로 담을 수 있는 길이를 넘으면 라이브러리의 영문 오류 대신 서버와 같은 안내를 보인다
  if (bytes.length > MAX_BYTES) throw new Error('API 키 형식이 올바르지 않습니다(공백 없는 영문·숫자·기호 8~256자).')
  // 서버를 다시 켜면 키 쌍이 바뀌므로 보낼 때마다 새로 받는다
  const { public_key } = await api<{ public_key: string }>('/api/llm/public-key')
  const key = forge.pki.publicKeyFromPem(public_key)
  const cipher = key.encrypt(bytes, 'RSA-OAEP', {
    md: forge.md.sha256.create(),
    mgf1: { md: forge.md.sha256.create() },
  })
  return forge.util.encode64(cipher)
}
