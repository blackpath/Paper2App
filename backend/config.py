import os
from pathlib import Path
from dotenv import load_dotenv

BACKEND_DIR = Path(__file__).resolve().parent
PROJECT_ROOT = BACKEND_DIR.parent

load_dotenv(BACKEND_DIR / ".env")


def _resolve_database_url(raw_url: str) -> str:
    """Resolve relative SQLite URLs against PROJECT_ROOT so database/ stays at repo root."""
    if raw_url.startswith("sqlite:///"):
        db_part = raw_url[len("sqlite:///") :]
        if db_part == ":memory:" or db_part.startswith(":memory:"):
            return raw_url
        db_path = Path(db_part)
        if not db_path.is_absolute():
            db_path = (PROJECT_ROOT / db_path).resolve()
        return f"sqlite:///{db_path.as_posix()}"
    return raw_url


def _resolve_upload_dir(raw_dir: str) -> Path:
    """Resolve UPLOAD_DIR against PROJECT_ROOT so uploads/ stays at repo root."""
    upload_path = Path(raw_dir)
    if not upload_path.is_absolute():
        upload_path = (PROJECT_ROOT / upload_path).resolve()
    return upload_path


GEMINI_API_KEY: str = os.getenv("GEMINI_API_KEY", "")
GEMINI_MODEL: str = os.getenv("GEMINI_MODEL", "gemini-3.5-flash-lite")
GEMINI_TIMEOUT_SECONDS: int = int(os.getenv("GEMINI_TIMEOUT_SECONDS", "60"))

DATABASE_URL: str = _resolve_database_url(
    os.getenv("DATABASE_URL", "sqlite:///./database/paper2app.db")
)
UPLOAD_DIR: Path = _resolve_upload_dir(os.getenv("UPLOAD_DIR", "./uploads"))
MAX_UPLOAD_SIZE_MB: int = int(os.getenv("MAX_UPLOAD_SIZE_MB", "10"))

ALLOWED_ORIGINS: list[str] = [
    origin.strip().rstrip("/")
    for origin in os.getenv("ALLOWED_ORIGINS", "http://localhost:5173").split(",")
    if origin.strip().rstrip("/")
]

SHOP_NAME: str = os.getenv("SHOP_NAME", "Your Shop Name")
SHOP_UPI_ID: str = os.getenv("SHOP_UPI_ID", "yourshop@upi")
APP_ACCESS_CODE: str = os.getenv("APP_ACCESS_CODE", "").strip()
