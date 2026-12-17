from fastapi import APIRouter, Depends
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from database import get_db
from models import ConfirmedTransaction, Customer, Document, Payment

router = APIRouter(prefix="/dashboard", tags=["dashboard"])


@router.get("")
def get_dashboard(db: Session = Depends(get_db)):
    """Return integer-paise receivable breakdown, basis points, and top balances."""
    customers = db.execute(
        select(Customer)
        .where(Customer.business_id == 1, Customer.archived_at.is_(None))
        .order_by(Customer.name.asc())
    ).scalars().all()

    customer_ids = {c.id for c in customers}

    active_txs = db.execute(
        select(ConfirmedTransaction).where(ConfirmedTransaction.status == "active")
    ).scalars().all()
    active_payments = db.execute(
        select(Payment).where(Payment.status == "active")
    ).scalars().all()

    tx_by_cust: dict[int, int] = {}
    for tx in active_txs:
        if tx.customer_id in customer_ids:
            tx_by_cust[tx.customer_id] = tx_by_cust.get(tx.customer_id, 0) + int(
                tx.confirmed_total_paise
            )

    pay_by_cust: dict[int, int] = {}
    for p in active_payments:
        if p.customer_id in customer_ids:
            pay_by_cust[p.customer_id] = pay_by_cust.get(p.customer_id, 0) + int(
                p.amount_paise
            )

    total_credit_paise = 0
    total_collected_paise = 0
    pending_paise = 0
    advance_credit_paise = 0
    customers_with_dues = 0
    balances: list[dict] = []

    for c in customers:
        opening_p = int(c.opening_balance_paise)
        credit_p = opening_p + tx_by_cust.get(c.id, 0)
        paid_p = pay_by_cust.get(c.id, 0)
        bal_p = credit_p - paid_p

        total_credit_paise += credit_p
        total_collected_paise += paid_p

        if bal_p > 0:
            pending_paise += bal_p
            customers_with_dues += 1
        elif bal_p < 0:
            advance_credit_paise += -bal_p

        balances.append(
            {
                "id": c.id,
                "name": c.name,
                "phone": c.phone,
                "outstanding_balance_paise": bal_p,
            }
        )

    balances.sort(key=lambda item: item["outstanding_balance_paise"], reverse=True)

    if total_credit_paise > 0:
        credit_bp = 10000
        collected_bp = (total_collected_paise * 10000) // total_credit_paise
        pending_bp = (pending_paise * 10000) // total_credit_paise
    else:
        credit_bp = 0
        collected_bp = 0
        pending_bp = 0

    docs_awaiting_review = db.execute(
        select(func.count(Document.id)).where(
            Document.business_id == 1,
            Document.status == "pending_review",
        )
    ).scalar_one()

    return {
        "total_receivable_paise": pending_paise,
        "total_credit_paise": total_credit_paise,
        "total_collected_paise": total_collected_paise,
        "pending_paise": pending_paise,
        "advance_credit_paise": advance_credit_paise,
        "credit_bp": credit_bp,
        "collected_bp": collected_bp,
        "pending_bp": pending_bp,
        "total_customers": len(customers),
        "customers_with_dues": customers_with_dues,
        "documents_awaiting_review": int(docs_awaiting_review),
        "top_balances": balances,
    }
