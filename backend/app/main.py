from contextlib import asynccontextmanager
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.database import Base, SessionLocal, engine, migrate_sqlite_schema
from app.modules import auth, dem_3d, hidrologia, parcelas, precipitacion, reportes, suelos_cultivos
from app.seed import seed_database


@asynccontextmanager
async def lifespan(_: FastAPI):
    Base.metadata.create_all(bind=engine)
    migrate_sqlite_schema()
    db = SessionLocal()
    try:
        seed_database(db)
    finally:
        db.close()
    yield


app = FastAPI(
    title="HidroAgro MVP — Análisis de Escurrimiento Superficial",
    version="0.1.0",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(auth.router)
app.include_router(parcelas.router)
app.include_router(suelos_cultivos.router)
app.include_router(precipitacion.router)
app.include_router(dem_3d.router)
app.include_router(hidrologia.router)
app.include_router(reportes.router)


@app.get("/api/health")
def health():
    return {"status": "ok", "servicio": "hidroagro-backend"}
