import hashlib
import os
import secrets
import time

from argon2 import PasswordHasher
from argon2.exceptions import VerificationError
from fastapi import APIRouter, HTTPException, Request, Response
from pydantic import BaseModel, Field

from .db import connect

router = APIRouter(prefix="/api/admin")
hasher = PasswordHasher()
dummy_hash = hasher.hash(secrets.token_urlsafe())
COOKIE = "gyanodya_session"
SESSION_SECONDS = 8 * 60 * 60
SECURE = os.getenv("GYANODYA_SECURE_COOKIE", "0") == "1"
ATTEMPT_WINDOW = 15 * 60


class Credentials(BaseModel):
    username: str = Field(min_length=1, max_length=100)
    password: str = Field(min_length=1, max_length=256)


class PasswordChange(BaseModel):
    current_password: str = Field(min_length=1, max_length=256)
    new_password: str = Field(min_length=12, max_length=256)


def bootstrap():
    username = os.getenv("GYANODYA_ADMIN_USERNAME", "").strip()
    password = os.getenv("GYANODYA_ADMIN_PASSWORD", "")
    with connect(write=True) as db:
        if db.execute("SELECT 1 FROM admins").fetchone() or not (username or password):
            return
        if not username or len(username) > 100 or not 12 <= len(password) <= 256:
            raise RuntimeError("Set a valid GYANODYA_ADMIN_USERNAME and a 12–256 character GYANODYA_ADMIN_PASSWORD.")
        db.execute("INSERT INTO admins VALUES (1, ?, ?)", (username, hasher.hash(password)))


def digest(value):
    return hashlib.sha256(value.encode()).hexdigest()


def verify(encoded, password):
    try:
        return hasher.verify(encoded, password)
    except VerificationError:
        return False


def issue(db, response):
    now = int(time.time())
    token, csrf = secrets.token_urlsafe(32), secrets.token_urlsafe(32)
    db.execute("DELETE FROM sessions WHERE expires<=?", (now,))
    db.execute("INSERT INTO sessions VALUES (?,1,?,?)", (digest(token), csrf, now + SESSION_SECONDS))
    response.set_cookie(COOKIE, token, max_age=SESSION_SECONDS, httponly=True,
                        secure=SECURE, samesite="strict", path="/api/admin")
    return csrf


def require_admin(request: Request):
    token = request.cookies.get(COOKIE, "")
    if not token or len(token) > 100:
        raise HTTPException(401, "Sign in to continue.")
    with connect() as db:
        identity = db.execute(
            """SELECT username, csrf FROM sessions JOIN admins ON admin_id=admins.id
               WHERE token=? AND expires>?""", (digest(token), int(time.time())),
        ).fetchone()
    if not identity:
        raise HTTPException(401, "Your session has expired. Sign in again.")
    if request.method not in {"GET", "HEAD", "OPTIONS"}:
        submitted = request.headers.get("x-csrf-token", "")
        if not secrets.compare_digest(submitted.encode(), identity["csrf"].encode()):
            raise HTTPException(403, "Invalid security token. Refresh and try again.")
    return identity


@router.post("/login")
def login(body: Credentials, request: Request, response: Response):
    if request.headers.get("x-gyanodya-request") != "1":
        raise HTTPException(403, "Open the sign-in page to continue.")
    client = request.client.host if request.client else "unknown"
    now = int(time.time())
    with connect(write=True) as db:
        db.execute("DELETE FROM login_attempts WHERE at<=?", (now - ATTEMPT_WINDOW,))
        total = db.execute("SELECT count(*) FROM login_attempts WHERE client=?", (client,)).fetchone()[0]
        if total >= 8:
            raise HTTPException(429, "Too many sign-in attempts. Try again in 15 minutes.",
                                headers={"Retry-After": str(ATTEMPT_WINDOW)})
        db.execute("INSERT INTO login_attempts VALUES (?,?)", (client, now))
        admin = db.execute("SELECT * FROM admins WHERE username=?", (body.username.strip(),)).fetchone()
    if not verify(admin["password_hash"] if admin else dummy_hash, body.password) or not admin:
        raise HTTPException(401, "The username or password is incorrect.")
    with connect(write=True) as db:
        current = db.execute("SELECT password_hash FROM admins WHERE id=1").fetchone()
        if current["password_hash"] != admin["password_hash"]:
            raise HTTPException(401, "The username or password is incorrect.")
        previous = request.cookies.get(COOKIE, "")
        if previous:
            db.execute("DELETE FROM sessions WHERE token=?", (digest(previous),))
        db.execute("DELETE FROM login_attempts WHERE client=?", (client,))
        return {"username": admin["username"], "csrf": issue(db, response)}


@router.get("/session")
def session(request: Request):
    return dict(require_admin(request))


@router.post("/logout")
def logout(request: Request, response: Response):
    require_admin(request)
    with connect(write=True) as db:
        db.execute("DELETE FROM sessions WHERE token=?", (digest(request.cookies[COOKIE]),))
    response.delete_cookie(COOKIE, path="/api/admin", secure=SECURE, httponly=True, samesite="strict")
    return {"ok": True}


@router.post("/password")
def change_password(body: PasswordChange, request: Request, response: Response):
    identity = require_admin(request)
    if body.current_password == body.new_password:
        raise HTTPException(422, "Choose a password different from your current password.")
    with connect(write=True) as db:
        admin = db.execute("SELECT * FROM admins WHERE id=1").fetchone()
        if not db.execute("SELECT 1 FROM sessions WHERE token=?", (digest(request.cookies[COOKIE]),)).fetchone():
            raise HTTPException(401, "Your session has expired. Sign in again.")
        if not verify(admin["password_hash"], body.current_password):
            raise HTTPException(422, "The current password is incorrect.")
        db.execute("UPDATE admins SET password_hash=? WHERE id=1", (hasher.hash(body.new_password),))
        db.execute("DELETE FROM sessions")
        csrf = issue(db, response)
    return {"username": identity["username"], "csrf": csrf}

