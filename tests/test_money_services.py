import sys
from datetime import date
from pathlib import Path

from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

BACKEND_DIR = Path(__file__).resolve().parent.parent / "backend"
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from database import Base  # noqa: E402
from models import Business, ConfirmedTransaction, Customer, Document, Payment  # noqa: E402
from services.balance_service import (  # noqa: E402
    calculate_outstanding_balance_paise,
    get_customer_balance_paise,
)
from services.matching_service import normalize_name, suggest_matches  # noqa: E402
from services.verification_service import (  # noqa: E402
    parse_amount_to_paise,
    parse_date,
    verify_row,
)


class TestParseAmountToPaise:
    def test_valid_amounts_return_exact_integer_paise(self):
        assert parse_amount_to_paise("₹340") == 34000
        assert parse_amount_to_paise("₹ 340") == 34000
        assert parse_amount_to_paise("Rs. 340") == 34000
        assert parse_amount_to_paise("150.50") == 15050
        assert parse_amount_to_paise("150.5") == 15050
        assert parse_amount_to_paise("1,200") == 120000
        assert parse_amount_to_paise("₹ 1,234.56") == 123456
        assert isinstance(parse_amount_to_paise("150.50"), int)

    def test_invalid_negative_and_zero_return_none(self):
        assert parse_amount_to_paise(None) is None
        assert parse_amount_to_paise("") is None
        assert parse_amount_to_paise("   ") is None
        assert parse_amount_to_paise("0") is None
        assert parse_amount_to_paise("0.00") is None
        assert parse_amount_to_paise("-100") is None
        assert parse_amount_to_paise("₹ -50") is None
        assert parse_amount_to_paise("abc") is None
        assert parse_amount_to_paise("12.345") is None
        assert parse_amount_to_paise("34 0") is None


class TestParseDate:
    def test_valid_and_invalid_dates(self):
        today = date(2026, 12, 17)
        assert parse_date("12/03/26", today=today) == "2026-03-12"
        assert parse_date("12/03/2026", today=today) == "2026-03-12"
        assert parse_date("2026-12-17", today=today) == "2026-12-17"
        assert parse_date("12/03", today=today) is None
        assert parse_date("31/02/2026", today=today) is None
        assert parse_date("18/12/2026", today=today) is None
        assert parse_date(None, today=today) is None


class TestVerifyRow:
    def test_math_mismatch_reports_exact_paise_diff_without_mutating_inputs(self):
        items = [
            {"description": "Rice", "amount_text": "340"},
            {"description": "Dal", "amount_text": "160"},
            {"description": "Oil", "amount_text": "180"},
        ]
        result = verify_row(
            customer_name="Ramesh",
            entry_date_raw="17/12/2026",
            items=items,
            written_total_text="620",
            today=date(2026, 12, 17),
        )
        assert result["verified_total_paise"] == 68000
        assert result["written_total_paise"] == 62000
        codes = [w["code"] for w in result["warnings"]]
        assert "MATH_MISMATCH" in codes
        mismatch = next(w for w in result["warnings"] if w["code"] == "MATH_MISMATCH")
        assert "6000 paise" in mismatch["message"]
        # Input items must not be mutated
        assert "amount_paise" not in items[0]

    def test_possible_duplicate_warns_without_dropping_or_mutating_row(self):
        items = [{"description": "Sugar", "amount_text": "680"}]
        existing = [
            {
                "customer_id": 7,
                "transaction_date": "2026-12-17",
                "confirmed_total_paise": 68000,
                "status": "active",
            }
        ]
        result = verify_row(
            customer_name="Ramesh",
            entry_date_raw="17/12/2026",
            items=items,
            written_total_text="680",
            customer_id=7,
            existing_confirmed_txs=existing,
            today=date(2026, 12, 17),
        )
        assert result["verified_total_paise"] == 68000
        codes = [w["code"] for w in result["warnings"]]
        assert "POSSIBLE_DUPLICATE" in codes
        assert items == [{"description": "Sugar", "amount_text": "680"}]

    def test_unusual_price_threshold_and_history_minimum(self):
        items = [{"description": "Bulk Oil", "amount_text": "1000"}]

        # Fewer than 5 historical items -> skipped
        under_min = verify_row(
            customer_name="Ramesh",
            entry_date_raw="17/12/2026",
            items=items,
            written_total_text="1000",
            historical_item_amounts_paise=[10000, 10000, 10000, 10000],
            today=date(2026, 12, 17),
        )
        assert "UNUSUAL_PRICE" not in [w["code"] for w in under_min["warnings"]]

        # 5 historical items averaging 10000 paise (₹100); 100000 paise (₹1000) is exactly 10x -> triggered
        at_min = verify_row(
            customer_name="Ramesh",
            entry_date_raw="17/12/2026",
            items=items,
            written_total_text="1000",
            historical_item_amounts_paise=[10000, 10000, 10000, 10000, 10000],
            today=date(2026, 12, 17),
        )
        assert "UNUSUAL_PRICE" in [w["code"] for w in at_min["warnings"]]

    def test_missing_uncertain_invalid_and_repayment_warnings(self):
        result = verify_row(
            customer_name=None,
            entry_date_raw="12/03",
            items=[{"description": "Soap", "amount_text": "-20"}],
            uncertain_fields=["rows[0].items[0].amount"],
            is_repayment_like=True,
            today=date(2026, 12, 17),
        )
        codes = {w["code"] for w in result["warnings"]}
        assert {
            "MISSING_VALUE",
            "INVALID_DATE",
            "INVALID_AMOUNT",
            "UNCERTAIN_FIELD",
            "REPAYMENT_LIKE_ENTRY",
        }.issubset(codes)


