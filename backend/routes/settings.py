import re

from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

import config
from database import get_db
from models import Business
from schemas import AppError, SettingsOut, UpdateSettingsRequest

router = APIRouter(prefix="/settings", tags=["settings"])

_UPI_ID_RE = re.compile(r"^[^\s@]+@[^\s@]+$")


@router.get("", response_model=SettingsOut)
def get_settings(db: Session = Depends(get_db)):
    """Return shop name and UPI ID from businesses id=1, falling back to env defaults."""
    business = db.get(Business, 1)
    shop_name = (
        business.name.strip()
        if business and business.name and business.name.strip()
        else config.SHOP_NAME
    )
    upi_id = (
        business.upi_id.strip()
        if business and business.upi_id and business.upi_id.strip()
        else (config.SHOP_UPI_ID or None)
    )
    return SettingsOut(shop_name=shop_name, upi_id=upi_id)


@router.put("", response_model=SettingsOut)
def update_settings(
    payload: UpdateSettingsRequest,
    db: Session = Depends(get_db),
):
    """Update shop name (1-60 chars) and UPI ID (name@handle) on businesses id=1."""
    clean_name = payload.shop_name.strip()
    if not clean_name or len(clean_name) > 60:
        raise AppError(
            status_code=422,
            code="VALIDATION_ERROR",
            message="Shop name must be between 1 and 60 characters.",
        )

    clean_upi: str | None = None
    if payload.upi_id is not None and payload.upi_id.strip():
        candidate = payload.upi_id.strip()
        if not _UPI_ID_RE.match(candidate):
            raise AppError(
                status_code=422,
                code="VALIDATION_ERROR",
                message="UPI ID must be in name@handle format with no spaces (e.g., name@okaxis).",
            )
        clean_upi = candidate

    business = db.get(Business, 1)
    if business is None:
        raise AppError(
            status_code=404,
            code="BUSINESS_NOT_FOUND",
            message="Default business record not found.",
        )

    business.name = clean_name
    business.upi_id = clean_upi
    db.commit()
    db.refresh(business)
    return SettingsOut(shop_name=business.name, upi_id=business.upi_id)
