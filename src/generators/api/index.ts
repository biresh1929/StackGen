import { ValidatedSpec, ValidatedEntity, ValidatedField } from '../../validator/types';
import { FileOutput } from '../../utils/file-writer';
import {
  toSnakeCase, tableNameFor, fieldToColumn, pydanticType, pythonType
} from '../shared';

export function generateApi(spec: ValidatedSpec): FileOutput[] {
  const files: FileOutput[] = [];

  // app/database.py
  files.push({ filePath: 'app/database.py', content: generateDatabase() });

  // app/schemas/__init__.py
  files.push({ filePath: 'app/schemas/__init__.py', content: '' });

  // app/routers/__init__.py
  files.push({ filePath: 'app/routers/__init__.py', content: '' });

  // Per-entity schemas and routers
  for (const entity of spec.entities) {
    files.push({
      filePath: `app/schemas/${toSnakeCase(entity.name)}.py`,
      content: generateSchemas(entity)
    });
    files.push({
      filePath: `app/routers/${toSnakeCase(entity.name)}.py`,
      content: generateRouter(entity, spec)
    });
  }

  // app/main.py
  files.push({ filePath: 'app/main.py', content: generateMain(spec) });

  // requirements.txt
  files.push({ filePath: 'requirements.txt', content: generateRequirements() });

  return files;
}

// ── database.py ───────────────────────────────────────────────────────────────

function generateDatabase(): string {
  return `from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
import os

DATABASE_URL = os.environ['DATABASE_URL']

engine = create_engine(DATABASE_URL)
SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)


def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()
`;
}

// ── Schemas ───────────────────────────────────────────────────────────────────

function generateSchemas(entity: ValidatedEntity): string {
  const customFields = entity.fields.filter(
    f => !['id', 'createdAt', 'updatedAt'].includes(f.name)
  );

  const needsDatetime = true; // Response always has createdAt/updatedAt
  const needsUuid = true;     // Response always has id

  const lines: string[] = [
    `from pydantic import BaseModel, ConfigDict`,
    `from typing import Optional`,
    `import uuid`,
    `from datetime import datetime`,
    ``,
    ``
  ];

  // Base schema
  lines.push(`class ${entity.name}Base(BaseModel):`);
  if (customFields.length === 0) {
    lines.push(`    pass`);
  } else {
    for (const field of customFields) {
      const pyType = pydanticType(field);
      const optional = field.nullable ? `Optional[${pyType}] = None` : pyType;
      lines.push(`    ${fieldToColumn(field.name)}: ${optional}`);
    }
  }
  lines.push('');
  lines.push('');

  // Create schema
  lines.push(`class ${entity.name}Create(${entity.name}Base):`);
  lines.push(`    pass`);
  lines.push('');
  lines.push('');

  // Update schema — all optional
  lines.push(`class ${entity.name}Update(BaseModel):`);
  if (customFields.length === 0) {
    lines.push(`    pass`);
  } else {
    for (const field of customFields) {
      const pyType = pydanticType(field);
      lines.push(`    ${fieldToColumn(field.name)}: Optional[${pyType}] = None`);
    }
  }
  lines.push('');
  lines.push('');

  // Response schema
  lines.push(`class ${entity.name}Response(${entity.name}Base):`);
  lines.push(`    id: uuid.UUID`);
  lines.push(`    created_at: datetime`);
  lines.push(`    updated_at: datetime`);
  lines.push(`    model_config = ConfigDict(from_attributes=True)`);
  lines.push('');

  return lines.join('\n');
}

// ── Router ────────────────────────────────────────────────────────────────────

