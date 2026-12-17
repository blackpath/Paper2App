import base64
import io
from typing import Any
from urllib.parse import quote

import qrcode

import config
from schemas import AppError

UPI_DISCLAIMER = (
    "Convenience QR only. Confirm receipt in your UPI app before recording a payment."
)


def format_paise_for_upi(amount_paise: int) -> str:
    """Format integer paise as rupees with 2 decimal places using integer math only."""
    rupees = amount_paise // 100
    paise = amount_paise % 100
    return f"{rupees}.{paise:02d}"


def generate_upi_qr(
    amount_paise: int,
    *,
    upi_id: str | None = None,
    shop_name: str | None = None,
    note: str = "Khata balance payment",
) -> dict[str, Any]:
    """Generate a convenience UPI deep-link and Base64 PNG QR code."""
    resolved_upi = (config.SHOP_UPI_ID if upi_id is None else upi_id).strip()
    if not resolved_upi or "@" not in resolved_upi:
        raise AppError(
            status_code=422,
            code="UPI_ID_NOT_CONFIGURED",
            message="Shop UPI ID is not configured.",
        )

    if amount_paise <= 0:
        raise AppError(
            status_code=422,
            code="VALIDATION_ERROR",
            message="QR amount must be greater than 0 paise.",
        )

    resolved_shop = (config.SHOP_NAME if shop_name is None else shop_name).strip() or "Shop"
    amount_str = format_paise_for_upi(amount_paise)

    upi_link = (
        f"upi://pay?pa={resolved_upi}"
        f"&pn={quote(resolved_shop, safe='')}"
        f"&am={amount_str}"
        f"&cu=INR"
        f"&tn={quote(note, safe='')}"
    )

    qr = qrcode.QRCode(
        version=None,
        error_correction=qrcode.constants.ERROR_CORRECT_M,
        box_size=8,
        border=2,
    )
    qr.add_data(upi_link)
    qr.make(fit=True)
    img = qr.make_image(fill_color="black", back_color="white")

    buf = io.BytesIO()
    img.save(buf, format="PNG")
    encoded = base64.b64encode(buf.getvalue()).decode("ascii")

    return {
        "qr_data_url": f"data:image/png;base64,{encoded}",
        "upi_link": upi_link,
        "amount_paise": amount_paise,
        "shop_name": resolved_shop,
        "disclaimer": UPI_DISCLAIMER,
    }
