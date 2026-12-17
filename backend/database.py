from collections.abc import Generator
from pathlib import Path

from sqlalchemy import create_engine, event
from sqlalchemy.orm import DeclarativeBase, Session, sessionmaker

from config import DATABASE_URL, PROJECT_ROOT, UPLOAD_DIR


def _ensure_directories() -> None:
    """Create root database/ and uploads/ directories if they do not exist."""
    (PROJECT_ROOT / "database").mkdir(parents=True, exist_ok=True)
    UPLOAD_DIR.mkdir(parents=True, exist_ok=True)

    if DATABASE_URL.startswith("sqlite:///"):
        db_part = DATABASE_URL[len("sqlite:///") :]
        if db_part and not db_part.startswith(":memory:"):
            Path(db_part).parent.mkdir(parents=True, exist_ok=True)


_ensure_directories()

_connect_args = {"check_same_thread": False} if DATABASE_URL.startswith("sqlite") else {}
engine = create_engine(DATABASE_URL, connect_args=_connect_args)


@event.listens_for(engine, "connect")
def _set_sqlite_pragma(dbapi_connection, connection_record) -> None:
    """Enable SQLite foreign key enforcement on every connection."""
    cursor = dbapi_connection.cursor()
    cursor.execute("PRAGMA foreign_keys=ON")
    cursor.close()


SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)


class Base(DeclarativeBase):
    """SQLAlchemy 2.0 declarative base."""


def get_db() -> Generator[Session, None, None]:
    """Yield a database session and ensure it is closed after use."""
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()


def init_db() -> None:
    """Register all ORM models and create missing tables."""
    import models  # noqa: F401

    Base.metadata.create_all(bind=engine)
