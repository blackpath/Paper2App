from typing import Optional

from fastapi import APIRouter, Depends, Query
from sqlalchemy import select
from sqlalchemy.orm import Session

import config
from database import get_db
from models import Business, Customer
from schemas import AppError
from services.balance_service import get_customer_balance_paise
from services.qr_service import generate_upi_qr
from services.reminder_service import build_whatsapp_reminder

router = APIRouter(prefix="/customers", tags=["actions"])


@router.get("/{customer_id}/upi-qr")
def get_customer_upi_qr(
    customer_id: int,
    amount_paise: Optional[int] = Query(default=None),
    db: Session = Depends(get_db),
):
    """Generate a convenience UPI QR code for a customer's outstanding balance."""
    customer = db.execute(
        select(Customer).where(Customer.id == customer_id, Customer.business_id == 1)
    ).scalar_one_or_none()
    if customer is None:
        raise AppError(
            status_code=404,
            code="CUSTOMER_NOT_FOUND",
            message=f"Customer {customer_id} not found.",
        )

    outstanding_paise = get_customer_balance_paise(db, customer.id)
    target_paise = outstanding_paise if amount_paise is None else amount_paise

    if target_paise <= 0:
        raise AppError(
            status_code=422,
            code="VALIDATION_ERROR",
            message="Amount must be greater than 0 paise to generate a UPI QR.",
        )

    if target_paise > outstanding_paise:
        raise AppError(
            status_code=422,
            code="PAYMENT_EXCEEDS_BALANCE",
            message=(
                f"Requested QR amount ({target_paise} paise) exceeds "
                f"outstanding balance ({outstanding_paise} paise)."
            ),
        )

    business = db.get(Business, 1)
    shop_name = (
        business.name.strip()
        if business and business.name and business.name.strip()
        else config.SHOP_NAME
    )
    upi_id = (
        business.upi_id.strip()
        if business and business.upi_id and business.upi_id.strip()
        else config.SHOP_UPI_ID
    ) or ""

    return generate_upi_qr(
        target_paise,
        upi_id=upi_id,
        shop_name=shop_name,
        note=f"Khata payment - {customer.name}",
    )


@router.get("/{customer_id}/whatsapp-reminder")
def get_customer_whatsapp_reminder(
    customer_id: int,
    db: Session = Depends(get_db),
):
    """Build a click-to-chat WhatsApp reminder link for a customer with dues."""
    customer = db.execute(
        select(Customer).where(Customer.id == customer_id, Customer.business_id == 1)
    ).scalar_one_or_none()
    if customer is None:
        raise AppError(
            status_code=404,
            code="CUSTOMER_NOT_FOUND",
            message=f"Customer {customer_id} not found.",
        )

    outstanding_paise = get_customer_balance_paise(db, customer.id)
    if outstanding_paise <= 0:
        raise AppError(
            status_code=422,
            code="VALIDATION_ERROR",
            message="Customer has no outstanding balance for a reminder.",
        )

    business = db.get(Business, 1)
    shop_name = (
        business.name.strip()
        if business and business.name and business.name.strip()
        else config.SHOP_NAME
    )
    upi_id = (
        business.upi_id.strip()
        if business and business.upi_id and business.upi_id.strip()
        else config.SHOP_UPI_ID
    )

    return build_whatsapp_reminder(
        phone=customer.phone,
        customer_name=customer.name,
        shop_name=shop_name,
        amount_paise=outstanding_paise,
        upi_id=upi_id,
    )
