import json
from datetime import datetime, timezone

from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from database import get_db
from models import ConfirmedTransaction, Payment
from schemas import (
    AppError,
    ConfirmedTransactionOut,
    EditPaymentRequest,
    EditTransactionRequest,
    PaymentOut,
    VoidRequest,
)
from services.balance_service import get_customer_balance_paise
from services.verification_service import parse_amount_to_paise, parse_date

router = APIRouter(tags=["transactions"])


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def _validate_reason(raw_reason: str) -> str:
    reason = raw_reason.strip()
    if len(reason) < 3:
        raise AppError(
            status_code=422,
            code="VALIDATION_ERROR",
            message="Reason must be at least 3 characters.",
        )
    return reason


def _serialize_tx(tx: ConfirmedTransaction) -> ConfirmedTransactionOut:
    return ConfirmedTransactionOut(
        id=tx.id,
        extracted_transaction_id=tx.extracted_transaction_id,
        document_id=tx.document_id,
        customer_id=tx.customer_id,
        transaction_date=tx.transaction_date,
        items=json.loads(tx.items_json),
        written_total_paise=tx.written_total_paise,
        confirmed_total_paise=tx.confirmed_total_paise,
        audit_note=tx.audit_note,
        was_edited=bool(tx.was_edited),
        status=tx.status,
        void_reason=tx.void_reason,
        voided_at=tx.voided_at,
        corrects_transaction_id=tx.corrects_transaction_id,
        created_at=tx.created_at,
    )


def _serialize_payment(p: Payment) -> PaymentOut:
    return PaymentOut(
        id=p.id,
        business_id=p.business_id,
        customer_id=p.customer_id,
        amount_paise=p.amount_paise,
        payment_date=p.payment_date,
        payment_method=p.payment_method,
        note=p.note,
        status=p.status,
        void_reason=p.void_reason,
        voided_at=p.voided_at,
        corrects_payment_id=p.corrects_payment_id,
        created_at=p.created_at,
    )


@router.put("/transactions/{transaction_id}")
def edit_transaction(
    transaction_id: int,
    payload: EditTransactionRequest,
    db: Session = Depends(get_db),
):
    """Void-and-replace an active confirmed transaction inside one DB transaction."""
    old_tx = db.get(ConfirmedTransaction, transaction_id)
    if old_tx is None:
        raise AppError(
            status_code=404,
            code="TRANSACTION_NOT_FOUND",
            message=f"Transaction {transaction_id} not found.",
        )
    if old_tx.status != "active":
        raise AppError(
            status_code=409,
            code="ALREADY_VOIDED",
            message="Only active transactions can be edited.",
        )

    reason = _validate_reason(payload.reason)

    parsed_date = parse_date(payload.transaction_date)
    if parsed_date is None:
        raise AppError(
            status_code=422,
            code="VALIDATION_ERROR",
            message="Invalid or future transaction date.",
        )

    normalized_items: list[dict] = []
    for item in payload.items:
        paise = (
            item.amount_paise
            if item.amount_paise is not None
            else parse_amount_to_paise(item.amount_text)
        )
        if not isinstance(paise, int) or isinstance(paise, bool) or paise <= 0:
            raise AppError(
                status_code=422,
                code="VALIDATION_ERROR",
                message="All transaction items must have valid positive integer paise amounts.",
            )
        normalized_items.append(
            {
                "description": item.description.strip() if item.description else None,
                "amount_paise": paise,
            }
        )

    confirmed_total_paise = sum(i["amount_paise"] for i in normalized_items)
    if confirmed_total_paise <= 0:
        raise AppError(
            status_code=422,
            code="VALIDATION_ERROR",
            message="Transaction total must be greater than 0 paise.",
        )

    now_iso = _now_iso()
    try:
        old_tx.status = "voided"
        old_tx.void_reason = reason
        old_tx.voided_at = now_iso

        audit_parts = [
            f"replaces_tx={old_tx.id}",
            f"reason={reason}",
            f"confirmed_total_paise={confirmed_total_paise}",
        ]
        if payload.audit_note and payload.audit_note.strip():
            audit_parts.append(payload.audit_note.strip())

        new_tx = ConfirmedTransaction(
            extracted_transaction_id=None,
            document_id=old_tx.document_id,
            customer_id=old_tx.customer_id,
            transaction_date=parsed_date,
            items_json=json.dumps(normalized_items),
            written_total_paise=old_tx.written_total_paise,
            confirmed_total_paise=confirmed_total_paise,
            audit_note="; ".join(audit_parts),
            was_edited=1,
            status="active",
            corrects_transaction_id=old_tx.id,
            created_at=now_iso,
        )
        db.add(new_tx)
        db.commit()
        db.refresh(new_tx)
    except Exception:
        db.rollback()
        raise

    return {
        "transaction": _serialize_tx(new_tx),
        "outstanding_balance_paise": get_customer_balance_paise(db, old_tx.customer_id),
    }


