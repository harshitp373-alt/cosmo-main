"""Registration and revocable, HttpOnly cookie sessions."""

import hashlib
import hmac
import os
import re
import secrets
import sqlite3
import time
import uuid

from fastapi import APIRouter, HTTPException, Request, Response
from pydantic import BaseModel, Field, field_validator

from app.database import connect

router = APIRouter(prefix="/auth", tags=["authentication"])
SESSION_COOKIE = "cosmos_session"
SESSION_SECONDS = 60 * 60 * 24
PBKDF2_ITERATIONS = 600_000
EMAIL_PATTERN = re.compile(r"^[^@\s]{1,64}@[^@\s]{1,180}\.[^@\s]{2,63}$")


def _cookie_secure() -> bool:
    return os.getenv("COSMOS_COOKIE_SECURE", "false").lower() in {"1", "true", "yes"}


def _hash_password(password: str) -> str:
    salt = secrets.token_bytes(16)
    digest = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt, PBKDF2_ITERATIONS)
    return f"pbkdf2_sha256${PBKDF2_ITERATIONS}${salt.hex()}${digest.hex()}"


def _verify_password(password: str, encoded: str) -> bool:
    try:
        algorithm, iteration_text, salt_hex, digest_hex = encoded.split("$", 3)
        if algorithm != "pbkdf2_sha256":
            return False
        digest = hashlib.pbkdf2_hmac(
            "sha256", password.encode("utf-8"), bytes.fromhex(salt_hex), int(iteration_text)
        )
        return hmac.compare_digest(digest.hex(), digest_hex)
    except (ValueError, TypeError):
        return False


def _token_digest(token: str) -> str:
    return hashlib.sha256(token.encode("ascii")).hexdigest()


def _user_data(row) -> dict[str, str]:
    return {"id": row["id"], "email": row["email"]}


def current_user(request: Request) -> dict[str, str]:
    """Require an unexpired session cookie and return its account identity."""
    token = request.cookies.get(SESSION_COOKIE)
    if not token:
        raise HTTPException(status_code=401, detail="Authentication required")

    now = int(time.time())
    with connect() as connection:
        row = connection.execute(
            """SELECT users.id, users.email
               FROM sessions JOIN users ON users.id = sessions.user_id
               WHERE sessions.token_hash = ? AND sessions.expires_at > ?""",
            (_token_digest(token), now),
        ).fetchone()
    if row is None:
        raise HTTPException(status_code=401, detail="Session expired or invalid")
    return _user_data(row)


def _check_origin(request: Request) -> None:
    """Reject cross-origin state changes, including same-site requests from other ports."""
    origin = request.headers.get("origin")
    if origin is None:
        return  # CLI clients and same-origin requests do not send Origin consistently.
    allowed = {
        value.strip()
        for value in os.getenv(
            "COSMOS_ALLOWED_ORIGINS",
            "http://localhost:5173,http://localhost:5174,http://127.0.0.1:5173,http://127.0.0.1:5174",
        ).split(",")
        if value.strip()
    }
    if origin not in allowed:
        raise HTTPException(status_code=403, detail="Origin is not allowed")


def _set_session(response: Response, user_id: str) -> None:
    token = secrets.token_urlsafe(32)
    now = int(time.time())
    with connect() as connection:
        connection.execute("DELETE FROM sessions WHERE expires_at <= ?", (now,))
        connection.execute(
            "INSERT INTO sessions(token_hash, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)",
            (_token_digest(token), user_id, now + SESSION_SECONDS, now),
        )
    response.set_cookie(
        SESSION_COOKIE,
        token,
        max_age=SESSION_SECONDS,
        httponly=True,
        secure=_cookie_secure(),
        samesite="strict",
        path="/",
    )


class Credentials(BaseModel):
    email: str = Field(min_length=3, max_length=254)
    password: str = Field(min_length=12, max_length=128)

    @field_validator("email")
    @classmethod
    def validate_email(cls, value: str) -> str:
        normalized = value.strip().lower()
        if not EMAIL_PATTERN.fullmatch(normalized):
            raise ValueError("Enter a valid email address")
        return normalized

    @field_validator("password")
    @classmethod
    def validate_password_bytes(cls, value: str) -> str:
        if len(value.encode("utf-8")) > 256:
            raise ValueError("Password must be at most 256 UTF-8 bytes")
        return value


@router.post("/register", status_code=201)
def register(credentials: Credentials, request: Request, response: Response):
    _check_origin(request)
    user_id = str(uuid.uuid4())
    now = int(time.time())
    try:
        with connect() as connection:
            connection.execute(
                "INSERT INTO users(id, email, password_hash, created_at) VALUES (?, ?, ?, ?)",
                (user_id, credentials.email, _hash_password(credentials.password), now),
            )
    except sqlite3.IntegrityError as error:
        if "users.email" in str(error):
            raise HTTPException(status_code=409, detail="An account with this email already exists") from error
        raise
    _set_session(response, user_id)
    return {"user": {"id": user_id, "email": credentials.email}}


@router.post("/login")
def login(credentials: Credentials, request: Request, response: Response):
    _check_origin(request)
    with connect() as connection:
        row = connection.execute(
            "SELECT id, email, password_hash FROM users WHERE email = ? COLLATE NOCASE",
            (credentials.email,),
        ).fetchone()
    if row is None or not _verify_password(credentials.password, row["password_hash"]):
        raise HTTPException(status_code=401, detail="Email or password is incorrect")
    _set_session(response, row["id"])
    return {"user": _user_data(row)}


@router.get("/me")
def me(request: Request):
    return {"user": current_user(request)}


@router.post("/logout", status_code=204)
def logout(request: Request, response: Response):
    _check_origin(request)
    token = request.cookies.get(SESSION_COOKIE)
    if token:
        with connect() as connection:
            connection.execute("DELETE FROM sessions WHERE token_hash = ?", (_token_digest(token),))
    response.delete_cookie(
        SESSION_COOKIE,
        path="/",
        httponly=True,
        secure=_cookie_secure(),
        samesite="strict",
    )
    response.status_code = 204
    return response

