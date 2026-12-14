import sqlite3

from fastapi.testclient import TestClient

from app.database import db_path
from app.main import app


def test_registration_login_logout_and_password_hashing(isolated_storage):
    with TestClient(app) as client:
        assert client.get("/auth/me").status_code == 401

        credentials = {"email": "Researcher@example.org", "password": "correct horse battery"}
        registered = client.post("/auth/register", json=credentials)
        assert registered.status_code == 201
        assert registered.json()["user"]["email"] == "researcher@example.org"
        cookie = registered.headers["set-cookie"].lower()
        assert "httponly" in cookie and "samesite=strict" in cookie
        assert client.get("/auth/me").json()["user"]["id"] == registered.json()["user"]["id"]
        assert client.post("/auth/register", json=credentials).status_code == 409

        connection = sqlite3.connect(db_path())
        try:
            stored_hash = connection.execute("SELECT password_hash FROM users").fetchone()[0]
        finally:
            connection.close()
        assert stored_hash.startswith("pbkdf2_sha256$600000$")
        assert credentials["password"] not in stored_hash

        assert client.post("/auth/logout").status_code == 204
        assert client.get("/auth/me").status_code == 401
        assert client.post("/auth/login", json={**credentials, "password": "wrong password value"}).status_code == 401
        assert client.post("/auth/login", json=credentials).status_code == 200


def test_registration_validation_and_origin_protection(isolated_storage):
    with TestClient(app) as client:
        assert client.post("/auth/register", json={"email": "not-an-email", "password": "long enough password"}).status_code == 422
        assert client.post("/auth/register", json={"email": "a@example.org", "password": "short"}).status_code == 422
        blocked = client.post(
            "/auth/register",
            json={"email": "a@example.org", "password": "long enough password"},
            headers={"Origin": "https://attacker.example"},
        )
        assert blocked.status_code == 403
