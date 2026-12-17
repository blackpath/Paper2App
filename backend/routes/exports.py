import csv
import io
import json
from datetime import datetime, timezone
from typing import Any

from fastapi import APIRouter, Depends
from fastapi.responses import Response
from sqlalchemy import select
from sqlalchemy.orm import Session

import config
from database import get_db
from models import Business, ConfirmedTransaction, Customer, Payment
from schemas import AppError

router = APIRouter(tags=["exports"])

_DANGEROUS_CSV_PREFIXES = ("=", "+", "-", "@", "\t", "\r")


def _csv_safe(value: Any) -> str:
    if value is None:
        return ""
    text = str(value)
    if text and text[0] in _DANGEROUS_CSV_PREFIXES:
        return f"'{text}"
    return text


def _format_paise_plain(paise: int) -> str:
    """Format integer paise as decimal rupees string without currency symbol using integer math."""
    sign = "-" if paise < 0 else ""
    abs_p = abs(int(paise))
    return f"{sign}{abs_p // 100}.{abs_p % 100:02d}"


def build_customer_statement(db: Session, customer_id: int) -> dict[str, Any]:
    """Build chronological ledger statement for a customer with server-computed running balance."""
    customer = db.execute(
        select(Customer).where(Customer.id == customer_id, Customer.business_id == 1)
    ).scalar_one_or_none()
    if customer is None:
        raise AppError(
            status_code=404,
            code="CUSTOMER_NOT_FOUND",
            message=f"Customer {customer_id} not found.",
        )

    business = db.get(Business, 1)
    shop_name = (
        business.name.strip()
        if business and business.name and business.name.strip()
        else config.SHOP_NAME
    )

    all_txs = db.execute(
        select(ConfirmedTransaction)
        .where(ConfirmedTransaction.customer_id == customer.id)
        .order_by(ConfirmedTransaction.transaction_date.asc(), ConfirmedTransaction.id.asc())
    ).scalars().all()

    all_payments = db.execute(
        select(Payment)
        .where(Payment.customer_id == customer.id)
        .order_by(Payment.payment_date.asc(), Payment.id.asc())
    ).scalars().all()

    active_txs = [tx for tx in all_txs if tx.status == "active"]
    active_payments = [p for p in all_payments if p.status == "active"]
    voided_count = (len(all_txs) - len(active_txs)) + (
        len(all_payments) - len(active_payments)
    )

    raw_events: list[tuple[str, int, int, dict[str, Any]]] = []
    for tx in active_txs:
        items = json.loads(tx.items_json)
        item_desc = ", ".join(
            (it.get("description") or "Item") for it in items if it.get("description")
        )
        desc = f"Credit sale #{tx.id}" + (f" ({item_desc})" if item_desc else "")
        raw_events.append(
            (
                tx.transaction_date,
                0,
                tx.id,
                {
                    "date": tx.transaction_date,
                    "type": "credit_sale",
                    "description": desc,
                    "debit_paise": int(tx.confirmed_total_paise),
                    "credit_paise": 0,
                },
            )
        )

    for p in active_payments:
        desc = f"Payment #{p.id} ({p.payment_method.upper()})" + (
            f" - {p.note}" if p.note else ""
        )
        raw_events.append(
            (
                p.payment_date,
                1,
                p.id,
                {
                    "date": p.payment_date,
                    "type": "payment",
                    "description": desc,
                    "debit_paise": 0,
                    "credit_paise": int(p.amount_paise),
                },
            )
        )

    raw_events.sort(key=lambda e: (e[0], e[1], e[2]))

    running = int(customer.opening_balance_paise)
    entries: list[dict[str, Any]] = [
        {
            "date": customer.created_at[:10],
            "type": "opening_balance",
            "description": "Opening Balance",
            "debit_paise": running,
            "credit_paise": 0,
            "running_balance_paise": running,
        }
    ]

    total_tx_debit = 0
    total_credit = 0
    for _d, _kind, _eid, ev in raw_events:
        running = running + ev["debit_paise"] - ev["credit_paise"]
        total_tx_debit += ev["debit_paise"]
        total_credit += ev["credit_paise"]
        entries.append(
            {
                **ev,
                "running_balance_paise": running,
            }
        )

    return {
        "shop_name": shop_name,
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "customer": {
            "id": customer.id,
            "name": customer.name,
            "phone": customer.phone,
        },
        "opening_balance_paise": int(customer.opening_balance_paise),
        "total_debit_paise": int(customer.opening_balance_paise) + total_tx_debit,
        "total_credit_paise": total_credit,
        "closing_balance_paise": running,
        "voided_count": voided_count,
        "entries": entries,
    }


