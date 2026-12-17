import shutil
from collections.abc import Generator
from datetime import datetime, timezone
from pathlib import Path

from sqlalchemy import create_engine, event, text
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


def _backup_sqlite_db() -> None:
    """Create a timestamped backup of the SQLite DB file before applying migrations."""
    if not DATABASE_URL.startswith("sqlite:///"):
        return
    db_part = DATABASE_URL[len("sqlite:///") :]
    if not db_part or db_part.startswith(":memory:"):
        return
    db_path = Path(db_part)
    if db_path.is_file():
        stamp = datetime.now(timezone.utc).strftime("%Y%m%d%H%M%S")
        backup_path = db_path.with_name(f"{db_path.name}.bak-{stamp}")
        shutil.copy2(db_path, backup_path)


def init_db() -> None:
    """Register all ORM models, create missing tables, and apply lightweight migrations."""
    import models  # noqa: F401

    Base.metadata.create_all(bind=engine)
    if not DATABASE_URL.startswith("sqlite"):
        return

    with engine.begin() as conn:
        cust_cols = {
            row[1]
            for row in conn.execute(text("PRAGMA table_info(customers)")).fetchall()
        }
        pay_cols = {
            row[1]
            for row in conn.execute(text("PRAGMA table_info(payments)")).fetchall()
        }
        tx_info = conn.execute(text("PRAGMA table_info(confirmed_transactions)")).fetchall()
        ext_col_notnull = any(row[1] == "extracted_transaction_id" and row[3] == 1 for row in tx_info)

        needs_migration = (
            "notes" not in cust_cols
            or "archived_at" not in cust_cols
            or "corrects_payment_id" not in pay_cols
            or ext_col_notnull
        )
        if not needs_migration:
            return

    _backup_sqlite_db()

    with engine.begin() as conn:
        if "notes" not in cust_cols:
            conn.execute(text("ALTER TABLE customers ADD COLUMN notes TEXT"))
        if "archived_at" not in cust_cols:
            conn.execute(text("ALTER TABLE customers ADD COLUMN archived_at TEXT"))
        if "corrects_payment_id" not in pay_cols:
            conn.execute(
                text(
                    "ALTER TABLE payments ADD COLUMN corrects_payment_id INTEGER REFERENCES payments(id) ON DELETE RESTRICT"
                )
            )
        if ext_col_notnull:
            conn.execute(text("PRAGMA foreign_keys = OFF"))
            conn.execute(
                text(
                    """
                    CREATE TABLE confirmed_transactions_new (
                        id INTEGER NOT NULL PRIMARY KEY,
                        extracted_transaction_id INTEGER UNIQUE REFERENCES extracted_transactions(id) ON DELETE RESTRICT,
                        document_id INTEGER NOT NULL REFERENCES documents(id) ON DELETE RESTRICT,
                        customer_id INTEGER NOT NULL REFERENCES customers(id) ON DELETE RESTRICT,
                        transaction_date TEXT NOT NULL,
                        items_json TEXT NOT NULL,
                        written_total_paise INTEGER,
                        confirmed_total_paise INTEGER NOT NULL,
                        audit_note TEXT NOT NULL DEFAULT '',
                        was_edited INTEGER NOT NULL DEFAULT 0,
                        status TEXT NOT NULL DEFAULT 'active',
                        void_reason TEXT,
                        voided_at TEXT,
                        corrects_transaction_id INTEGER REFERENCES confirmed_transactions(id) ON DELETE RESTRICT,
                        created_at TEXT NOT NULL,
                        CONSTRAINT ck_confirmed_transactions_total_positive CHECK (confirmed_total_paise > 0),
                        CONSTRAINT ck_confirmed_transactions_written_total CHECK (written_total_paise IS NULL OR written_total_paise >= 0),
                        CONSTRAINT ck_confirmed_transactions_was_edited CHECK (was_edited IN (0, 1)),
                        CONSTRAINT ck_confirmed_transactions_status CHECK (status IN ('active', 'voided')),
                        CONSTRAINT ck_confirmed_transactions_source_or_correction CHECK (extracted_transaction_id IS NOT NULL OR corrects_transaction_id IS NOT NULL),
                        CONSTRAINT ck_confirmed_transactions_void_fields CHECK (status != 'voided' OR (void_reason IS NOT NULL AND length(trim(void_reason)) > 0 AND voided_at IS NOT NULL))
                    )
                    """
                )
            )
            conn.execute(
                text(
                    """
                    INSERT INTO confirmed_transactions_new
                    SELECT id, extracted_transaction_id, document_id, customer_id, transaction_date,
                           items_json, written_total_paise, confirmed_total_paise, audit_note,
                           was_edited, status, void_reason, voided_at, corrects_transaction_id, created_at
                    FROM confirmed_transactions
                    """
                )
            )
            conn.execute(text("DROP TABLE confirmed_transactions"))
            conn.execute(
                text("ALTER TABLE confirmed_transactions_new RENAME TO confirmed_transactions")
            )
            conn.execute(
                text(
                    "CREATE INDEX ix_confirmed_transactions_customer_status ON confirmed_transactions (customer_id, status)"
                )
            )
            conn.execute(
                text(
                    "CREATE INDEX ix_confirmed_transactions_customer_date ON confirmed_transactions (customer_id, transaction_date)"
                )
            )
            conn.execute(
                text(
                    "CREATE INDEX ix_confirmed_transactions_document ON confirmed_transactions (document_id)"
                )
            )
            conn.execute(text("PRAGMA foreign_keys = ON"))
