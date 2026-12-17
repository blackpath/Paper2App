import re
from datetime import date
from typing import Any, Mapping, Sequence

_CURRENCY_PREFIX_RE = re.compile(r"^(?:₹|rs\.?|inr)\s*", re.IGNORECASE)
_AMOUNT_RE = re.compile(r"^(\d+)(?:\.(\d{1,2}))?$")
_DMY_RE = re.compile(r"^(\d{1,2})/(\d{1,2})/(\d{2}|\d{4})$")
_ISO_DATE_RE = re.compile(r"^(\d{4})-(\d{2})-(\d{2})$")


def parse_amount_to_paise(amount_text: str | int | None) -> int | None:
    """Parse a currency string into integer paise without using floating-point math.

    Returns None for None, empty, ambiguous, zero, negative, or unparseable values.
    """
    if amount_text is None:
        return None
    if isinstance(amount_text, bool):
        return None
    if isinstance(amount_text, int):
        return amount_text if amount_text > 0 else None
    if not isinstance(amount_text, str):
        return None

    cleaned = amount_text.strip()
    if not cleaned:
        return None

    cleaned = _CURRENCY_PREFIX_RE.sub("", cleaned).strip()
    if not cleaned or cleaned.startswith("-"):
        return None

    # Reject internal whitespace (e.g. "34 0") as ambiguous.
    if any(ch.isspace() for ch in cleaned):
        return None

    cleaned = cleaned.replace(",", "")
    match = _AMOUNT_RE.match(cleaned)
    if not match:
        return None

    rupees_str, paise_str = match.group(1), match.group(2) or ""
    paise_padded = paise_str.ljust(2, "0")
    total_paise = int(rupees_str) * 100 + int(paise_padded)

    return total_paise if total_paise > 0 else None


def parse_date(date_raw: str | None, today: date | None = None) -> str | None:
    """Parse DD/MM[/YY|YYYY] (or YYYY-MM-DD) into YYYY-MM-DD.

    Missing, ambiguous (no year), invalid calendar dates, or future dates return None.
    """
    if date_raw is None or not isinstance(date_raw, str):
        return None

    cleaned = date_raw.strip()
    if not cleaned:
        return None

    ref_today = today or date.today()
    parsed: date | None = None

    iso_match = _ISO_DATE_RE.match(cleaned)
    if iso_match:
        year, month, day = (
            int(iso_match.group(1)),
            int(iso_match.group(2)),
            int(iso_match.group(3)),
        )
        try:
            parsed = date(year, month, day)
        except ValueError:
            return None
    else:
        dmy_match = _DMY_RE.match(cleaned)
        if not dmy_match:
            return None
        day = int(dmy_match.group(1))
        month = int(dmy_match.group(2))
        year_str = dmy_match.group(3)
        year = 2000 + int(year_str) if len(year_str) == 2 else int(year_str)
        try:
            parsed = date(year, month, day)
        except ValueError:
            return None

    if parsed > ref_today:
        return None

    return parsed.isoformat()


def _get_field(obj: Any, key: str, default: Any = None) -> Any:
    if isinstance(obj, Mapping):
        return obj.get(key, default)
    return getattr(obj, key, default)


def _normalize_simple(name: str | None) -> str:
    if not name:
        return ""
    return " ".join(name.replace(".", "").replace(",", "").casefold().split())


