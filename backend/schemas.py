from typing import Any, Optional

from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field


class ExtractedItem(BaseModel):
    """Single line item transcribed from a khata entry."""

    description: Optional[str] = None
    amount_text: Optional[str] = None


class ExtractedRow(BaseModel):
    """Single customer credit entry row transcribed from a khata page."""

    customer_name_raw: Optional[str] = None
    entry_date_raw: Optional[str] = None
    items: list[ExtractedItem] = Field(default_factory=list)
    written_total_text: Optional[str] = None
    uncertain_fields: list[str] = Field(default_factory=list)
    is_repayment_like: bool = False


class ExtractedDocument(BaseModel):
    """Top-level structured output returned by Gemini Vision or sample fallback."""

    rows: list[ExtractedRow] = Field(default_factory=list)


class AppError(Exception):
    """Application error that serializes to the standard API error shape."""

    def __init__(
        self,
        status_code: int,
        code: str,
        message: str,
        headers: Optional[dict[str, str]] = None,
    ) -> None:
        super().__init__(message)
        self.status_code = status_code
        self.code = code
        self.message = message
        self.headers = headers


def error_payload(code: str, message: str) -> dict[str, Any]:
    """Build standard error response payload."""
    return {"error": {"code": code, "message": message}}


def error_response(
    status_code: int,
    code: str,
    message: str,
    headers: Optional[dict[str, str]] = None,
) -> JSONResponse:
    """Return a JSONResponse with the standard API error shape."""
    return JSONResponse(
        status_code=status_code,
        content=error_payload(code, message),
        headers=headers,
    )
