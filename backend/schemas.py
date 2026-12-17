from typing import Any, Literal, Optional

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


class ConfirmItemInput(BaseModel):
    """Item payload submitted when confirming an extracted row."""

    description: Optional[str] = None
    amount_text: Optional[str] = None
    amount_paise: Optional[int] = None


class ConfirmRowAction(BaseModel):
    """Per-row decision submitted to POST /api/documents/{id}/confirm."""

    extracted_transaction_id: int
    action: Literal["approve", "reject"]
    edited_customer_name: Optional[str] = None
    edited_date: Optional[str] = None
    edited_written_total_paise: Optional[int] = None
    edited_written_total_text: Optional[str] = None
    edited_items: Optional[list[ConfirmItemInput]] = None
    customer_id: Optional[int] = None
    create_customer: bool = False
    customer_phone: Optional[str] = None
    opening_balance_paise: int = Field(default=0, ge=0)
    acknowledged_warnings: list[str] = Field(default_factory=list)
    audit_note: Optional[str] = None


class VerifyRowInput(BaseModel):
    """Per-row edited state submitted to stateless POST /api/documents/{id}/verify."""

    extracted_transaction_id: int
    action: Literal["approve", "reject"] = "approve"
    edited_customer_name: Optional[str] = None
    edited_date: Optional[str] = None
    edited_written_total_paise: Optional[int] = None
    edited_written_total_text: Optional[str] = None
    edited_items: Optional[list[ConfirmItemInput]] = None
    customer_id: Optional[int] = None


class VerifyDocumentRequest(BaseModel):
    """Request body for stateless POST /api/documents/{id}/verify."""

    rows: list[VerifyRowInput] = Field(default_factory=list)


class ConfirmDocumentRequest(BaseModel):
    """Request body for POST /api/documents/{id}/confirm."""

    rows: list[ConfirmRowAction] = Field(min_length=1)


class CreatePaymentRequest(BaseModel):
    """Request body for POST /api/payments."""

    customer_id: int
    amount_paise: int = Field(gt=0)
    payment_method: Literal["cash", "upi", "other"]
    paid_at: Optional[str] = None
    note: Optional[str] = None


class CustomerSummary(BaseModel):
    """Customer account summary with computed outstanding balance."""

    id: int
    business_id: int
    name: str
    normalized_name: str
    phone: Optional[str] = None
    opening_balance_paise: int
    outstanding_balance_paise: int
    notes: Optional[str] = None
    created_at: str


class ConfirmedTransactionOut(BaseModel):
    """Confirmed transaction ledger record."""

    id: int
    extracted_transaction_id: Optional[int] = None
    document_id: int
    customer_id: int
    transaction_date: str
    items: list[dict[str, Any]]
    written_total_paise: Optional[int] = None
    confirmed_total_paise: int
    audit_note: str
    was_edited: bool
    status: str
    void_reason: Optional[str] = None
    voided_at: Optional[str] = None
    corrects_transaction_id: Optional[int] = None
    created_at: str


class PaymentOut(BaseModel):
    """Payment record."""

    id: int
    business_id: int
    customer_id: int
    amount_paise: int
    payment_date: str
    payment_method: str
    note: Optional[str] = None
    status: str
    void_reason: Optional[str] = None
    voided_at: Optional[str] = None
    corrects_payment_id: Optional[int] = None
    created_at: str


class CustomerDetail(CustomerSummary):
    """Customer detail including transactions and payments ordered newest first."""

    confirmed_transactions: list[ConfirmedTransactionOut]
    payments: list[PaymentOut]


class CreateCustomerRequest(BaseModel):
    """Request body for POST /api/customers."""

    name: str = Field(min_length=1)
    phone: Optional[str] = None
    opening_balance_paise: int = Field(default=0, ge=0)
    notes: Optional[str] = None


class UpdateCustomerRequest(BaseModel):
    """Request body for PATCH /api/customers/{customer_id}."""

    name: Optional[str] = None
    phone: Optional[str] = None
    opening_balance_paise: Optional[int] = Field(default=None, ge=0)
    notes: Optional[str] = None


class EditTransactionItemInput(BaseModel):
    """Item input for editing an active confirmed transaction."""

    description: Optional[str] = None
    amount_paise: Optional[int] = None
    amount_text: Optional[str] = None


class EditTransactionRequest(BaseModel):
    """Request body for PUT /api/transactions/{transaction_id}."""

    items: list[EditTransactionItemInput] = Field(min_length=1)
    transaction_date: str
    audit_note: Optional[str] = None
    reason: str = Field(min_length=3)


class VoidRequest(BaseModel):
    """Request body for voiding a confirmed transaction or payment."""

    reason: str = Field(min_length=3)


class EditPaymentRequest(BaseModel):
    """Request body for PUT /api/payments/{payment_id}."""

    amount_paise: int = Field(gt=0)
    payment_method: Literal["cash", "upi", "other"]
    payment_date: Optional[str] = None
    paid_at: Optional[str] = None
    note: Optional[str] = None
    reason: str = Field(min_length=3)


class SettingsOut(BaseModel):
    """Shop settings response."""

    shop_name: str
    upi_id: Optional[str] = None


class UpdateSettingsRequest(BaseModel):
    """Request body for PUT /api/settings."""

    shop_name: str = Field(min_length=1)
    upi_id: Optional[str] = None
