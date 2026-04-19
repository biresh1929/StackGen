import { ValidatedSpec } from '../../validator/types';
import { FileOutput } from '../../utils/file-writer';

export function generateAuth(spec: ValidatedSpec): FileOutput[] {
  const files: FileOutput[] = [
    { filePath: 'app/core/__init__.py', content: '' },
    { filePath: 'app/core/config.py', content: generateConfig() },
    { filePath: 'app/core/security.py', content: generateSecurity() },
    { filePath: 'app/core/dependencies.py', content: generateDependencies() },
    { filePath: 'app/routers/auth.py', content: generateAuthRouter() },
  ];

  // Only generate user.py here if User is NOT in spec entities.
  // When User IS in spec, the database generator creates app/models/user.py
  // with proper SQLAlchemy relationships — we don't want to overwrite it.
  const hasUserEntity = spec.entities.some(e => e.name.toLowerCase() === 'user');
  if (!hasUserEntity) {
    files.push({ filePath: 'app/models/user.py', content: generateUserModel() });
  }

  return files;
}

function generateUserModel(): string {
  return `from sqlalchemy import Column, String, DateTime
from sqlalchemy.dialects.postgresql import UUID
from app.models.base import Base
import uuid
import datetime


class User(Base):
    __tablename__ = 'users'

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4, nullable=False)
    created_at = Column(DateTime, nullable=False, default=datetime.datetime.utcnow)
    updated_at = Column(DateTime, nullable=False, default=datetime.datetime.utcnow, onupdate=datetime.datetime.utcnow)
    email = Column(String, unique=True, nullable=False)
    password_hash = Column(String, nullable=False)
`;
}

function generateConfig(): string {
  return `from pydantic_settings import BaseSettings


class Settings(BaseSettings):
    secret_key: str
    algorithm: str = 'HS256'
    access_token_expire_minutes: int = 30
    refresh_token_expire_days: int = 7
    database_url: str

    class Config:
        env_file = '.env'


settings = Settings()
`;
}

function generateSecurity(): string {
  return `from jose import JWTError, jwt
from passlib.context import CryptContext
from datetime import datetime, timedelta
from app.core.config import settings

pwd_context = CryptContext(schemes=['bcrypt'], deprecated='auto')


def hash_password(password: str) -> str:
    return pwd_context.hash(password)


def verify_password(plain: str, hashed: str) -> bool:
    return pwd_context.verify(plain, hashed)


def create_access_token(data: dict) -> str:
    expire = datetime.utcnow() + timedelta(minutes=settings.access_token_expire_minutes)
    return jwt.encode(
        {**data, 'exp': expire, 'type': 'access'},
        settings.secret_key,
        algorithm=settings.algorithm
    )


def create_refresh_token(data: dict) -> str:
    expire = datetime.utcnow() + timedelta(days=settings.refresh_token_expire_days)
    return jwt.encode(
        {**data, 'exp': expire, 'type': 'refresh'},
        settings.secret_key,
        algorithm=settings.algorithm
    )


def verify_token(token: str) -> dict | None:
    try:
        return jwt.decode(token, settings.secret_key, algorithms=[settings.algorithm])
    except JWTError:
        return None
`;
}

function generateDependencies(): string {
  return `from fastapi import Depends, HTTPException, status
from fastapi.security import HTTPBearer, HTTPAuthorizationCredentials
from sqlalchemy.orm import Session
from app.database import get_db
from app.core.security import verify_token
from app.models.user import User

bearer = HTTPBearer()


def get_current_user(
    credentials: HTTPAuthorizationCredentials = Depends(bearer),
    db: Session = Depends(get_db)
) -> User:
    token = credentials.credentials
    payload = verify_token(token)
    if not payload or payload.get('type') != 'access':
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail='Invalid or expired token'
        )
    user = db.query(User).filter(User.id == payload.get('sub')).first()
    if not user:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail='Invalid or expired token'
        )
    return user
`;
}

function generateAuthRouter(): string {
  return `from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, EmailStr
from sqlalchemy.orm import Session
from app.database import get_db
from app.models.user import User
from app.core.security import hash_password, verify_password, create_access_token, create_refresh_token, verify_token
from app.core.dependencies import get_current_user

router = APIRouter()

INVALID_CREDENTIALS = 'Invalid credentials'


class RegisterRequest(BaseModel):
    email: EmailStr
    password: str


class LoginRequest(BaseModel):
    email: EmailStr
    password: str


class RefreshRequest(BaseModel):
    refresh_token: str


class TokenResponse(BaseModel):
    access_token: str
    refresh_token: str
    token_type: str = 'bearer'


@router.post('/register', status_code=201)
def register(data: RegisterRequest, db: Session = Depends(get_db)):
    existing = db.query(User).filter(User.email == data.email).first()
    if existing:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail='Email already registered')
    user = User(
        email=data.email,
        password_hash=hash_password(data.password)
    )
    db.add(user)
    db.commit()
    db.refresh(user)
    return {
        'user': {'id': str(user.id), 'email': user.email},
        'access_token': create_access_token({'sub': str(user.id)}),
        'refresh_token': create_refresh_token({'sub': str(user.id)}),
        'token_type': 'bearer'
    }


@router.post('/login', response_model=TokenResponse)
def login(data: LoginRequest, db: Session = Depends(get_db)):
    user = db.query(User).filter(User.email == data.email).first()
    if not user or not verify_password(data.password, user.password_hash):
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail=INVALID_CREDENTIALS)
    return {
        'access_token': create_access_token({'sub': str(user.id)}),
        'refresh_token': create_refresh_token({'sub': str(user.id)}),
        'token_type': 'bearer'
    }


@router.post('/refresh', response_model=TokenResponse)
def refresh(data: RefreshRequest):
    payload = verify_token(data.refresh_token)
    if not payload or payload.get('type') != 'refresh':
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail=INVALID_CREDENTIALS)
    sub = payload.get('sub')
    return {
        'access_token': create_access_token({'sub': sub}),
        'refresh_token': create_refresh_token({'sub': sub}),
        'token_type': 'bearer'
    }


@router.get('/me')
def me(current_user: User = Depends(get_current_user)):
    return {
        'id': str(current_user.id),
        'email': current_user.email,
        'created_at': current_user.created_at.isoformat() if current_user.created_at else None,
    }
`;
}