def verify_row(
    *,
    customer_name: str | None,
    entry_date_raw: str | None = None,
    entry_date: str | None = None,
    items: Sequence[Mapping[str, Any]] | None = None,
    written_total_text: str | None = None,
    written_total_paise: int | None = None,
    uncertain_fields: Sequence[str] | None = None,
    is_repayment_like: bool = False,
    customer_id: int | None = None,
    existing_confirmed_txs: Sequence[Any] | None = None,
    sibling_rows: Sequence[Mapping[str, Any]] | None = None,
    row_index: int | None = None,
    historical_item_amounts_paise: Sequence[int] | None = None,
    today: date | None = None,
) -> dict[str, Any]:
    """Run deterministic verification checks on a row without mutating input values."""
    warnings: list[dict[str, str]] = []

    if is_repayment_like:
        warnings.append(
            {
                "code": "REPAYMENT_LIKE_ENTRY",
                "message": "Entry looks like a repayment and is excluded from credit import.",
            }
        )

    if uncertain_fields:
        warnings.append(
            {
                "code": "UNCERTAIN_FIELD",
                "message": f"Uncertain handwriting flagged for: {', '.join(uncertain_fields)}.",
            }
        )

    missing_reasons: list[str] = []
    if not customer_name or not str(customer_name).strip():
        missing_reasons.append("customer name")

    date_input = entry_date if entry_date is not None else entry_date_raw
    if not date_input or not str(date_input).strip():
        missing_reasons.append("date")

    parsed_date = parse_date(date_input, today=today)
    if parsed_date is None:
        warnings.append(
            {
                "code": "INVALID_DATE",
                "message": "Date is missing, ambiguous (missing year), invalid, or in the future.",
            }
        )

    items_list = list(items) if items is not None else []
    if not items_list:
        missing_reasons.append("items")

    valid_item_amounts: list[int] = []
    has_missing_item_amount = False
    has_invalid_item_amount = False

    for item in items_list:
        raw_paise = item.get("amount_paise")
        raw_text = item.get("amount_text")

        if raw_paise is not None:
            if isinstance(raw_paise, int) and not isinstance(raw_paise, bool) and raw_paise > 0:
                valid_item_amounts.append(raw_paise)
            else:
                has_invalid_item_amount = True
        elif raw_text is None or (isinstance(raw_text, str) and not raw_text.strip()):
            has_missing_item_amount = True
        else:
            parsed_amt = parse_amount_to_paise(raw_text)
            if parsed_amt is None:
                has_invalid_item_amount = True
            else:
                valid_item_amounts.append(parsed_amt)

    if has_missing_item_amount:
        missing_reasons.append("item amount")

    if missing_reasons:
        warnings.append(
            {
                "code": "MISSING_VALUE",
                "message": f"Missing required value(s): {', '.join(missing_reasons)}.",
            }
        )

    if written_total_paise is not None:
        resolved_written_paise: int | None = (
            written_total_paise
            if isinstance(written_total_paise, int)
            and not isinstance(written_total_paise, bool)
            and written_total_paise > 0
            else None
        )
        if resolved_written_paise is None:
            has_invalid_item_amount = True
    elif written_total_text is not None and str(written_total_text).strip():
        resolved_written_paise = parse_amount_to_paise(written_total_text)
        if resolved_written_paise is None:
            has_invalid_item_amount = True
    else:
        resolved_written_paise = None

    if has_invalid_item_amount:
        warnings.append(
            {
                "code": "INVALID_AMOUNT",
                "message": "One or more amounts are unparseable, zero, or negative.",
            }
        )

    verified_total_paise = sum(valid_item_amounts)

    if (
        resolved_written_paise is not None
        and verified_total_paise != resolved_written_paise
    ):
        diff_paise = abs(verified_total_paise - resolved_written_paise)
        warnings.append(
            {
                "code": "MATH_MISMATCH",
                "message": (
                    f"Written total ({resolved_written_paise} paise) differs from "
                    f"calculated total ({verified_total_paise} paise) by {diff_paise} paise."
                ),
            }
        )

    if parsed_date is not None and verified_total_paise > 0:
        is_duplicate = False
        if customer_id is not None and existing_confirmed_txs:
            for tx in existing_confirmed_txs:
                if (
                    _get_field(tx, "status", "active") == "active"
                    and _get_field(tx, "customer_id") == customer_id
                    and _get_field(tx, "transaction_date") == parsed_date
                    and _get_field(tx, "confirmed_total_paise") == verified_total_paise
                ):
                    is_duplicate = True
                    break

        if not is_duplicate and sibling_rows:
            norm_name = _normalize_simple(customer_name)
            for sib in sibling_rows:
                sib_idx = sib.get("row_index")
                if row_index is not None and sib_idx == row_index:
                    continue
                sib_date = sib.get("entry_date")
                sib_total = sib.get("verified_total_paise")
                if sib_date != parsed_date or sib_total != verified_total_paise:
                    continue
                if customer_id is not None and sib.get("customer_id") is not None:
                    if sib.get("customer_id") == customer_id:
                        is_duplicate = True
                        break
                elif norm_name and _normalize_simple(sib.get("customer_name")) == norm_name:
                    is_duplicate = True
                    break

        if is_duplicate:
            warnings.append(
                {
                    "code": "POSSIBLE_DUPLICATE",
                    "message": "A matching active or same-document transaction already exists for this customer, date, and amount.",
                }
            )

    if historical_item_amounts_paise and len(historical_item_amounts_paise) >= 5:
        hist_count = len(historical_item_amounts_paise)
        hist_sum = sum(historical_item_amounts_paise)
        if hist_sum > 0 and any(amt * hist_count >= 10 * hist_sum for amt in valid_item_amounts):
            warnings.append(
                {
                    "code": "UNUSUAL_PRICE",
                    "message": "An item amount is at least 10x the customer's historical average item price.",
                }
            )

    return {
        "verified_total_paise": verified_total_paise,
        "written_total_paise": resolved_written_paise,
        "entry_date": parsed_date,
        "warnings": warnings,
    }
