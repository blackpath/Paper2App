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
from models import Business, Customer  # noqa: E402
from schemas import AppError  # noqa: E402
from services.qr_service import UPI_DISCLAIMER, generate_upi_qr  # noqa: E402
from services.reminder_service import build_whatsapp_reminder, validate_indian_phone  # noqa: E402


@pytest.fixture()
def db_session_and_client(tmp_path):
    db_path = tmp_path / "test_actions.db"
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
                name="Kirana Test Shop",
                upi_id="kirana@upi",
                created_at="2026-12-17T00:00:00Z",
            )
        )
        db.add_all(
            [
                Customer(
                    id=1,
                    business_id=1,
                    name="Priya Apt 302",
                    normalized_name="priya apt 302",
                    phone="+91 98765-43210",
                    opening_balance_paise=48000,
                    created_at="2026-12-17T00:00:00Z",
                ),
                Customer(
                    id=2,
                    business_id=1,
                    name="Settled Customer",
                    normalized_name="settled customer",
                    phone="9876543211",
                    opening_balance_paise=0,
                    created_at="2026-12-17T00:00:00Z",
                ),
                Customer(
                    id=3,
                    business_id=1,
                    name="Bad Phone Customer",
                    normalized_name="bad phone customer",
                    phone="12345",
                    opening_balance_paise=25000,
                    created_at="2026-12-17T00:00:00Z",
                ),
            ]
        )
        db.commit()

    def override_get_db():
        db = TestSessionLocal()
        try:
            yield db
        finally:
            db.close()

    main.app.dependency_overrides[database.get_db] = override_get_db
    with TestClient(main.app, raise_server_exceptions=False) as client:
        yield TestSessionLocal, client
    main.app.dependency_overrides.clear()
    test_engine.dispose()


class TestQrServiceUnit:
    def test_generate_upi_qr_formatting_and_disclaimer(self):
        res = generate_upi_qr(48000, upi_id="shop@upi", shop_name="My Kirana")
        assert res["qr_data_url"].startswith("data:image/png;base64,")
        assert "am=480.00" in res["upi_link"]
        assert "pa=shop@upi" in res["upi_link"]
        assert res["amount_paise"] == 48000
        assert res["disclaimer"] == UPI_DISCLAIMER

    def test_missing_or_blank_upi_id_raises_422(self):
        for bad_upi in ("", "   ", "invalid_upi"):
            with pytest.raises(AppError) as exc_info:
                generate_upi_qr(48000, upi_id=bad_upi, shop_name="My Kirana")
            assert exc_info.value.status_code == 422
            assert exc_info.value.code == "UPI_ID_NOT_CONFIGURED"


class TestReminderServiceUnit:
    def test_phone_validation_accepts_prefixes_and_rejects_invalid(self):
        assert validate_indian_phone("+91 98765-43210") == "9876543210"
        assert validate_indian_phone("09876543210") == "9876543210"
        assert validate_indian_phone("6123456789") == "6123456789"

        for bad in (None, "", "5123456789", "98765", "+91 1234567890"):
            with pytest.raises(AppError) as exc_info:
                validate_indian_phone(bad)
            assert exc_info.value.status_code == 422
            assert exc_info.value.code == "INVALID_PHONE"

    def test_build_whatsapp_reminder_contains_balance_and_wa_me_link(self):
        res = build_whatsapp_reminder(
            phone="+91 98765-43210",
            customer_name="Priya",
            shop_name="Kirana Shop",
            amount_paise=48000,
            upi_id="shop@upi",
        )
        assert res["phone"] == "9876543210"
        assert res["amount_paise"] == 48000
        assert "480.00" in res["message"]
        assert res["whatsapp_url"].startswith("https://wa.me/919876543210?text=")


class TestActionsRoutes:
    def test_upi_qr_endpoint_success_and_guards(self, db_session_and_client, monkeypatch):
        TestSessionLocal, client = db_session_and_client

        # Success for customer 1 (balance 48000)
        r_ok = client.get("/api/customers/1/upi-qr")
        assert r_ok.status_code == 200
        data = r_ok.json()
        assert data["qr_data_url"].startswith("data:image/png;base64,")
        assert "am=480.00" in data["upi_link"]
        assert data["disclaimer"] == UPI_DISCLAIMER

        # Requested amount > balance -> 422 PAYMENT_EXCEEDS_BALANCE
        r_over = client.get("/api/customers/1/upi-qr?amount_paise=50000")
        assert r_over.status_code == 422
        assert r_over.json()["error"]["code"] == "PAYMENT_EXCEEDS_BALANCE"

        # Zero balance customer -> 422 VALIDATION_ERROR
        r_zero = client.get("/api/customers/2/upi-qr")
        assert r_zero.status_code == 422
        assert r_zero.json()["error"]["code"] == "VALIDATION_ERROR"

        # Missing UPI ID in business AND env -> 422 UPI_ID_NOT_CONFIGURED
        monkeypatch.setattr("config.SHOP_UPI_ID", "")
        with TestSessionLocal() as db:
            biz = db.get(Business, 1)
            biz.upi_id = ""
            db.commit()

        r_no_upi = client.get("/api/customers/1/upi-qr")
        assert r_no_upi.status_code == 422
        assert r_no_upi.json()["error"]["code"] == "UPI_ID_NOT_CONFIGURED"

    def test_whatsapp_reminder_endpoint(self, db_session_and_client):
        _session_local, client = db_session_and_client

        r_ok = client.get("/api/customers/1/whatsapp-reminder")
        assert r_ok.status_code == 200
        data = r_ok.json()
        assert data["phone"] == "9876543210"
        assert data["amount_paise"] == 48000
        assert data["whatsapp_url"].startswith("https://wa.me/919876543210?text=")
        assert "480.00" in data["message"]

        # Invalid phone -> 422 INVALID_PHONE
        r_bad_phone = client.get("/api/customers/3/whatsapp-reminder")
        assert r_bad_phone.status_code == 422
        assert r_bad_phone.json()["error"]["code"] == "INVALID_PHONE"

        # Zero balance -> 422 VALIDATION_ERROR
        r_zero = client.get("/api/customers/2/whatsapp-reminder")
        assert r_zero.status_code == 422
        assert r_zero.json()["error"]["code"] == "VALIDATION_ERROR"
