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
from models import Business, ConfirmedTransaction, Customer, Document  # noqa: E402


@pytest.fixture()
def client(tmp_path):
    db_path = tmp_path / "test_phase8.db"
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
                upi_id="old@upi",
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


def test_customer_crud_and_force_delete(client):
    TestSessionLocal, api = client

    # Create customer
    r_create = api.post(
        "/api/customers",
        json={
            "name": "Anita Sharma",
            "phone": "+91 98765-43210",
            "opening_balance_paise": 50000,
            "notes": "Apt 101",
        },
    )
    assert r_create.status_code == 200
    created = r_create.json()
    cid = created["id"]
    assert created["phone"] == "9876543210"
    assert created["opening_balance_paise"] == 50000
    assert created["outstanding_balance_paise"] == 50000
    assert created["notes"] == "Apt 101"

    # Duplicate normalized name -> 409 CUSTOMER_EXISTS
    r_dup = api.post("/api/customers", json={"name": "anita, sharma."})
    assert r_dup.status_code == 409
    assert r_dup.json()["error"]["code"] == "CUSTOMER_EXISTS"

    # Edit customer (name, phone, opening_balance, notes)
    r_patch = api.patch(
        f"/api/customers/{cid}",
        json={
            "name": "Anita S.",
            "phone": "9123456789",
            "opening_balance_paise": 25000,
            "notes": "Updated note",
        },
    )
    assert r_patch.status_code == 200
    patched = r_patch.json()
    assert patched["name"] == "Anita S."
    assert patched["phone"] == "9123456789"
    assert patched["opening_balance_paise"] == 25000
    assert patched["outstanding_balance_paise"] == 25000
    assert patched["notes"] == "Updated note"

    # Delete empty customer -> 200
    r_del_empty = api.delete(f"/api/customers/{cid}")
    assert r_del_empty.status_code == 200

    # Create customer with transaction history -> blocked without ?force=true (409), allowed with ?force=true (200)
    r_c2 = api.post("/api/customers", json={"name": "History Customer"})
    cid2 = r_c2.json()["id"]
    with TestSessionLocal() as db:
        db.add(
            ConfirmedTransaction(
                id=10,
                extracted_transaction_id=None,
                corrects_transaction_id=10,
                document_id=1,
                customer_id=cid2,
                transaction_date="2026-12-17",
                items_json='[{"description": "Rice", "amount_paise": 30000}]',
                confirmed_total_paise=30000,
                audit_note="initial",
                was_edited=0,
                status="active",
                created_at="2026-12-17T00:00:00Z",
            )
        )
        db.commit()

    r_del_blocked = api.delete(f"/api/customers/{cid2}")
    assert r_del_blocked.status_code == 409
    assert r_del_blocked.json()["error"]["code"] == "CUSTOMER_HAS_HISTORY"

    # Opening balance locked while active transactions exist -> 409 OPENING_BALANCE_LOCKED
    r_locked = api.patch(
        f"/api/customers/{cid2}",
        json={"opening_balance_paise": 10000},
    )
    assert r_locked.status_code == 409
    assert r_locked.json()["error"]["code"] == "OPENING_BALANCE_LOCKED"

    # ?force=true archives instead of deleting ledger rows
    r_del_force = api.delete(f"/api/customers/{cid2}?force=true")
    assert r_del_force.status_code == 200
    assert r_del_force.json()["archived"] is True

    # Archived customer is hidden from list/search, but history remains in DB
    r_list = api.get("/api/customers")
    assert r_list.status_code == 200
    assert all(c["id"] != cid2 for c in r_list.json())

    with TestSessionLocal() as db:
        archived_cust = db.get(Customer, cid2)
        assert archived_cust is not None
        assert archived_cust.archived_at is not None
        tx_kept = db.get(ConfirmedTransaction, 10)
        assert tx_kept is not None


