import re
from typing import Any
from urllib.parse import quote

from schemas import AppError
from services.qr_service import format_paise_for_upi

_INDIAN_MOBILE_RE = re.compile(r"^[6-9]\d{9}$")


def validate_indian_phone(raw_phone: str | None) -> str:
    """Validate and normalize an Indian mobile number to 10 digits (starting with 6-9)."""
    if not raw_phone or not isinstance(raw_phone, str):
        raise AppError(
            status_code=422,
            code="INVALID_PHONE",
            message="Customer phone number is missing.",
        )

    cleaned = re.sub(r"[\s-]+", "", raw_phone.strip())
    if cleaned.startswith("+"):
        cleaned = cleaned[1:]
    if cleaned.startswith("91") and len(cleaned) > 10:
        cleaned = cleaned[2:]
    elif cleaned.startswith("0") and len(cleaned) > 10:
        cleaned = cleaned[1:]

    if not _INDIAN_MOBILE_RE.match(cleaned):
        raise AppError(
            status_code=422,
            code="INVALID_PHONE",
            message="Phone number must be a valid 10-digit Indian mobile number starting with 6-9.",
        )

    return cleaned


def build_whatsapp_reminder(
    *,
    phone: str | None,
    customer_name: str,
    shop_name: str,
    amount_paise: int,
    upi_id: str | None = None,
) -> dict[str, Any]:
    """Build a click-to-chat WhatsApp reminder URL and message text."""
    if amount_paise <= 0:
        raise AppError(
            status_code=422,
            code="VALIDATION_ERROR",
            message="Reminder amount must be greater than 0 paise.",
        )

    digits = validate_indian_phone(phone)
    amount_str = format_paise_for_upi(amount_paise)

    message = (
        f"Hello {customer_name}, this is a gentle reminder from {shop_name} "
        f"that your pending khata balance is ₹{amount_str}."
    )
    if upi_id and "@" in upi_id.strip():
        message += f" You may pay via UPI ID: {upi_id.strip()}."
    message += " Thank you!"

    whatsapp_url = f"https://wa.me/91{digits}?text={quote(message, safe='')}"

    return {
        "whatsapp_url": whatsapp_url,
        "message": message,
        "phone": digits,
        "amount_paise": amount_paise,
    }