function generateRouter(entity: ValidatedEntity, spec: ValidatedSpec): string {
  const snakeName = toSnakeCase(entity.name);
  const tableName = tableNameFor(entity.name);
  const customFields = entity.fields.filter(
    f => !['id', 'createdAt', 'updatedAt'].includes(f.name)
  );

  const filterParams = customFields.map(f => {
    const col = fieldToColumn(f.name);
    const pyType = pythonType(f);
    return `    ${col}: Optional[${pyType}] = Query(None)`;
  }).join(',\n');

  const filterClauses = customFields.map(f => {
    const col = fieldToColumn(f.name);
    return `        if ${col} is not None:\n            query = query.filter(${entity.name}.${col} == ${col})`;
  }).join('\n');

  const createFields = customFields.map(f => {
    const col = fieldToColumn(f.name);
    return `        ${col}=data.${col}`;
  }).join(',\n');

  const updateFields = customFields.map(f => {
    const col = fieldToColumn(f.name);
    return `        if data.${col} is not None:\n            item.${col} = data.${col}`;
  }).join('\n');

  // Collect all python types needed
  const needsStr = customFields.some(f => ['string', 'text', 'enum'].includes(f.type));
  const needsInt = customFields.some(f => f.type === 'integer');
  const needsFloat = customFields.some(f => f.type === 'float');
  const needsBool = customFields.some(f => f.type === 'boolean');
  const needsDt = customFields.some(f => f.type === 'datetime');
  const needsUuidField = customFields.some(f => f.type === 'uuid');
  void needsStr; void needsInt; void needsFloat; void needsBool; void needsDt; void needsUuidField;

  return `import math
import uuid
from datetime import datetime
from typing import Optional
from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.orm import Session
from app.database import get_db
from app.models.${snakeName} import ${entity.name}
from app.schemas.${snakeName} import ${entity.name}Create, ${entity.name}Update, ${entity.name}Response
from app.core.dependencies import get_current_user

router = APIRouter()


@router.get('/', response_model=dict)
def list_${tableName}(
    page: int = Query(1, ge=1),
    limit: int = Query(20, ge=1, le=100),
${filterParams ? filterParams + ',\n' : ''}    db: Session = Depends(get_db),
    current_user=Depends(get_current_user)
):
    try:
        query = db.query(${entity.name})
${filterClauses}
        total = query.count()
        items = query.offset((page - 1) * limit).limit(limit).all()
        return {
            'items': [${entity.name}Response.model_validate(i).model_dump() for i in items],
            'total': total,
            'page': page,
            'pages': math.ceil(total / limit) if total > 0 else 0
        }
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))


@router.get('/{item_id}', response_model=${entity.name}Response)
def get_${snakeName}(item_id: uuid.UUID, db: Session = Depends(get_db), current_user=Depends(get_current_user)):
    item = db.query(${entity.name}).filter(${entity.name}.id == item_id).first()
    if not item:
        raise HTTPException(status_code=404, detail='${entity.name} not found')
    return item


@router.post('/', response_model=${entity.name}Response, status_code=201)
def create_${snakeName}(data: ${entity.name}Create, db: Session = Depends(get_db), current_user=Depends(get_current_user)):
    try:
        item = ${entity.name}(
${createFields}
        )
        db.add(item)
        db.commit()
        db.refresh(item)
        return item
    except Exception as e:
        db.rollback()
        raise HTTPException(status_code=500, detail=str(e))


@router.put('/{item_id}', response_model=${entity.name}Response)
def update_${snakeName}(item_id: uuid.UUID, data: ${entity.name}Update, db: Session = Depends(get_db), current_user=Depends(get_current_user)):
    item = db.query(${entity.name}).filter(${entity.name}.id == item_id).first()
    if not item:
        raise HTTPException(status_code=404, detail='${entity.name} not found')
    try:
${updateFields}
        db.commit()
        db.refresh(item)
        return item
    except Exception as e:
        db.rollback()
        raise HTTPException(status_code=500, detail=str(e))


@router.delete('/{item_id}', status_code=204)
def delete_${snakeName}(item_id: uuid.UUID, db: Session = Depends(get_db), current_user=Depends(get_current_user)):
    item = db.query(${entity.name}).filter(${entity.name}.id == item_id).first()
    if not item:
        raise HTTPException(status_code=404, detail='${entity.name} not found')
    db.delete(item)
    db.commit()
`;
}

// ── main.py ───────────────────────────────────────────────────────────────────

function generateMain(spec: ValidatedSpec): string {
  const routerImports = spec.entities.map(e => {
    const snakeName = toSnakeCase(e.name);
    const routerVar = snakeName.replace(/_+$/, '') + '_router';
    return `from app.routers.${snakeName} import router as ${routerVar}`;
  }).join('\n');

  const routerInclusions = spec.entities.map(e => {
    const snakeName = toSnakeCase(e.name);
    const routerVar = snakeName.replace(/_+$/, '') + '_router';
    const path = tableNameFor(e.name);
    return `app.include_router(${routerVar}, prefix='/${path}', tags=['${e.name}'])`;
  }).join('\n');

  return `from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from app.routers.auth import router as auth_router
${routerImports}

app = FastAPI(
    title='${spec.projectName}',
    version='1.0.0',
    description='Generated by StackGen'
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=['*'],
    allow_credentials=True,
    allow_methods=['*'],
    allow_headers=['*'],
)

app.include_router(auth_router, prefix='/auth', tags=['auth'])
${routerInclusions}


@app.get('/health')
def health():
    return {'status': 'ok'}
`;
}

// ── requirements.txt ──────────────────────────────────────────────────────────

function generateRequirements(): string {
  return `fastapi==0.109.0
uvicorn[standard]==0.27.0
sqlalchemy==2.0.25
alembic==1.13.1
psycopg2-binary==2.9.9
python-jose[cryptography]==3.3.0
passlib[bcrypt]==1.7.4
bcrypt==4.0.1
python-multipart==0.0.6
pydantic[email]==2.5.3
pydantic-settings==2.1.0
email-validator==2.1.0
`;
}
