from functools import lru_cache
from typing import List

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    app_name: str = "Smart Face Recognition Attendance System API"
    app_version: str = "1.0.0"
    environment: str = "development"

    supabase_url: str = ""
    supabase_anon_key: str = ""
    supabase_service_role_key: str = ""

    embedding_encryption_key: str = ""
    cors_origins: str = "http://localhost:5173,http://127.0.0.1:5173"

    # Synthetic email domain used when teachers/students sign in using Login ID
    auth_synthetic_email_domain: str = "school.local"

    # Face recognition settings
    face_model_name: str = "opencv-sface-fallback"
    face_recognition_threshold_high: float = 0.68
    face_recognition_threshold_low: float = 0.50
    face_min_blur_score: float = 45.0
    face_min_brightness: float = 45.0
    face_max_brightness: float = 220.0
    face_storage_bucket: str = "student-photos"
    models_dir: str = "models"

    @property
    def cors_origin_list(self) -> List[str]:
        return [o.strip() for o in self.cors_origins.split(",") if o.strip()]

    @property
    def supabase_configured(self) -> bool:
        return bool(self.supabase_url and self.supabase_service_role_key and self.supabase_anon_key)


@lru_cache()
def get_settings() -> Settings:
    return Settings()
