import httpx
from fastapi import HTTPException, status
from supabase import Client, ClientOptions, create_client

from app.core.config import get_settings


def get_supabase_admin() -> Client:
    """
    Server-side Supabase client using the service role key. NEVER expose to frontend.
    Creates a thread-safe client instance with HTTP/1.1 keepalive disabled so
    concurrent FastAPI worker threads (e.g., parallel dashboard + notifications fetches)
    never collide on a shared HTTP/2 connection pool.
    """
    settings = get_settings()
    if not settings.supabase_url or not settings.supabase_service_role_key:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Supabase backend credentials are not configured. Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in backend/.env.",
        )
    options = ClientOptions(
        postgrest_client_timeout=15,
        httpx_client=httpx.Client(http2=False, timeout=15.0),
    )
    return create_client(settings.supabase_url, settings.supabase_service_role_key, options=options)


def get_supabase_anon() -> Client:
    settings = get_settings()
    if not settings.supabase_url or not settings.supabase_anon_key:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Supabase public credentials are not configured. Set SUPABASE_URL and SUPABASE_ANON_KEY in backend/.env.",
        )
    options = ClientOptions(
        postgrest_client_timeout=15,
        httpx_client=httpx.Client(http2=False, timeout=15.0),
    )
    return create_client(settings.supabase_url, settings.supabase_anon_key, options=options)
