import json
from typing import Optional

from fastapi import APIRouter, Depends, Query
from sqlalchemy import select
from sqlalchemy.orm import Session

from database import get_db
from models import ConfirmedTransaction, Customer, Payment
from schemas import (
    AppError,
    ConfirmedTransactionOut,
    CustomerDetail,
    CustomerSummary,
    PaymentOut,
)
from services.balance_service import get_customer_balance_paise
from services.matching_service import normalize_name

router = APIRouter(prefix="/customers", tags=["customers"])


@router.get("", response_model=list[CustomerSummary])
def list_customers(
    search: Optional[str] = Query(default=None),
    q: Optional[str] = Query(default=None),
    db: Session = Depends(get_db),
):
    """List customers for business_id=1 with computed outstanding balances."""
    query_term = search if search is not None else q
    stmt = select(Customer).where(Customer.business_id == 1).order_by(Customer.name.asc())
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
            created_at=c.created_at,
        )
        for c in customers
    ]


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

    txs = db.execute(
        select(ConfirmedTransaction)
        .where(ConfirmedTransaction.customer_id == customer.id)
        .order_by(ConfirmedTransaction.transaction_date.desc(), ConfirmedTransaction.id.desc())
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
                created_at=p.created_at,
            )
            for p in payments
        ],
    )
