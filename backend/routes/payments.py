from datetime import date, datetime, timezone

from fastapi import APIRouter, Depends
from sqlalchemy import select
from sqlalchemy.orm import Session

from database import get_db
from models import Customer, Payment
from schemas import AppError, CreatePaymentRequest, PaymentOut
from services.balance_service import get_customer_balance_paise
from services.verification_service import parse_date

router = APIRouter(prefix="/payments", tags=["payments"])


@router.post("")
def create_payment(
    payload: CreatePaymentRequest,
    db: Session = Depends(get_db),
):
    """Record a partial or full customer payment in integer paise."""
    customer = db.execute(
        select(Customer).where(
            Customer.id == payload.customer_id,
            Customer.business_id == 1,
        )
    ).scalar_one_or_none()
    if customer is None:
        raise AppError(
            status_code=404,
            code="CUSTOMER_NOT_FOUND",
            message=f"Customer {payload.customer_id} not found.",
        )

    if payload.amount_paise <= 0:
        raise AppError(
            status_code=422,
            code="VALIDATION_ERROR",
            message="Payment amount must be greater than 0 paise.",
        )

    if payload.paid_at:
        raw_date = payload.paid_at.strip()
        if len(raw_date) > 10 and "T" in raw_date:
            raw_date = raw_date[:10]
        payment_date = parse_date(raw_date)
        if payment_date is None:
            raise AppError(
                status_code=422,
                code="VALIDATION_ERROR",
                message="Invalid or future payment date.",
            )
    else:
        payment_date = date.today().isoformat()

    current_balance = get_customer_balance_paise(db, customer.id)
    if payload.amount_paise > current_balance:
        raise AppError(
            status_code=422,
            code="PAYMENT_EXCEEDS_BALANCE",
            message=(
                f"Payment amount ({payload.amount_paise} paise) exceeds "
                f"outstanding balance ({current_balance} paise)."
            ),
        )

    payment = Payment(
        business_id=1,
        customer_id=customer.id,
        amount_paise=payload.amount_paise,
        payment_date=payment_date,
        payment_method=payload.payment_method,
        note=payload.note,
        status="active",
        created_at=datetime.now(timezone.utc).isoformat(),
    )
    db.add(payment)
    db.commit()
    db.refresh(payment)

    updated_balance = get_customer_balance_paise(db, customer.id)
    return {
        "payment": PaymentOut(
            id=payment.id,
            business_id=payment.business_id,
            customer_id=payment.customer_id,
            amount_paise=payment.amount_paise,
            payment_date=payment.payment_date,
            payment_method=payment.payment_method,
            note=payment.note,
            status=payment.status,
            void_reason=payment.void_reason,
            voided_at=payment.voided_at,
            created_at=payment.created_at,
        ),
        "outstanding_balance_paise": updated_balance,
    }
