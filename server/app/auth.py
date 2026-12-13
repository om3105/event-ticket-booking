"""Registration, login, and bearer-token authorization."""

from datetime import datetime, timedelta, timezone
import re
import sqlite3
from uuid import uuid4

from fastapi import APIRouter, Depends, HTTPException, Request, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
import jwt
from jwt.exceptions import InvalidTokenError
from pydantic import BaseModel, ConfigDict, Field, field_validator
from pwdlib import PasswordHash

from app.database import get_connection


router = APIRouter(prefix="/api/auth", tags=["auth"])
bearer_scheme = HTTPBearer(auto_error=False)
password_hash = PasswordHash.recommended()
_DUMMY_HASH = password_hash.hash("not-the-user-password")
_EMAIL_PATTERN = re.compile(r"[^@\s]+@[^@\s]+\.[^@\s]+")
_TOKEN_LIFETIME = timedelta(hours=1)


def _normalize_email(value: str) -> str:
    email = value.strip().lower()
    if len(email) > 254 or _EMAIL_PATTERN.fullmatch(email) is None:
        raise ValueError("Enter a valid email address")
    return email


class RegisterRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    email: str
    password: str = Field(min_length=8, max_length=128)

    @field_validator("email")
    @classmethod
    def validate_email(cls, value: str) -> str:
        return _normalize_email(value)


class LoginRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    email: str
    password: str

    @field_validator("email")
    @classmethod
    def validate_email(cls, value: str) -> str:
        return _normalize_email(value)


class UserResponse(BaseModel):
    id: str
    email: str
    role: str


class TokenResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"


@router.post(
    "/register",
    status_code=status.HTTP_201_CREATED,
    response_model=UserResponse,
)
def register(
    request: RegisterRequest,
    connection: sqlite3.Connection = Depends(get_connection),
) -> UserResponse:
    user_id = str(uuid4())
    created_at = datetime.now(timezone.utc).isoformat(timespec="seconds")
    try:
        connection.execute(
            """
            INSERT INTO users (id, email, password_hash, role, created_at)
            VALUES (?, ?, ?, 'user', ?)
            """,
            (
                user_id,
                request.email,
                password_hash.hash(request.password),
                created_at,
            ),
        )
    except sqlite3.IntegrityError as exc:
        if "users.email" in str(exc):
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="Email is already registered",
            ) from exc
        raise
    return UserResponse(id=user_id, email=request.email, role="user")


@router.post("/login", response_model=TokenResponse)
def login(
    credentials: LoginRequest,
    request: Request,
    connection: sqlite3.Connection = Depends(get_connection),
) -> TokenResponse:
    user = connection.execute(
        "SELECT id, password_hash FROM users WHERE email = ?",
        (credentials.email,),
    ).fetchone()
    stored_hash = user["password_hash"] if user is not None else _DUMMY_HASH
    valid_password = password_hash.verify(credentials.password, stored_hash)
    if user is None or not valid_password:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid email or password",
            headers={"WWW-Authenticate": "Bearer"},
        )

    expires_at = datetime.now(timezone.utc) + _TOKEN_LIFETIME
    token = jwt.encode(
        {"sub": user["id"], "exp": expires_at},
        request.app.state.jwt_secret,
        algorithm="HS256",
    )
    return TokenResponse(access_token=token)


def get_current_user(
    request: Request,
    credentials: HTTPAuthorizationCredentials | None = Depends(bearer_scheme),
    connection: sqlite3.Connection = Depends(get_connection),
) -> dict[str, str]:
    unauthorized = HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail="Invalid or missing access token",
        headers={"WWW-Authenticate": "Bearer"},
    )
    if credentials is None:
        raise unauthorized
    try:
        claims = jwt.decode(
            credentials.credentials,
            request.app.state.jwt_secret,
            algorithms=["HS256"],
        )
    except InvalidTokenError as exc:
        raise unauthorized from exc
    user_id = claims.get("sub")
    if not isinstance(user_id, str):
        raise unauthorized
    user = connection.execute(
        "SELECT id, email, role FROM users WHERE id = ?",
        (user_id,),
    ).fetchone()
    if user is None:
        raise unauthorized
    return {"id": user["id"], "email": user["email"], "role": user["role"]}


@router.get("/me", response_model=UserResponse)
def me(user: dict[str, str] = Depends(get_current_user)) -> UserResponse:
    return UserResponse(**user)


def require_admin(
    user: dict[str, str] = Depends(get_current_user),
) -> dict[str, str]:
    if user["role"] != "admin":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Admin access required",
        )
    return user
