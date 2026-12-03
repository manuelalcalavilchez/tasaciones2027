import base64
import hashlib
import hmac
import os
import secrets
from datetime import datetime, timedelta, timezone

import psycopg
from fastapi import Depends, FastAPI, HTTPException, Request, Response, status
from pydantic import BaseModel, Field

DATABASE_URL = os.environ["DATABASE_URL"]
SESSION_COOKIE = "tasaciones_session"
SESSION_HOURS = 12
PBKDF2_ITERATIONS = 600_000

app = FastAPI(
    title="API de Tasaciones",
    version="0.3.0",
    description="API de la plataforma de análisis territorial y tasación.",
)


def db():
    return psycopg.connect(DATABASE_URL)


def hash_password(password: str) -> str:
    salt = secrets.token_bytes(16)
    digest = hashlib.pbkdf2_hmac("sha256", password.encode(), salt, PBKDF2_ITERATIONS)
    return "pbkdf2_sha256${}${}${}".format(
        PBKDF2_ITERATIONS,
        base64.urlsafe_b64encode(salt).decode(),
        base64.urlsafe_b64encode(digest).decode(),
    )


def verify_password(password: str, encoded: str) -> bool:
    try:
        algorithm, iterations, salt_text, digest_text = encoded.split("$")
        if algorithm != "pbkdf2_sha256":
            return False
        salt = base64.urlsafe_b64decode(salt_text.encode())
        expected = base64.urlsafe_b64decode(digest_text.encode())
        actual = hashlib.pbkdf2_hmac("sha256", password.encode(), salt, int(iterations))
        return hmac.compare_digest(actual, expected)
    except (ValueError, TypeError):
        return False


