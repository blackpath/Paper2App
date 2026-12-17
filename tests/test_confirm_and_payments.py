import sys
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, event
from sqlalchemy.orm import sessionmaker

BACKEND_DIR = Path(__file__).resolve().parent.parent / "backend"
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

import database  # noqa: E402
import main  # noqa: E402
from models import Business  # noqa: E402
from services import upload_service  # noqa: E402


@pytest.fixture()
def client(tmp_path, monkeypatch):
    db_path = tmp_path / "test_paper2app.db"
    upload_dir = tmp_path / "uploads"
    upload_dir.mkdir(parents=True, exist_ok=True)

    monkeypatch.setattr(upload_service, "UPLOAD_DIR", upload_dir)

    test_engine = create_engine(
        f"sqlite:///{db_path.as_posix()}",
        connect_args={"check_same_thread": False},
    )

    @event.listens_for(test_engine, "connect")
    def _set_fk(dbapi_connection, _connection_record):
        cursor = dbapi_connection.cursor()
        cursor.execute("PRAGMA foreign_keys=ON")
        cursor.close()

    TestSessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=test_engine)
    database.Base.metadata.create_all(bind=test_engine)

    with TestSessionLocal() as db:
        db.add(
            Business(
                id=1,
                name="Test Kirana",
                upi_id="test@upi",
                created_at="2026-12-17T00:00:00Z",
            )
        )
        db.commit()

    def override_get_db():
        db = TestSessionLocal()
        try:
            yield db
        finally:
            db.close()

    main.app.dependency_overrides[database.get_db] = override_get_db
    with TestClient(main.app, raise_server_exceptions=False) as test_client:
        yield test_client
    main.app.dependency_overrides.clear()
    test_engine.dispose()


def test_sample_confirm_double_confirm_and_payments(client):
    # 1. Load offline sample
    r_sample = client.post("/api/documents/sample")
    assert r_sample.status_code == 200
    sample_data = r_sample.json()
    doc_id = sample_data["document"]["id"]
    rows = sample_data["rows"]
    assert len(rows) == 2

    priya_row = next(r for r in rows if r["customer_name_raw"] == "Priya Apt 302")
    ramesh_row = next(r for r in rows if r["customer_name_raw"] == "Ramesh Kumar")

    # 2. Confirm Priya Apt 302 (acknowledging MATH_MISMATCH) and reject Ramesh Kumar
    confirm_payload = {
        "rows": [
            {
                "extracted_transaction_id": priya_row["id"],
                "action": "approve",
                "create_customer": True,
                "acknowledged_warnings": ["MATH_MISMATCH"],
            },
            {
                "extracted_transaction_id": ramesh_row["id"],
                "action": "reject",
            },
        ]
    }
    r_confirm = client.post(f"/api/documents/{doc_id}/confirm", json=confirm_payload)
    assert r_confirm.status_code == 200
    assert r_confirm.json()["document"]["status"] == "confirmed"

    # Check customer list & balance = 68000 paise (₹680)
    r_customers = client.get("/api/customers?search=priya")
    assert r_customers.status_code == 200
    customers = r_customers.json()
    assert len(customers) == 1
    priya = customers[0]
    assert priya["name"] == "Priya Apt 302"
    assert priya["outstanding_balance_paise"] == 68000

    r_detail = client.get(f"/api/customers/{priya['id']}")
    assert r_detail.status_code == 200
    detail = r_detail.json()
    assert detail["outstanding_balance_paise"] == 68000
    assert len(detail["confirmed_transactions"]) == 1
    assert detail["confirmed_transactions"][0]["confirmed_total_paise"] == 68000

    # 3. Double confirm returns 409 ALREADY_CONFIRMED
    r_double = client.post(f"/api/documents/{doc_id}/confirm", json=confirm_payload)
    assert r_double.status_code == 409
    assert r_double.json()["error"]["code"] == "ALREADY_CONFIRMED"

    # 4. Partial payment of ₹200 (20000 paise) reduces balance to 48000
    r_pay = client.post(
        "/api/payments",
        json={
            "customer_id": priya["id"],
            "amount_paise": 20000,
            "payment_method": "cash",
            "note": "Partial cash payment",
        },
    )
    assert r_pay.status_code == 200
    assert r_pay.json()["outstanding_balance_paise"] == 48000

    # 5. Payment exceeding balance (50000 > 48000) returns 422 PAYMENT_EXCEEDS_BALANCE
    r_overpay = client.post(
        "/api/payments",
        json={
            "customer_id": priya["id"],
            "amount_paise": 50000,
            "payment_method": "upi",
        },
    )
    assert r_overpay.status_code == 422
    assert r_overpay.json()["error"]["code"] == "PAYMENT_EXCEEDS_BALANCE"
