import hmac
from contextlib import asynccontextmanager
from datetime import datetime, timezone

from fastapi import Depends, FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from sqlalchemy import text
from sqlalchemy.orm import Session

import config
from config import ALLOWED_ORIGINS, SHOP_NAME, SHOP_UPI_ID
from database import SessionLocal, get_db, init_db
from models import Business
from routes import actions, customers, dashboard, documents, exports, payments, settings, transactions
from schemas import AppError, error_response


def _seed_default_business() -> None:
    """Idempotently seed business id=1 from SHOP_NAME and SHOP_UPI_ID."""
    db = SessionLocal()
    try:
        existing = db.get(Business, 1)
        if existing is None:
            business = Business(
                id=1,
                name=SHOP_NAME,
                upi_id=SHOP_UPI_ID or None,
                created_at=datetime.now(timezone.utc).isoformat(),
            )
            db.add(business)
            db.commit()
    finally:
        db.close()


@asynccontextmanager
async def lifespan(_app: FastAPI):
    """Initialize database tables and seed default business on startup."""
    init_db()
    _seed_default_business()
    yield


app = FastAPI(title="Paper2App API", lifespan=lifespan)

@app.middleware("http")
async def access_code_gate(request: Request, call_next):
    """Optional shared-secret gate for /api/* routes (except /api/health and OPTIONS)."""
    expected = config.APP_ACCESS_CODE
    path = request.url.path
    if (
        expected
        and request.method != "OPTIONS"
        and path.startswith("/api")
        and path != "/api/health"
    ):
        provided = request.headers.get("X-Access-Code", "")
        if not hmac.compare_digest(provided, expected):
            return error_response(
                status_code=401,
                code="ACCESS_CODE_REQUIRED",
                message="Valid X-Access-Code header is required.",
            )
    return await call_next(request)


app.add_middleware(
    CORSMiddleware,
    allow_origins=ALLOWED_ORIGINS,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.exception_handler(AppError)
def app_error_handler(_request: Request, exc: AppError):
    """Serialize AppError using the standard API error shape."""
    return error_response(
        status_code=exc.status_code,
        code=exc.code,
        message=exc.message,
        headers=exc.headers,
    )


@app.exception_handler(RequestValidationError)
def validation_error_handler(_request: Request, exc: RequestValidationError):
    """Serialize Pydantic request validation errors using the standard API error shape."""
    return error_response(
        status_code=422,
        code="VALIDATION_ERROR",
        message=str(exc.errors()),
    )


app.include_router(documents.router, prefix="/api")
app.include_router(customers.router, prefix="/api")
app.include_router(payments.router, prefix="/api")
app.include_router(actions.router, prefix="/api")
app.include_router(transactions.router, prefix="/api")
app.include_router(settings.router, prefix="/api")
app.include_router(exports.router, prefix="/api")
app.include_router(dashboard.router, prefix="/api")


@app.get("/api/health")
def health_check(db: Session = Depends(get_db)):
    """Check server and SQLite database connectivity."""
    try:
        db.execute(text("SELECT 1"))
        return {"status": "ok", "database": "connected"}
    except Exception:
        return JSONResponse(
            status_code=503,
            content={
                "error": {
                    "code": "DATABASE_UNAVAILABLE",
                    "message": "Database connectivity check failed.",
                }
            },
        )
