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
from models import Business, ConfirmedTransaction, Customer, Document, Payment  # noqa: E402


@pytest.fixture()
def client(tmp_path):
    db_path = tmp_path / "test_phase9.db"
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
                name="Kirana Store",
                upi_id="kirana@upi",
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
        db.commit()

    def override_get_db():
        db = TestSessionLocal()
        try:
            yield db
        finally:
            db.close()

    main.app.dependency_overrides[database.get_db] = override_get_db
    with TestClient(main.app, raise_server_exceptions=False) as test_client:
        yield TestSessionLocal, test_client
    main.app.dependency_overrides.clear()
    test_engine.dispose()


def test_permanent_customer_delete_with_corrects_links_and_preview(client):
    TestSessionLocal, api = client

    c1 = api.post("/api/customers", json={"name": "Test Cleanup"}).json()
    c2 = api.post("/api/customers", json={"name": "Other Customer", "opening_balance_paise": 50000}).json()
    cid1, cid2 = c1["id"], c2["id"]

    with TestSessionLocal() as db:
        db.add(
            ConfirmedTransaction(
                id=101,
                extracted_transaction_id=None,
                corrects_transaction_id=101,
                document_id=1,
                customer_id=cid1,
                transaction_date="2026-12-17",
                items_json='[{"description": "Rice", "amount_paise": 40000}]',
                confirmed_total_paise=40000,
                audit_note="init",
                was_edited=0,
                status="active",
                created_at="2026-12-17T00:00:00Z",
            )
        )
        db.commit()

    # Edit tx + record & edit payment to create corrects_transaction_id and corrects_payment_id links
    r_edit_tx = api.put(
        "/api/transactions/101",
        json={
            "items": [{"description": "Rice", "amount_paise": 60000}],
            "transaction_date": "2026-12-17",
            "reason": "Fixed rice weight",
        },
    )
    assert r_edit_tx.status_code == 200

    p1 = api.post(
        "/api/payments",
        json={"customer_id": cid1, "amount_paise": 10000, "payment_method": "cash"},
    ).json()["payment"]
    r_edit_p = api.put(
        f"/api/payments/{p1['id']}",
        json={"amount_paise": 20000, "payment_method": "upi", "reason": "Paid 200"},
    )
    assert r_edit_p.status_code == 200

    # Delete preview shows 2 txs, 2 payments, 40000 outstanding
    r_prev = api.get(f"/api/customers/{cid1}/delete-preview")
    assert r_prev.status_code == 200
    assert r_prev.json()["transactions"] == 2
    assert r_prev.json()["payments"] == 2
    assert r_prev.json()["outstanding_paise"] == 40000

    # Missing or wrong case confirm -> 422 CONFIRMATION_REQUIRED
    r_no_conf = api.delete(f"/api/customers/{cid1}?permanent=true")
    assert r_no_conf.status_code == 422
    assert r_no_conf.json()["error"]["code"] == "CONFIRMATION_REQUIRED"

    r_wrong_conf = api.delete(f"/api/customers/{cid1}?permanent=true&confirm=delete")
    assert r_wrong_conf.status_code == 422
    assert r_wrong_conf.json()["error"]["code"] == "CONFIRMATION_REQUIRED"

    # Permanent delete with confirm=DELETE -> 200
    r_perm = api.delete(f"/api/customers/{cid1}?permanent=true&confirm=DELETE")
    assert r_perm.status_code == 200
    assert r_perm.json()["permanent"] is True

    # Customer 1 and its rows are gone; Document 1 and Customer 2 untouched
    with TestSessionLocal() as db:
        assert db.get(Customer, cid1) is None
        assert db.get(Document, 1) is not None
        assert db.query(ConfirmedTransaction).filter_by(customer_id=cid1).count() == 0
        assert db.query(Payment).filter_by(customer_id=cid1).count() == 0

    r_c2 = api.get(f"/api/customers/{cid2}")
    assert r_c2.status_code == 200
    assert r_c2.json()["outstanding_balance_paise"] == 50000
