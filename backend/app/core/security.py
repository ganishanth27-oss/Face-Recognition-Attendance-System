import base64
import hashlib
import json
import logging
from typing import List

from cryptography.fernet import Fernet

from app.core.config import get_settings

logger = logging.getLogger(__name__)


def _derive_fernet_key(raw_key: str) -> bytes:
    """Return a valid 32-byte urlsafe base64 Fernet key from config."""
    if raw_key:
        try:
            Fernet(raw_key.encode("utf-8"))
            return raw_key.encode("utf-8")
        except Exception:
            digest = hashlib.sha256(raw_key.encode("utf-8")).digest()
            return base64.urlsafe_b64encode(digest)
    # In local dev only, derive a deterministic fallback from service key warning
    settings = get_settings()
    if settings.environment.lower() == "production":
        raise RuntimeError("EMBEDDING_ENCRYPTION_KEY must be set in production!")
    logger.warning(
        "EMBEDDING_ENCRYPTION_KEY not set; using derived development key. "
        "Set a dedicated Fernet key in production."
    )
    seed = settings.supabase_service_role_key or "dev-only-insecure-seed-change-me"
    return base64.urlsafe_b64encode(hashlib.sha256(seed.encode("utf-8")).digest())


def encrypt_embedding(vector: List[float]) -> str:
    """Encrypt a face embedding vector and return a hex-encoded bytea string for Postgres."""
    fernet = Fernet(_derive_fernet_key(get_settings().embedding_encryption_key))
    payload = json.dumps(vector, separators=(",", ":")).encode("utf-8")
    token = fernet.encrypt(payload)
    return "\\x" + token.hex()


def decrypt_embedding(encrypted_value: str | bytes) -> List[float]:
    """Decrypt a Fernet-encrypted embedding stored in Postgres bytea."""
    fernet = Fernet(_derive_fernet_key(get_settings().embedding_encryption_key))
    if isinstance(encrypted_value, str):
        if encrypted_value.startswith("\\x"):
            raw = bytes.fromhex(encrypted_value[2:])
        else:
            raw = encrypted_value.encode("utf-8")
    else:
        raw = encrypted_value
    payload = fernet.decrypt(raw)
    return [float(x) for x in json.loads(payload.decode("utf-8"))]
