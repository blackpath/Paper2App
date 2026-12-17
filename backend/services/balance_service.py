from typing import Any, Iterable, Mapping

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from models import ConfirmedTransaction, Customer, Payment


def _get_field(obj: Any, key: str, default: Any = None) -> Any:
    if isinstance(obj, Mapping):
        return obj.get(key, default)
    return getattr(obj, key, default)


def calculate_outstanding_balance_paise(
    opening_balance_paise: int,
    confirmed_transactions: Iterable[Any],
    payments: Iterable[Any],
) -> int:
    """Compute outstanding balance in integer paise.

    Formula:
        opening_balance_paise
        + SUM(confirmed_transactions.confirmed_total_paise WHERE status == 'active')
        - SUM(payments.amount_paise WHERE status == 'active')
    """
    active_sales_paise = sum(
        int(_get_field(tx, "confirmed_total_paise", 0))
        for tx in confirmed_transactions
        if _get_field(tx, "status") == "active"
    )
    active_payments_paise = sum(
        int(_get_field(p, "amount_paise", 0))
        for p in payments
        if _get_field(p, "status") == "active"
    )
    return int(opening_balance_paise) + active_sales_paise - active_payments_paise


def get_customer_balance_paise(db: Session, customer_id: int) -> int:
    """Query SQLite and compute a customer's outstanding balance in integer paise."""
    opening_balance_paise = db.execute(
        select(Customer.opening_balance_paise).where(Customer.id == customer_id)
    ).scalar_one()

    active_sales_paise = db.execute(
        select(func.coalesce(func.sum(ConfirmedTransaction.confirmed_total_paise), 0)).where(
            ConfirmedTransaction.customer_id == customer_id,
            ConfirmedTransaction.status == "active",
        )
    ).scalar_one()

    active_payments_paise = db.execute(
        select(func.coalesce(func.sum(Payment.amount_paise), 0)).where(
            Payment.customer_id == customer_id,
            Payment.status == "active",
        )
    ).scalar_one()

    return int(opening_balance_paise) + int(active_sales_paise) - int(active_payments_paise)
