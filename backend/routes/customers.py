import json
from datetime import datetime, timezone
from typing import Optional

from fastapi import APIRouter, Depends, Query
from sqlalchemy import delete, func, select, text
from sqlalchemy.orm import Session

from database import get_db
from models import ConfirmedTransaction, Customer, Payment
from schemas import (
    AppError,
    ConfirmedTransactionOut,
    CreateCustomerRequest,
    CustomerDetail,
    CustomerSummary,
    PaymentOut,
    UpdateCustomerRequest,
)
from services.balance_service import get_customer_balance_paise
from services.matching_service import normalize_name
from services.reminder_service import validate_indian_phone

router = APIRouter(prefix="/customers", tags=["customers"])


def _build_customer_detail(db: Session, customer: Customer) -> CustomerDetail:
    txs = db.execute(
        select(ConfirmedTransaction)
        .where(ConfirmedTransaction.customer_id == customer.id)
        .order_by(
            ConfirmedTransaction.transaction_date.desc(),
            ConfirmedTransaction.id.desc(),
        )
    ).scalars().all()

    payments = db.execute(
        select(Payment)
        .where(Payment.customer_id == customer.id)
        .order_by(Payment.payment_date.desc(), Payment.id.desc())
    ).scalars().all()

    return CustomerDetail(
        id=customer.id,
        business_id=customer.business_id,
        name=customer.name,
        normalized_name=customer.normalized_name,
        phone=customer.phone,
        opening_balance_paise=customer.opening_balance_paise,
        outstanding_balance_paise=get_customer_balance_paise(db, customer.id),
        notes=customer.notes,
        created_at=customer.created_at,
        confirmed_transactions=[
            ConfirmedTransactionOut(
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
            for tx in txs
        ],
        payments=[
            PaymentOut(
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
            for p in payments
        ],
    )


@router.get("", response_model=list[CustomerSummary])
def list_customers(
    search: Optional[str] = Query(default=None),
    q: Optional[str] = Query(default=None),
    db: Session = Depends(get_db),
):
    """List non-archived customers for business_id=1 with computed outstanding balances."""
    query_term = search if search is not None else q
    stmt = (
        select(Customer)
        .where(Customer.business_id == 1, Customer.archived_at.is_(None))
        .order_by(Customer.name.asc())
    )
    customers = db.execute(stmt).scalars().all()

    if query_term and query_term.strip():
        raw_lower = query_term.strip().casefold()
        norm_query = normalize_name(query_term)
        customers = [
            c
            for c in customers
            if raw_lower in c.name.casefold()
            or (norm_query and norm_query in c.normalized_name)
        ]

    return [
        CustomerSummary(
            id=c.id,
            business_id=c.business_id,
            name=c.name,
            normalized_name=c.normalized_name,
            phone=c.phone,
            opening_balance_paise=c.opening_balance_paise,
            outstanding_balance_paise=get_customer_balance_paise(db, c.id),
            notes=c.notes,
            created_at=c.created_at,
        )
        for c in customers
    ]


@router.post("", response_model=CustomerDetail)
def create_customer(
    payload: CreateCustomerRequest,
    db: Session = Depends(get_db),
):
    """Create a new customer account manually."""
    clean_name = payload.name.strip()
    norm = normalize_name(clean_name)
    if not clean_name or not norm:
        raise AppError(
            status_code=422,
            code="VALIDATION_ERROR",
            message="Customer name cannot be empty.",
        )

    existing = db.execute(
        select(Customer).where(
            Customer.business_id == 1,
            Customer.normalized_name == norm,
        )
    ).scalar_one_or_none()
    if existing is not None:
        raise AppError(
            status_code=409,
            code="CUSTOMER_EXISTS",
            message=f"Customer '{existing.name}' already exists.",
        )

    validated_phone: Optional[str] = None
    if payload.phone is not None and payload.phone.strip():
        validated_phone = validate_indian_phone(payload.phone)

    customer = Customer(
        business_id=1,
        name=clean_name,
        normalized_name=norm,
        phone=validated_phone,
        opening_balance_paise=payload.opening_balance_paise,
        notes=payload.notes.strip() if payload.notes and payload.notes.strip() else None,
        created_at=datetime.now(timezone.utc).isoformat(),
    )
    db.add(customer)
    db.commit()
    db.refresh(customer)
    return _build_customer_detail(db, customer)


@router.get("/{customer_id}", response_model=CustomerDetail)
def get_customer_detail(customer_id: int, db: Session = Depends(get_db)):
    """Return customer info, outstanding balance, confirmed transactions, and payments."""
    customer = db.execute(
        select(Customer).where(Customer.id == customer_id, Customer.business_id == 1)
    ).scalar_one_or_none()
    if customer is None:
        raise AppError(
            status_code=404,
            code="CUSTOMER_NOT_FOUND",
            message=f"Customer {customer_id} not found.",
        )
    return _build_customer_detail(db, customer)


@router.patch("/{customer_id}", response_model=CustomerDetail)
def update_customer(
    customer_id: int,
    payload: UpdateCustomerRequest,
    db: Session = Depends(get_db),
):
    """Update customer name, phone, opening balance, or notes."""
    customer = db.execute(
        select(Customer).where(Customer.id == customer_id, Customer.business_id == 1)
    ).scalar_one_or_none()
    if customer is None:
        raise AppError(
            status_code=404,
            code="CUSTOMER_NOT_FOUND",
            message=f"Customer {customer_id} not found.",
        )

    if payload.name is not None:
        clean_name = payload.name.strip()
        norm = normalize_name(clean_name)
        if not clean_name or not norm:
            raise AppError(
                status_code=422,
                code="VALIDATION_ERROR",
                message="Customer name cannot be empty.",
            )
        conflict = db.execute(
            select(Customer).where(
                Customer.business_id == 1,
                Customer.normalized_name == norm,
                Customer.id != customer.id,
            )
        ).scalar_one_or_none()
        if conflict is not None:
            raise AppError(
                status_code=409,
                code="CUSTOMER_EXISTS",
                message=f"Customer '{conflict.name}' already exists.",
            )
        customer.name = clean_name
        customer.normalized_name = norm

    if payload.phone is not None:
        if payload.phone.strip() == "":
            customer.phone = None
        else:
            customer.phone = validate_indian_phone(payload.phone)

    if payload.opening_balance_paise is not None and payload.opening_balance_paise != customer.opening_balance_paise:
        active_tx_count = db.execute(
            select(func.count(ConfirmedTransaction.id)).where(
                ConfirmedTransaction.customer_id == customer.id,
                ConfirmedTransaction.status == "active",
            )
        ).scalar_one()
        active_pay_count = db.execute(
            select(func.count(Payment.id)).where(
                Payment.customer_id == customer.id,
                Payment.status == "active",
            )
        ).scalar_one()
        if active_tx_count > 0 or active_pay_count > 0:
            raise AppError(
                status_code=409,
                code="OPENING_BALANCE_LOCKED",
                message="Opening balance cannot be changed once active transactions or payments exist. Use void-and-replace instead.",
            )
        customer.opening_balance_paise = payload.opening_balance_paise

    if payload.notes is not None:
        customer.notes = payload.notes.strip() or None

    db.commit()
    db.refresh(customer)
    return _build_customer_detail(db, customer)


@router.get("/{customer_id}/delete-preview")
def get_customer_delete_preview(customer_id: int, db: Session = Depends(get_db)):
    """Return counts of ledger rows and outstanding balance before deleting/archiving."""
    customer = db.execute(
        select(Customer).where(Customer.id == customer_id, Customer.business_id == 1)
    ).scalar_one_or_none()
    if customer is None:
        raise AppError(
            status_code=404,
            code="CUSTOMER_NOT_FOUND",
            message=f"Customer {customer_id} not found.",
        )

    tx_count = db.execute(
        select(func.count(ConfirmedTransaction.id)).where(
            ConfirmedTransaction.customer_id == customer.id
        )
    ).scalar_one()
    payment_count = db.execute(
        select(func.count(Payment.id)).where(Payment.customer_id == customer.id)
    ).scalar_one()

    return {
        "customer_id": customer.id,
        "name": customer.name,
        "transactions": int(tx_count),
        "payments": int(payment_count),
        "outstanding_paise": get_customer_balance_paise(db, customer.id),
    }


@router.delete("/{customer_id}")
def delete_customer(
    customer_id: int,
    force: bool = Query(default=False),
    permanent: bool = Query(default=False),
    confirm: Optional[str] = Query(default=None),
    db: Session = Depends(get_db),
):
    """Delete or archive a customer.

    - Default: hard-delete if zero history; else 409 CUSTOMER_HAS_HISTORY.
    - ?force=true: archive (set archived_at) while keeping ledger history.
    - ?permanent=true&confirm=DELETE: hard-delete customer and their ledger rows in one DB tx.
    """
    customer = db.execute(
        select(Customer).where(Customer.id == customer_id, Customer.business_id == 1)
    ).scalar_one_or_none()
    if customer is None:
        raise AppError(
            status_code=404,
            code="CUSTOMER_NOT_FOUND",
            message=f"Customer {customer_id} not found.",
        )

    if permanent:
        if confirm != "DELETE":
            raise AppError(
                status_code=422,
                code="CONFIRMATION_REQUIRED",
                message="Permanent deletion requires ?confirm=DELETE (case-sensitive).",
            )
        try:
            db.execute(text("PRAGMA defer_foreign_keys = ON"))
            db.execute(
                delete(Payment).where(Payment.customer_id == customer.id)
            )
            db.execute(
                delete(ConfirmedTransaction).where(
                    ConfirmedTransaction.customer_id == customer.id
                )
            )
            db.delete(customer)
            db.commit()
        except Exception:
            db.rollback()
            raise
        return {
            "deleted": True,
            "archived": False,
            "permanent": True,
            "customer_id": customer_id,
        }

    tx_count = db.execute(
        select(func.count(ConfirmedTransaction.id)).where(
            ConfirmedTransaction.customer_id == customer.id
        )
    ).scalar_one()
    payment_count = db.execute(
        select(func.count(Payment.id)).where(Payment.customer_id == customer.id)
    ).scalar_one()

    if (tx_count > 0 or payment_count > 0) and not force:
        raise AppError(
            status_code=409,
            code="CUSTOMER_HAS_HISTORY",
            message=(
                f"Customer '{customer.name}' has {tx_count} transaction(s) and "
                f"{payment_count} payment(s). Archive instead to keep ledger history?"
            ),
        )

    if tx_count > 0 or payment_count > 0:
        customer.archived_at = datetime.now(timezone.utc).isoformat()
        db.commit()
        return {
            "deleted": False,
            "archived": True,
            "customer_id": customer_id,
        }

    db.delete(customer)
    db.commit()
    return {"deleted": True, "archived": False, "customer_id": customer_id}