@router.post("/transactions/{transaction_id}/void")
def void_transaction(
    transaction_id: int,
    payload: VoidRequest,
    db: Session = Depends(get_db),
):
    """Void an active confirmed transaction with a mandatory reason."""
    tx = db.get(ConfirmedTransaction, transaction_id)
    if tx is None:
        raise AppError(
            status_code=404,
            code="TRANSACTION_NOT_FOUND",
            message=f"Transaction {transaction_id} not found.",
        )
    if tx.status != "active":
        raise AppError(
            status_code=409,
            code="ALREADY_VOIDED",
            message="Transaction is already voided.",
        )

    reason = _validate_reason(payload.reason)

    tx.status = "voided"
    tx.void_reason = reason
    tx.voided_at = _now_iso()
    tx.audit_note = f"{tx.audit_note}; voided: {reason}" if tx.audit_note else f"voided: {reason}"
    db.commit()
    db.refresh(tx)

    return {
        "transaction": _serialize_tx(tx),
        "outstanding_balance_paise": get_customer_balance_paise(db, tx.customer_id),
    }


@router.put("/payments/{payment_id}")
def edit_payment(
    payment_id: int,
    payload: EditPaymentRequest,
    db: Session = Depends(get_db),
):
    """Void-and-replace an active payment inside one DB transaction."""
    old_payment = db.get(Payment, payment_id)
    if old_payment is None:
        raise AppError(
            status_code=404,
            code="PAYMENT_NOT_FOUND",
            message=f"Payment {payment_id} not found.",
        )
    if old_payment.status != "active":
        raise AppError(
            status_code=409,
            code="ALREADY_VOIDED",
            message="Only active payments can be edited.",
        )

    reason = _validate_reason(payload.reason)

    date_input = payload.payment_date or payload.paid_at
    if date_input:
        raw_date = date_input.strip()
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
        payment_date = old_payment.payment_date

    balance_without_old = (
        get_customer_balance_paise(db, old_payment.customer_id)
        + old_payment.amount_paise
    )
    if payload.amount_paise > balance_without_old:
        raise AppError(
            status_code=422,
            code="PAYMENT_EXCEEDS_BALANCE",
            message=(
                f"Edited payment ({payload.amount_paise} paise) exceeds "
                f"outstanding balance without old payment ({balance_without_old} paise)."
            ),
        )

    now_iso = _now_iso()
    try:
        old_payment.status = "voided"
        old_payment.void_reason = reason
        old_payment.voided_at = now_iso

        new_note = payload.note.strip() if payload.note and payload.note.strip() else None
        new_payment = Payment(
            business_id=old_payment.business_id,
            customer_id=old_payment.customer_id,
            amount_paise=payload.amount_paise,
            payment_date=payment_date,
            payment_method=payload.payment_method,
            note=new_note,
            status="active",
            corrects_payment_id=old_payment.id,
            created_at=now_iso,
        )
        db.add(new_payment)
        db.commit()
        db.refresh(new_payment)
    except Exception:
        db.rollback()
        raise

    return {
        "payment": _serialize_payment(new_payment),
        "outstanding_balance_paise": get_customer_balance_paise(db, old_payment.customer_id),
    }


@router.post("/payments/{payment_id}/void")
def void_payment(
    payment_id: int,
    payload: VoidRequest,
    db: Session = Depends(get_db),
):
    """Void an active payment with a mandatory reason."""
    payment = db.get(Payment, payment_id)
    if payment is None:
        raise AppError(
            status_code=404,
            code="PAYMENT_NOT_FOUND",
            message=f"Payment {payment_id} not found.",
        )
    if payment.status != "active":
        raise AppError(
            status_code=409,
            code="ALREADY_VOIDED",
            message="Payment is already voided.",
        )

    reason = _validate_reason(payload.reason)

    payment.status = "voided"
    payment.void_reason = reason
    payment.voided_at = _now_iso()
    db.commit()
    db.refresh(payment)

    return {
        "payment": _serialize_payment(payment),
        "outstanding_balance_paise": get_customer_balance_paise(db, payment.customer_id),
    }
