import sys
from pathlib import Path

from fastapi.testclient import TestClient

BACKEND_DIR = Path(__file__).resolve().parent.parent / "backend"
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

import config  # noqa: E402
import main  # noqa: E402


def test_access_code_gate_on_off_and_health_exempt(monkeypatch):
    # Gate OFF by default
    monkeypatch.setattr(config, "APP_ACCESS_CODE", "")
    with TestClient(main.app) as client:
        assert client.get("/api/health").status_code == 200
        assert client.get("/api/settings").status_code == 200

    # Gate ON
    monkeypatch.setattr(config, "APP_ACCESS_CODE", "secret-123")
    with TestClient(main.app) as client:
        # /api/health remains exempt
        assert client.get("/api/health").status_code == 200

        # Missing or wrong code -> 401 ACCESS_CODE_REQUIRED
        r_missing = client.get("/api/settings")
        assert r_missing.status_code == 401
        assert r_missing.json()["error"]["code"] == "ACCESS_CODE_REQUIRED"

        r_wrong = client.get("/api/settings", headers={"X-Access-Code": "wrong"})
        assert r_wrong.status_code == 401
        assert r_wrong.json()["error"]["code"] == "ACCESS_CODE_REQUIRED"

        # Correct code -> 200
        r_ok = client.get("/api/settings", headers={"X-Access-Code": "secret-123"})
        assert r_ok.status_code == 200