def token_digest(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


def initialize_database():
    with db() as conn:
        conn.execute("""
            CREATE TABLE IF NOT EXISTS auth_users (
                id BIGSERIAL PRIMARY KEY,
                email TEXT NOT NULL UNIQUE,
                password_hash TEXT NOT NULL,
                role TEXT NOT NULL DEFAULT 'admin' CHECK (role IN ('admin','user')),
                is_active BOOLEAN NOT NULL DEFAULT TRUE,
                created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
            )
        """)
        conn.execute("""
            CREATE TABLE IF NOT EXISTS auth_sessions (
                id BIGSERIAL PRIMARY KEY,
                user_id BIGINT NOT NULL REFERENCES auth_users(id) ON DELETE CASCADE,
                token_hash CHAR(64) NOT NULL UNIQUE,
                expires_at TIMESTAMPTZ NOT NULL,
                created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
            )
        """)
        conn.execute("CREATE INDEX IF NOT EXISTS auth_sessions_expiry_idx ON auth_sessions(expires_at)")
        conn.execute("""
            CREATE TABLE IF NOT EXISTS auth_login_attempts (
                id BIGSERIAL PRIMARY KEY,
                email TEXT NOT NULL,
                ip_address TEXT NOT NULL,
                attempted_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
            )
        """)
        conn.execute("CREATE INDEX IF NOT EXISTS auth_attempts_lookup_idx ON auth_login_attempts(email, ip_address, attempted_at)")
        conn.execute("DELETE FROM auth_sessions WHERE expires_at < NOW()")
        conn.execute("DELETE FROM auth_login_attempts WHERE attempted_at < NOW() - INTERVAL '1 day'")
        email = os.getenv("ADMIN_EMAIL", "").strip().lower()
        password = os.getenv("ADMIN_PASSWORD", "")
        if email and password:
            if len(password) < 14:
                raise RuntimeError("ADMIN_PASSWORD must contain at least 14 characters")
            count = conn.execute("SELECT COUNT(*) FROM auth_users").fetchone()[0]
            if count == 0:
                conn.execute(
                    "INSERT INTO auth_users (email, password_hash, role) VALUES (%s, %s, 'admin')",
                    (email, hash_password(password)),
                )
                print("Initial administrator account created.")
            else:
                print("Administrator bootstrap skipped: users already exist.")


@app.on_event("startup")
def startup():
    initialize_database()


class LoginPayload(BaseModel):
    email: str = Field(min_length=3, max_length=254)
    password: str = Field(min_length=1, max_length=1024)


class ChangePasswordPayload(BaseModel):
    current_password: str = Field(min_length=1, max_length=1024)
    new_password: str = Field(min_length=14, max_length=1024)


class CreateUserPayload(BaseModel):
    email: str = Field(min_length=3, max_length=254)
    password: str = Field(min_length=14, max_length=1024)
    role: str = Field(default="user", pattern="^(admin|user)$")


def current_user(request: Request):
    token = request.cookies.get(SESSION_COOKIE)
    if not token:
        raise HTTPException(status_code=401, detail="Autenticación requerida")
    with db() as conn:
        row = conn.execute(
            """SELECT u.id, u.email, u.role FROM auth_sessions s
               JOIN auth_users u ON u.id = s.user_id
               WHERE s.token_hash = %s AND s.expires_at > NOW() AND u.is_active = TRUE""",
            (token_digest(token),),
        ).fetchone()
    if not row:
        raise HTTPException(status_code=401, detail="Sesión no válida o caducada")
    return {"id": row[0], "email": row[1], "role": row[2]}


@app.get("/api/health", tags=["system"])
def health():
    with db() as conn:
        conn.execute("SELECT 1")
    return {"status": "ok", "service": "tasaciones-api", "version": "0.3.0"}


@app.get("/api/auth/verify", include_in_schema=False)
def verify_session(user=Depends(current_user)):
    return Response(status_code=204)


@app.post("/api/auth/login", tags=["authentication"])
def login(payload: LoginPayload, request: Request, response: Response):
    email = payload.email.strip().lower()
    ip = request.client.host if request.client else "unknown"
    failure = None
    token = None
    with db() as conn:
        attempts = conn.execute(
            "SELECT COUNT(*) FROM auth_login_attempts WHERE email=%s AND ip_address=%s AND attempted_at > NOW() - INTERVAL '15 minutes'",
            (email, ip),
        ).fetchone()[0]
        if attempts >= 5:
            failure = HTTPException(status_code=429, detail="Demasiados intentos. Espera 15 minutos.")
        else:
            row = conn.execute(
                "SELECT id, password_hash, is_active FROM auth_users WHERE email=%s", (email,)
            ).fetchone()
            valid = bool(row and row[2] and verify_password(payload.password, row[1]))
            if not valid:
                conn.execute(
                    "INSERT INTO auth_login_attempts (email, ip_address) VALUES (%s, %s)", (email, ip)
                )
                failure = HTTPException(status_code=401, detail="Correo o contraseña incorrectos")
            else:
                conn.execute("DELETE FROM auth_login_attempts WHERE email=%s AND ip_address=%s", (email, ip))
                token = secrets.token_urlsafe(48)
                expires = datetime.now(timezone.utc) + timedelta(hours=SESSION_HOURS)
                conn.execute(
                    "INSERT INTO auth_sessions (user_id, token_hash, expires_at) VALUES (%s, %s, %s)",
                    (row[0], token_digest(token), expires),
                )
    if failure:
        raise failure
    response.set_cookie(
        key=SESSION_COOKIE, value=token, max_age=SESSION_HOURS * 3600,
        httponly=True, secure=True, samesite="strict", path="/",
    )
    return {"ok": True, "email": email}


@app.get("/api/auth/me", tags=["authentication"])
def who_am_i(user=Depends(current_user)):
    return user


@app.post("/api/auth/logout", tags=["authentication"])
def logout(request: Request, response: Response):
    token = request.cookies.get(SESSION_COOKIE)
    if token:
        with db() as conn:
            conn.execute("DELETE FROM auth_sessions WHERE token_hash=%s", (token_digest(token),))
    response.delete_cookie(SESSION_COOKIE, path="/", secure=True, httponly=True, samesite="strict")
    return {"ok": True}


@app.post("/api/auth/change-password", tags=["authentication"])
def change_password(payload: ChangePasswordPayload, user=Depends(current_user)):
    with db() as conn:
        row = conn.execute(
            "SELECT password_hash FROM auth_users WHERE id=%s AND is_active=TRUE",
            (user["id"],),
        ).fetchone()
        if not row or not verify_password(payload.current_password, row[0]):
            raise HTTPException(status_code=400, detail="La contraseña actual no es correcta")
        conn.execute(
            "UPDATE auth_users SET password_hash=%s WHERE id=%s",
            (hash_password(payload.new_password), user["id"]),
        )
        # Revoke all sessions; require a fresh login after changing the password.
        conn.execute("DELETE FROM auth_sessions WHERE user_id=%s", (user["id"],))
    return {"ok": True, "message": "Contraseña actualizada. Inicia sesión de nuevo."}


@app.get("/api", tags=["system"])
def api_info():
    return {"name": "API de Tasaciones", "status": "active", "modules": ["expedientes", "parcelas", "valoraciones", "informes"]}


@app.get("/api/admin/users", tags=["administration"])
def list_users(user=Depends(current_user)):
    if user["role"] != "admin":
        raise HTTPException(status_code=403, detail="Permisos insuficientes")
    with db() as conn:
        rows = conn.execute(
            "SELECT id, email, role, is_active, created_at FROM auth_users ORDER BY id"
        ).fetchall()
    return [{"id": r[0], "email": r[1], "role": r[2], "active": r[3], "created_at": r[4]} for r in rows]


@app.post("/api/admin/users", status_code=201, tags=["administration"])
def create_user(payload: CreateUserPayload, user=Depends(current_user)):
    if user["role"] != "admin":
        raise HTTPException(status_code=403, detail="Permisos insuficientes")
    email = payload.email.strip().lower()
    if "@" not in email or email.startswith("@") or email.endswith("@"):
        raise HTTPException(status_code=422, detail="Correo electrónico no válido")
    try:
        with db() as conn:
            row = conn.execute(
                "INSERT INTO auth_users (email, password_hash, role) VALUES (%s, %s, %s) RETURNING id, email, role",
                (email, hash_password(payload.password), payload.role),
            ).fetchone()
    except psycopg.errors.UniqueViolation:
        raise HTTPException(status_code=409, detail="Ya existe un usuario con ese correo")
    return {"id": row[0], "email": row[1], "role": row[2]}


@app.get("/api/dashboard/summary", tags=["dashboard"])
def dashboard_summary(user=Depends(current_user)):
    return {"expedientes": 0, "parcelas": 0, "valoraciones": 0, "informes": 0}