import re
import unicodedata
from difflib import SequenceMatcher
from typing import Any, Mapping, Sequence


def normalize_name(name: str | None) -> str:
    """Normalize a customer name: NFKC, remove '.' and ',', casefold, collapse whitespace, trim."""
    if not name or not isinstance(name, str):
        return ""
    text = unicodedata.normalize("NFKC", name)
    text = text.replace(".", "").replace(",", "")
    text = text.casefold()
    text = re.sub(r"\s+", " ", text).strip()
    return text


def _get_field(obj: Any, key: str, default: Any = None) -> Any:
    if isinstance(obj, Mapping):
        return obj.get(key, default)
    return getattr(obj, key, default)


def _customer_summary(customer: Any, score: float | None = None) -> dict[str, Any]:
    summary: dict[str, Any] = {
        "id": _get_field(customer, "id"),
        "name": _get_field(customer, "name"),
        "normalized_name": _get_field(customer, "normalized_name")
        or normalize_name(_get_field(customer, "name")),
    }
    if score is not None:
        summary["similarity"] = round(score, 4)
    return summary


def suggest_matches(
    raw_name: str | None,
    customers: Sequence[Any],
    threshold: float = 0.8,
) -> dict[str, Any]:
    """Suggest exact or possible customer matches without auto-merging."""
    norm_raw = normalize_name(raw_name)
    if not norm_raw:
        return {
            "match_type": "none",
            "exact_match": None,
            "possible_matches": [],
        }

    raw_words = set(norm_raw.split())
    possible: list[tuple[float, dict[str, Any]]] = []

    for customer in customers:
        cust_norm = _get_field(customer, "normalized_name") or normalize_name(
            _get_field(customer, "name")
        )
        if not cust_norm:
            continue

        if cust_norm == norm_raw:
            return {
                "match_type": "exact",
                "exact_match": _customer_summary(customer, score=1.0),
                "possible_matches": [],
            }

        ratio = SequenceMatcher(None, norm_raw, cust_norm).ratio()
        cust_words = set(cust_norm.split())
        word_contained = bool(
            raw_words
            and cust_words
            and (raw_words.issubset(cust_words) or cust_words.issubset(raw_words))
        )

        if ratio >= threshold or word_contained:
            possible.append((ratio, _customer_summary(customer, score=ratio)))

    possible.sort(key=lambda item: item[0], reverse=True)
    possible_matches = [item[1] for item in possible]

    return {
        "match_type": "possible" if possible_matches else "none",
        "exact_match": None,
        "possible_matches": possible_matches,
    }
