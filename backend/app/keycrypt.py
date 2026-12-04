"""화면에서 보내는 API 키의 전송 구간 암호화(RSA-OAEP, SHA-256).

화면이 공개키로 암호화해 보내고 서버만 개인키로 푼다. 개인키는 메모리에만 있고 서버를 다시 켜면 새로 만든다.
HTTP 에서 엿보기를 막는 용도다. 중간에서 화면이나 공개키를 바꿔치기하는 공격은 HTTPS 라야 막는다.
"""

import base64
from threading import Lock

from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import padding, rsa

KEY_BITS = 3072  # OAEP-SHA256 으로 318바이트까지: 허용하는 가장 긴 API 키(256자)가 들어간다


class KeyCrypt:
    def __init__(self):
        self._key = None
        self._lock = Lock()

    def _private(self):
        with self._lock:
            if self._key is None:  # 처음 필요할 때 한 번 만든다
                self._key = rsa.generate_private_key(public_exponent=65537, key_size=KEY_BITS)
            return self._key

    def public_pem(self) -> str:
        return (
            self._private()
            .public_key()
            .public_bytes(serialization.Encoding.PEM, serialization.PublicFormat.SubjectPublicKeyInfo)
            .decode("ascii")
        )

    def decrypt(self, encoded: str) -> str | None:
        """base64 암호문 → 평문. 풀 수 없으면 None(이유는 구분하지 않는다)."""
        try:
            raw = base64.b64decode(encoded, validate=True)
            oaep = padding.OAEP(mgf=padding.MGF1(hashes.SHA256()), algorithm=hashes.SHA256(), label=None)
            return self._private().decrypt(raw, oaep).decode("utf-8")
        except ValueError:  # base64·복호화·UTF-8 오류 모두 ValueError 계열
            return None
