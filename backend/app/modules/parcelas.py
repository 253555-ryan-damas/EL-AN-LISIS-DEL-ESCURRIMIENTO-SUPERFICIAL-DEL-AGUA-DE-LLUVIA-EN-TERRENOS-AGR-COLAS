import json
import math
from typing import List

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.database import get_db
from app.models import Parcela, User
from app.modules.auth import ROLES_VALIDOS, get_current_user, require_roles

router = APIRouter(prefix="/api/parcelas", tags=["Parcelas 2D"])

WRITE_ROLES = ["Administrador", "Técnico agrícola"]
DELETE_ROLES = ["Administrador"]


def calcular_area_y_centroide(coords: List[List[float]]) -> tuple[float, float, float, float]:
    """
    Calcula el área aproximada (m² y ha) de un polígono [lat, lng] usando proyección equirectangular
    local centrada en el centroide y la fórmula del cordón (Shoelace).
    """
    if len(coords) < 3:
        raise ValueError("Un polígono requiere al menos 3 vértices.")

    for idx, pt in enumerate(coords, start=1):
        if len(pt) != 2:
            raise ValueError(f"El vértice {idx} debe tener [latitud, longitud].")
        lat, lng = float(pt[0]), float(pt[1])
        if not (-90.0 <= lat <= 90.0):
            raise ValueError(f"Latitud fuera de rango [-90, 90] en vértice {idx}: {lat}")
        if not (-180.0 <= lng <= 180.0):
            raise ValueError(f"Longitud fuera de rango [-180, 180] en vértice {idx}: {lng}")

    lats = [p[0] for p in coords]
    lngs = [p[1] for p in coords]
    lat0 = sum(lats) / len(lats)
    lng0 = sum(lngs) / len(lngs)

    m_per_deg_lat = 111132.92 - 559.82 * math.cos(2 * math.radians(lat0))
    m_per_deg_lng = 111412.84 * math.cos(math.radians(lat0))

    xy = [((lng - lng0) * m_per_deg_lng, (lat - lat0) * m_per_deg_lat) for lat, lng in coords]

    area2 = 0.0
    n = len(xy)
    for i in range(n):
        x1, y1 = xy[i]
        x2, y2 = xy[(i + 1) % n]
        area2 += x1 * y2 - x2 * y1

    area_m2 = abs(area2) / 2.0
    area_ha = area_m2 / 10000.0
    return round(area_m2, 2), round(area_ha, 4), round(lat0, 6), round(lng0, 6)


class ParcelaCreate(BaseModel):
    nombre: str = Field(..., min_length=2, max_length=150)
    descripcion: str = ""
    coordenadas: List[List[float]] = Field(..., min_length=3)


class ParcelaOut(BaseModel):
    id: int
    nombre: str
    descripcion: str
    coordenadas: List[List[float]]
    area_m2: float
    area_ha: float
    centroide_lat: float
    centroide_lng: float


def _to_out(p: Parcela) -> ParcelaOut:
    return ParcelaOut(
        id=p.id,
        nombre=p.nombre,
        descripcion=p.descripcion or "",
        coordenadas=json.loads(p.coordenadas_json),
        area_m2=p.area_m2,
        area_ha=p.area_ha,
        centroide_lat=p.centroide_lat,
        centroide_lng=p.centroide_lng,
    )


@router.get("", response_model=List[ParcelaOut])
def listar_parcelas(
    db: Session = Depends(get_db),
    _: User = Depends(require_roles(ROLES_VALIDOS)),
):
    parcelas = db.query(Parcela).order_by(Parcela.id.asc()).all()
    return [_to_out(p) for p in parcelas]


@router.post("", response_model=ParcelaOut, status_code=status.HTTP_201_CREATED)
def crear_parcela(
    body: ParcelaCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_roles(WRITE_ROLES)),
):
    try:
        area_m2, area_ha, lat0, lng0 = calcular_area_y_centroide(body.coordenadas)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))

    parcela = Parcela(
        nombre=body.nombre.strip(),
        descripcion=body.descripcion.strip(),
        coordenadas_json=json.dumps(body.coordenadas),
        area_m2=area_m2,
        area_ha=area_ha,
        centroide_lat=lat0,
        centroide_lng=lng0,
        owner_id=current_user.id,
    )
    db.add(parcela)
    db.commit()
    db.refresh(parcela)
    return _to_out(parcela)


@router.put("/{parcela_id}", response_model=ParcelaOut)
def actualizar_parcela(
    parcela_id: int,
    body: ParcelaCreate,
    db: Session = Depends(get_db),
    _: User = Depends(require_roles(WRITE_ROLES)),
):
    parcela = db.query(Parcela).filter(Parcela.id == parcela_id).first()
    if not parcela:
        raise HTTPException(status_code=404, detail="Parcela no encontrada.")
    try:
        area_m2, area_ha, lat0, lng0 = calcular_area_y_centroide(body.coordenadas)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))

    parcela.nombre = body.nombre.strip()
    parcela.descripcion = body.descripcion.strip()
    parcela.coordenadas_json = json.dumps(body.coordenadas)
    parcela.area_m2 = area_m2
    parcela.area_ha = area_ha
    parcela.centroide_lat = lat0
    parcela.centroide_lng = lng0
    db.commit()
    db.refresh(parcela)
    return _to_out(parcela)


@router.delete("/{parcela_id}", status_code=status.HTTP_204_NO_CONTENT)
def eliminar_parcela(
    parcela_id: int,
    db: Session = Depends(get_db),
    _: User = Depends(require_roles(DELETE_ROLES)),
):
    parcela = db.query(Parcela).filter(Parcela.id == parcela_id).first()
    if not parcela:
        raise HTTPException(status_code=404, detail="Parcela no encontrada.")
    db.delete(parcela)
    db.commit()
