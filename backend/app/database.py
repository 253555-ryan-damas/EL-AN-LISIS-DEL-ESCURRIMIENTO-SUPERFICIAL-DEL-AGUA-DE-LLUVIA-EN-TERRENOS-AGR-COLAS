from sqlalchemy import create_engine
from sqlalchemy.orm import declarative_base, sessionmaker

SQLALCHEMY_DATABASE_URL = "sqlite:///./hidroagro.db"

engine = create_engine(
    SQLALCHEMY_DATABASE_URL, connect_args={"check_same_thread": False}
)
SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)
Base = declarative_base()


def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()


def migrate_sqlite_schema():
    """Agrega columnas nuevas si la base SQLite ya existía de una versión previa."""
    migrations = [
        ("suelos_cultivos", "permeabilidad", "VARCHAR(20) DEFAULT 'media'"),
        ("suelos_cultivos", "tipo_cultivo", "VARCHAR(100) DEFAULT 'Maíz'"),
        ("suelos_cultivos", "condicion_superficie", "VARCHAR(50) DEFAULT 'vegetación'"),
        ("suelos_cultivos", "practica_agricola", "VARCHAR(60) DEFAULT 'labranza convencional'"),
        ("eventos_precipitacion", "estacion_nombre", "VARCHAR(120) DEFAULT 'Estación Base Parcela'"),
        ("eventos_precipitacion", "estacion_ubicacion", "VARCHAR(150) DEFAULT 'Sitio experimental'"),
    ]
    with engine.begin() as conn:
        for table, col, col_def in migrations:
            rows = conn.exec_driver_sql(f"PRAGMA table_info({table})").fetchall()
            existing = {r[1] for r in rows}
            if col not in existing:
                conn.exec_driver_sql(f"ALTER TABLE {table} ADD COLUMN {col} {col_def}")