class TestBalanceService:
    def test_pure_balance_ignores_voided_and_non_active_rows(self):
        # Opening ₹500 (50000) + active sale ₹680 (68000) - active payment ₹200 (20000) = ₹980 (98000)
        txs = [
            {"confirmed_total_paise": 68000, "status": "active"},
            {"confirmed_total_paise": 50000, "status": "voided"},
            {"confirmed_total_paise": 25000, "status": "pending"},
            {"confirmed_total_paise": 15000, "status": "rejected"},
        ]
        payments = [
            {"amount_paise": 20000, "status": "active"},
            {"amount_paise": 10000, "status": "voided"},
        ]
        assert calculate_outstanding_balance_paise(50000, txs, payments) == 98000

    def test_db_balance_query(self):
        engine = create_engine("sqlite:///:memory:")
        Base.metadata.create_all(bind=engine)
        Session = sessionmaker(bind=engine)

        with Session() as db:
            db.add(Business(id=1, name="Shop", upi_id="shop@upi", created_at="2026-12-17T00:00:00Z"))
            db.add(
                Customer(
                    id=1,
                    business_id=1,
                    name="Ramesh",
                    normalized_name="ramesh",
                    opening_balance_paise=50000,
                    created_at="2026-12-17T00:00:00Z",
                )
            )
            db.add(
                Document(
                    id=1,
                    business_id=1,
                    doc_type="khata",
                    source="sample",
                    stored_filename="sample.jpg",
                    original_filename="sample.jpg",
                    status="confirmed",
                    created_at="2026-12-17T00:00:00Z",
                )
            )
            db.add_all(
                [
                    ConfirmedTransaction(
                        id=1,
                        extracted_transaction_id=None,
                        corrects_transaction_id=1,
                        document_id=1,
                        customer_id=1,
                        transaction_date="2026-12-17",
                        items_json="[]",
                        confirmed_total_paise=68000,
                        audit_note="",
                        was_edited=0,
                        status="active",
                        created_at="2026-12-17T00:00:00Z",
                    ),
                    ConfirmedTransaction(
                        id=2,
                        extracted_transaction_id=None,
                        corrects_transaction_id=1,
                        document_id=1,
                        customer_id=1,
                        transaction_date="2026-12-17",
                        items_json="[]",
                        confirmed_total_paise=99900,
                        audit_note="",
                        was_edited=0,
                        status="voided",
                        void_reason="typo",
                        voided_at="2026-12-17T00:01:00Z",
                        created_at="2026-12-17T00:00:00Z",
                    ),
                    Payment(
                        id=1,
                        business_id=1,
                        customer_id=1,
                        amount_paise=20000,
                        payment_date="2026-12-17",
                        payment_method="cash",
                        status="active",
                        created_at="2026-12-17T00:00:00Z",
                    ),
                    Payment(
                        id=2,
                        business_id=1,
                        customer_id=1,
                        amount_paise=15000,
                        payment_date="2026-12-17",
                        payment_method="upi",
                        status="voided",
                        void_reason="duplicate",
                        voided_at="2026-12-17T00:02:00Z",
                        created_at="2026-12-17T00:00:00Z",
                    ),
                ]
            )
            db.commit()
            assert get_customer_balance_paise(db, 1) == 98000


class TestMatchingService:
    def test_normalize_name(self):
        assert normalize_name("  Ramesh,  Kumar.  ") == "ramesh kumar"
        assert normalize_name("Ａ.Ｋ.  Sharma") == "ak sharma"
        assert normalize_name(None) == ""

    def test_exact_vs_possible_match_never_auto_merges(self):
        customers = [
            {"id": 1, "name": "Ramesh Kumar", "normalized_name": "ramesh kumar"},
            {"id": 2, "name": "Suresh Nair", "normalized_name": "suresh nair"},
        ]

        exact = suggest_matches("  Ramesh, Kumar. ", customers)
        assert exact["match_type"] == "exact"
        assert exact["exact_match"]["id"] == 1
        assert exact["possible_matches"] == []

        # Word subset containment ("Ramesh" in "Ramesh Kumar") -> possible, not exact
        subset_match = suggest_matches("Ramesh", customers)
        assert subset_match["match_type"] == "possible"
        assert subset_match["exact_match"] is None
        assert [c["id"] for c in subset_match["possible_matches"]] == [1]

        # Fuzzy similarity >= 0.8 ("Suresh Niar" vs "Suresh Nair") -> possible, not exact
        fuzzy_match = suggest_matches("Suresh Niar", customers)
        assert fuzzy_match["match_type"] == "possible"
        assert fuzzy_match["exact_match"] is None
        assert [c["id"] for c in fuzzy_match["possible_matches"]] == [2]

        no_match = suggest_matches("Completely Different", customers)
        assert no_match["match_type"] == "none"
        assert no_match["exact_match"] is None
        assert no_match["possible_matches"] == []