def test_edit_and_void_transactions_and_payments(client):
    TestSessionLocal, api = client

    c_res = api.post("/api/customers", json={"name": "Ramesh", "opening_balance_paise": 0})
    cid = c_res.json()["id"]

    with TestSessionLocal() as db:
        db.add(
            ConfirmedTransaction(
                id=20,
                extracted_transaction_id=None,
                corrects_transaction_id=20,
                document_id=1,
                customer_id=cid,
                transaction_date="2026-12-17",
                items_json='[{"description": "Dal", "amount_paise": 50000}]',
                confirmed_total_paise=50000,
                audit_note="initial",
                was_edited=0,
                status="active",
                created_at="2026-12-17T00:00:00Z",
            )
        )
        db.commit()

    # Edit transaction: void-and-replace 50000 -> 70000
    r_edit_tx = api.put(
        "/api/transactions/20",
        json={
            "items": [
                {"description": "Dal", "amount_paise": 50000},
                {"description": "Oil", "amount_paise": 20000},
            ],
            "transaction_date": "2026-12-17",
            "reason": "Added missing oil item",
        },
    )
    assert r_edit_tx.status_code == 200
    new_tx = r_edit_tx.json()["transaction"]
    assert new_tx["confirmed_total_paise"] == 70000
    assert new_tx["corrects_transaction_id"] == 20
    assert new_tx["was_edited"] is True
    assert r_edit_tx.json()["outstanding_balance_paise"] == 70000

    # Record payment of 20000 -> balance 50000
    r_pay = api.post(
        "/api/payments",
        json={"customer_id": cid, "amount_paise": 20000, "payment_method": "cash"},
    )
    assert r_pay.status_code == 200
    pid = r_pay.json()["payment"]["id"]
    assert r_pay.json()["outstanding_balance_paise"] == 50000

    # Edit payment: 20000 -> 30000 (balance becomes 40000), sets corrects_payment_id
    r_edit_pay = api.put(
        f"/api/payments/{pid}",
        json={
            "amount_paise": 30000,
            "payment_method": "upi",
            "reason": "Customer paid 300 not 200",
        },
    )
    assert r_edit_pay.status_code == 200
    new_pid = r_edit_pay.json()["payment"]["id"]
    assert r_edit_pay.json()["payment"]["corrects_payment_id"] == pid
    assert r_edit_pay.json()["outstanding_balance_paise"] == 40000

    # Edit payment over balance without old payment (70000 max): 80000 -> 422 PAYMENT_EXCEEDS_BALANCE
    r_over_pay = api.put(
        f"/api/payments/{new_pid}",
        json={
            "amount_paise": 80000,
            "payment_method": "upi",
            "reason": "Typo in amount",
        },
    )
    assert r_over_pay.status_code == 422
    assert r_over_pay.json()["error"]["code"] == "PAYMENT_EXCEEDS_BALANCE"

    # Reason < 3 chars rejected
    r_short_reason = api.post(f"/api/payments/{new_pid}/void", json={"reason": "no"})
    assert r_short_reason.status_code == 422

    # Void transaction first -> balance becomes negative (-30000 credit)
    r_void_tx = api.post(f"/api/transactions/{new_tx['id']}/void", json={"reason": "Cancelled sale"})
    assert r_void_tx.status_code == 200
    assert r_void_tx.json()["outstanding_balance_paise"] == -30000

    # Double void -> 409 ALREADY_VOIDED
    r_double_void_tx = api.post(f"/api/transactions/{new_tx['id']}/void", json={"reason": "Again"})
    assert r_double_void_tx.status_code == 409
    assert r_double_void_tx.json()["error"]["code"] == "ALREADY_VOIDED"

    # Void payment -> balance returns to 0
    r_void_pay = api.post(f"/api/payments/{new_pid}/void", json={"reason": "Bounced"})
    assert r_void_pay.status_code == 200
    assert r_void_pay.json()["outstanding_balance_paise"] == 0

    # Double void payment -> 409 ALREADY_VOIDED
    r_double_void_pay = api.post(f"/api/payments/{new_pid}/void", json={"reason": "Again"})
    assert r_double_void_pay.status_code == 409
    assert r_double_void_pay.json()["error"]["code"] == "ALREADY_VOIDED"


def test_settings_update_and_upi_qr_uses_db_value(client, monkeypatch):
    _session_local, api = client

    c_res = api.post("/api/customers", json={"name": "Meera", "opening_balance_paise": 48000})
    cid = c_res.json()["id"]

    r_get = api.get("/api/settings")
    assert r_get.status_code == 200
    assert r_get.json() == {"shop_name": "Kirana Store", "upi_id": "old@upi"}

    # Validation: >60 char shop name or invalid UPI ID rejected
    r_long = api.put("/api/settings", json={"shop_name": "A" * 61, "upi_id": "meera@okaxis"})
    assert r_long.status_code == 422
    r_bad_upi = api.put("/api/settings", json={"shop_name": "Shop", "upi_id": "bad upi"})
    assert r_bad_upi.status_code == 422

    r_put = api.put(
        "/api/settings",
        json={"shop_name": "Meera Supermart", "upi_id": "meera@okaxis"},
    )
    assert r_put.status_code == 200
    assert r_put.json() == {"shop_name": "Meera Supermart", "upi_id": "meera@okaxis"}

    r_qr = api.get(f"/api/customers/{cid}/upi-qr")
    assert r_qr.status_code == 200
    assert "pa=meera@okaxis" in r_qr.json()["upi_link"]
    assert r_qr.json()["shop_name"] == "Meera Supermart"

    # DB blank falls back to env SHOP_UPI_ID
    monkeypatch.setattr("config.SHOP_UPI_ID", "envfallback@upi")
    r_clear = api.put("/api/settings", json={"shop_name": "Meera Supermart", "upi_id": ""})
    assert r_clear.status_code == 200
    r_qr_fallback = api.get(f"/api/customers/{cid}/upi-qr")
    assert r_qr_fallback.status_code == 200
    assert "pa=envfallback@upi" in r_qr_fallback.json()["upi_link"]
