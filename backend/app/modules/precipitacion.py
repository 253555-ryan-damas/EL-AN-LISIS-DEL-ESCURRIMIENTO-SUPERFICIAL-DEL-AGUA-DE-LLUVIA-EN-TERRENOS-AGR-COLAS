import csv
import io
from typing import List, Optional

import openpyxl
from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile, status
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.database import get_db
from app.models import EventoPrecipitacion, Parcela, User
from app.modules.auth import ROLES_VALIDOS, require_roles

router = APIRouter(prefix="/api/precipitacion", tags=["Precipitación"])

WRITE_ROLES = ["Administrador", "Técnico agrícola"]


class PrecipitacionCreate(BaseModel):
    parcela_id: int
    nombre_evento: str = Field(..., min_length=2, max_length=150)
    fecha: str = Field(..., min_length=4, max_length=30)
    precipitacion_mm: float = Field(..., gt=0, le=1000)
    duracion_horas: float = Field(..., gt=0, le=168)
    intensidad_mm_h: Optional[float] = Field(default=None, gt=0, le=500)
    estacion_nombre: str = Field("Estación Base Parcela", min_length=2, max_length=120)
    estacion_ubicacion: str = Field("Sitio experimental", min_length=2, max_length=150)


class PrecipitacionOut(BaseModel):
    id: int
    parcela_id: int
    nombre_evento: str
    fecha: str
    precipitacion_mm: float
    intensidad_mm_h: float
    duracion_horas: float
    estacion_nombre: str
    estacion_ubicacion: str
    es_medido: bool


def _to_out(r: EventoPrecipitacion) -> PrecipitacionOut:
    return PrecipitacionOut(
        id=r.id,
        parcela_id=r.parcela_id,
        nombre_evento=r.nombre_evento,
        fecha=r.fecha,
        precipitacion_mm=r.precipitacion_mm,
        intensidad_mm_h=r.intensidad_mm_h,
        duracion_horas=r.duracion_horas,
        estacion_nombre=r.estacion_nombre or "Estación Base Parcela",
        estacion_ubicacion=r.estacion_ubicacion or "Sitio experimental",
        es_medido=r.es_medido,
    )


@router.get("", response_model=List[PrecipitacionOut])
def listar_eventos(
    parcela_id: Optional[int] = None,
    dia: Optional[str] = None,
    mes: Optional[str] = None,
    anio: Optional[str] = None,
    db: Session = Depends(get_db),
    _: User = Depends(require_roles(ROLES_VALIDOS)),
):
    q = db.query(EventoPrecipitacion)
    if parcela_id is not None:
        q = q.filter(EventoPrecipitacion.parcela_id == parcela_id)
    if dia:
        q = q.filter(EventoPrecipitacion.fecha == dia.strip())
    elif mes:
        q = q.filter(EventoPrecipitacion.fecha.startswith(mes.strip()))
    elif anio:
        q = q.filter(EventoPrecipitacion.fecha.startswith(anio.strip()))

    rows = q.order_by(EventoPrecipitacion.fecha.desc(), EventoPrecipitacion.id.desc()).all()
    return [_to_out(r) for r in rows]


@router.post("", response_model=PrecipitacionOut, status_code=status.HTTP_201_CREATED)
def crear_evento(
    body: PrecipitacionCreate,
    db: Session = Depends(get_db),
    _: User = Depends(require_roles(WRITE_ROLES)),
):
    parcela = db.query(Parcela).filter(Parcela.id == body.parcela_id).first()
    if not parcela:
        raise HTTPException(status_code=404, detail="La parcela especificada no existe.")

    intensidad = (
        round(body.intensidad_mm_h, 2)
        if body.intensidad_mm_h is not None
        else round(body.precipitacion_mm / body.duracion_horas, 2)
    )

    ev = EventoPrecipitacion(
        parcela_id=body.parcela_id,
        nombre_evento=body.nombre_evento.strip(),
        fecha=body.fecha.strip(),
        precipitacion_mm=round(body.precipitacion_mm, 2),
        intensidad_mm_h=intensidad,
        duracion_horas=round(body.duracion_horas, 2),
        estacion_nombre=body.estacion_nombre.strip(),
        estacion_ubicacion=body.estacion_ubicacion.strip(),
        es_medido=True,
    )
    db.add(ev)
    db.commit()
    db.refresh(ev)
    return _to_out(ev)


@router.post("/import", response_model=List[PrecipitacionOut], status_code=status.HTTP_201_CREATED)
async def importar_eventos(
    parcela_id: int = Form(...),
    archivo: UploadFile = File(...),
    db: Session = Depends(get_db),
    _: User = Depends(require_roles(WRITE_ROLES)),
):
    parcela = db.query(Parcela).filter(Parcela.id == parcela_id).first()
    if not parcela:
        raise HTTPException(status_code=404, detail="La parcela especificada no existe.")

    raw = await archivo.read()
    filename = (archivo.filename or "").lower()
    registros_raw = []

    try:
        if filename.endswith(".xlsx"):
            wb = openpyxl.load_workbook(io.BytesIO(raw), data_only=True)
            ws = wb.active
            rows = list(ws.iter_rows(values_only=True))
            if len(rows) < 2:
                raise ValueError("El archivo Excel no contiene filas de datos.")
            headers = [str(h).strip().lower() if h is not None else "" for h in rows[0]]
            for row in rows[1:]:
                if all(v is None for v in row):
                    continue
                registros_raw.append(dict(zip(headers, row)))
        else:
            text = raw.decode("utf-8-sig")
            reader = csv.DictReader(io.StringIO(text))
            for row in reader:
                registros_raw.append({k.strip().lower(): v for k, v in row.items() if k})
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"No se pudo leer el archivo CSV/Excel: {exc}")

    creados = []
    for item in registros_raw:
        try:
            nombre = str(item.get("nombre_evento") or item.get("evento") or "Evento importado").strip()
            fecha = str(item.get("fecha") or "2026-09-01").strip()[:10]
            p_mm = float(item.get("precipitacion_mm") or item.get("mm"))
            dur_h = float(item.get("duracion_horas") or item.get("duracion") or 1.0)
            int_val = item.get("intensidad_mm_h") or item.get("intensidad")
            intensidad = round(float(int_val), 2) if int_val not in (None, "") else round(p_mm / max(dur_h, 0.1), 2)
            est_nom = str(item.get("estacion_nombre") or item.get("estacion") or "Estación importada").strip()
            est_ubi = str(item.get("estacion_ubicacion") or item.get("ubicacion") or "Sitio experimental").strip()

            ev = EventoPrecipitacion(
                parcela_id=parcela_id,
                nombre_evento=nombre,
                fecha=fecha,
                precipitacion_mm=round(p_mm, 2),
                intensidad_mm_h=intensidad,
                duracion_horas=round(dur_h, 2),
                estacion_nombre=est_nom,
                estacion_ubicacion=est_ubi,
                es_medido=True,
            )
            db.add(ev)
            creados.append(ev)
        except Exception:
            continue

    if not creados:
        raise HTTPException(
            status_code=400,
            detail="No se encontraron filas válidas. Columnas esperadas: nombre_evento, fecha, precipitacion_mm, duracion_horas.",
        )

    db.commit()
    for ev in creados:
        db.refresh(ev)
    return [_to_out(ev) for ev in creados]
