import hashlib
import os
import secrets
from datetime import datetime, timedelta, timezone
from typing import List

import jwt
from fastapi import APIRouter, Depends, HTTPException, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from pydantic import BaseModel
from sqlalchemy.orm import Session

from app.database import get_db
from app.models import User

router = APIRouter(prefix="/api/auth", tags=["Auth y Roles"])

SECRET_KEY = os.environ.get("HIDROAGRO_SECRET_KEY", "hidroagro-mvp-dev-secret-key-2026")
ALGORITHM = "HS256"
TOKEN_EXPIRE_HOURS = 12

ROLES_VALIDOS = [
    "Administrador",
    "Técnico agrícola",
    "Analista hidrológico",
    "Productor agrícola",
    "Usuario de consulta",
]

security = HTTPBearer(auto_error=False)


def hash_password(password: str, salt: str | None = None) -> str:
    if salt is None:
        salt = secrets.token_hex(16)
    dk = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt.encode("utf-8"), 100_000)
    return f"{salt}${dk.hex()}"


def verify_password(password: str, stored_hash: str) -> bool:
    try:
        salt, expected_hex = stored_hash.split("$", 1)
    except ValueError:
        return False
    dk = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt.encode("utf-8"), 100_000)
    return secrets.compare_digest(dk.hex(), expected_hex)


def create_access_token(user: User) -> str:
    payload = {
        "sub": user.username,
        "uid": user.id,
        "role": user.role,
        "full_name": user.full_name,
        "exp": datetime.now(timezone.utc) + timedelta(hours=TOKEN_EXPIRE_HOURS),
    }
    return jwt.encode(payload, SECRET_KEY, algorithm=ALGORITHM)


def get_current_user(
    credentials: HTTPAuthorizationCredentials | None = Depends(security),
    db: Session = Depends(get_db),
) -> User:
    if credentials is None or not credentials.credentials:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Autenticación requerida. Inicia sesión para continuar.",
        )
    try:
        payload = jwt.decode(credentials.credentials, SECRET_KEY, algorithms=[ALGORITHM])
        username = payload.get("sub")
    except jwt.PyJWTError:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Token inválido o expirado.",
        )
    user = db.query(User).filter(User.username == username).first()
    if not user:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Usuario no encontrado.")
    return user


def require_roles(allowed_roles: List[str]):
    def role_checker(current_user: User = Depends(get_current_user)) -> User:
        if current_user.role not in allowed_roles:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail=f"Acceso denegado para el rol '{current_user.role}'. Se requiere: {', '.join(allowed_roles)}.",
            )
        return current_user

    return role_checker


class LoginRequest(BaseModel):
    username: str
    password: str


class UserOut(BaseModel):
    id: int
    username: str
    full_name: str
    role: str


class LoginResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    user: UserOut


@router.post("/login", response_model=LoginResponse)
def login(body: LoginRequest, db: Session = Depends(get_db)):
    user = db.query(User).filter(User.username == body.username.strip()).first()
    if not user or not verify_password(body.password, user.password_hash):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Usuario o contraseña incorrectos.",
        )
    token = create_access_token(user)
    return LoginResponse(
        access_token=token,
        user=UserOut(id=user.id, username=user.username, full_name=user.full_name, role=user.role),
    )


@router.get("/me", response_model=UserOut)
def get_me(current_user: User = Depends(get_current_user)):
    return UserOut(
        id=current_user.id,
        username=current_user.username,
        full_name=current_user.full_name,
        role=current_user.role,
    )


@router.get("/roles")
def list_roles(db: Session = Depends(get_db)):
    users = db.query(User).all()
    return {
        "roles": ROLES_VALIDOS,
        "demo_users": [
            {"username": u.username, "full_name": u.full_name, "role": u.role}
            for u in users
        ],
    }


class RoleUpdateRequest(BaseModel):
    role: str


@router.get("/users", response_model=List[UserOut])
def list_users(
    db: Session = Depends(get_db),
    _: User = Depends(require_roles(["Administrador"])),
):
    users = db.query(User).order_by(User.id.asc()).all()
    return [UserOut(id=u.id, username=u.username, full_name=u.full_name, role=u.role) for u in users]


@router.patch("/users/{user_id}/role", response_model=UserOut)
def update_user_role(
    user_id: int,
    body: RoleUpdateRequest,
    db: Session = Depends(get_db),
    _: User = Depends(require_roles(["Administrador"])),
):
    if body.role not in ROLES_VALIDOS:
        raise HTTPException(status_code=400, detail=f"Rol inválido. Opciones: {', '.join(ROLES_VALIDOS)}")
    user = db.query(User).filter(User.id == user_id).first()
    if not user:
        raise HTTPException(status_code=404, detail="Usuario no encontrado.")
    user.role = body.role
    db.commit()
    db.refresh(user)
    return UserOut(id=user.id, username=user.username, full_name=user.full_name, role=user.role)