@router.get("/customers/{customer_id}/statement")
def get_customer_statement(customer_id: int, db: Session = Depends(get_db)):
    """Return chronological JSON statement with server-computed running balance."""
    return build_customer_statement(db, customer_id)


@router.get("/exports/customers.csv")
def export_customers_csv(db: Session = Depends(get_db)):
    """Export all non-archived customers as UTF-8 BOM CSV with integer paise and rupee columns."""
    customers = db.execute(
        select(Customer)
        .where(Customer.business_id == 1, Customer.archived_at.is_(None))
        .order_by(Customer.name.asc())
    ).scalars().all()

    active_txs = db.execute(
        select(ConfirmedTransaction).where(ConfirmedTransaction.status == "active")
    ).scalars().all()
    active_payments = db.execute(
        select(Payment).where(Payment.status == "active")
    ).scalars().all()

    tx_by_cust: dict[int, int] = {}
    for tx in active_txs:
        tx_by_cust[tx.customer_id] = tx_by_cust.get(tx.customer_id, 0) + int(
            tx.confirmed_total_paise
        )

    pay_by_cust: dict[int, int] = {}
    for p in active_payments:
        pay_by_cust[p.customer_id] = pay_by_cust.get(p.customer_id, 0) + int(
            p.amount_paise
        )

    buf = io.StringIO()
    writer = csv.writer(buf, lineterminator="\r\n", quoting=csv.QUOTE_MINIMAL)
    writer.writerow(
        [
            "customer_id",
            "name",
            "phone",
            "opening_balance_rupees",
            "total_credit_rupees",
            "total_paid_rupees",
            "outstanding_rupees",
            "opening_balance_paise",
            "total_credit_paise",
            "total_paid_paise",
            "outstanding_paise",
        ]
    )

    for c in customers:
        opening_p = int(c.opening_balance_paise)
        credit_p = opening_p + tx_by_cust.get(c.id, 0)
        paid_p = pay_by_cust.get(c.id, 0)
        outstanding_p = credit_p - paid_p
        writer.writerow(
            [
                c.id,
                _csv_safe(c.name),
                _csv_safe(c.phone or ""),
                _format_paise_plain(opening_p),
                _format_paise_plain(credit_p),
                _format_paise_plain(paid_p),
                _format_paise_plain(outstanding_p),
                opening_p,
                credit_p,
                paid_p,
                outstanding_p,
            ]
        )

    csv_bytes = ("\ufeff" + buf.getvalue()).encode("utf-8")
    return Response(
        content=csv_bytes,
        media_type="text/csv; charset=utf-8",
        headers={"Content-Disposition": 'attachment; filename="customers.csv"'},
    )


@router.get("/exports/customers/{customer_id}/statement.csv")
def export_customer_statement_csv(customer_id: int, db: Session = Depends(get_db)):
    """Export a customer's chronological statement as UTF-8 BOM CSV."""
    stmt = build_customer_statement(db, customer_id)

    buf = io.StringIO()
    writer = csv.writer(buf, lineterminator="\r\n", quoting=csv.QUOTE_MINIMAL)
    writer.writerow(
        [
            "date",
            "type",
            "description",
            "debit_rupees",
            "credit_rupees",
            "running_balance_rupees",
            "debit_paise",
            "credit_paise",
            "running_balance_paise",
        ]
    )

    for entry in stmt["entries"]:
        writer.writerow(
            [
                _csv_safe(entry["date"]),
                _csv_safe(entry["type"]),
                _csv_safe(entry["description"]),
                _format_paise_plain(entry["debit_paise"]),
                _format_paise_plain(entry["credit_paise"]),
                _format_paise_plain(entry["running_balance_paise"]),
                entry["debit_paise"],
                entry["credit_paise"],
                entry["running_balance_paise"],
            ]
        )

    csv_bytes = ("\ufeff" + buf.getvalue()).encode("utf-8")
    return Response(
        content=csv_bytes,
        media_type="text/csv; charset=utf-8",
        headers={
            "Content-Disposition": f'attachment; filename="statement-{customer_id}.csv"'
        },
    )
