from typing import List, Optional

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.database import get_db
from app.models import Parcela, SueloCultivo, User
from app.modules.auth import ROLES_VALIDOS, require_roles

router = APIRouter(prefix="/api/suelos-cultivos", tags=["Suelos y Cultivos"])

WRITE_ROLES = ["Administrador", "Técnico agrícola"]

TEXTURA_A_GRUPO = {
    "arenoso": "A",
    "franco": "B",
    "limoso": "C",
    "arcilloso": "D",
}

COBERTURAS_DISPONIBLES = [
    "Cultivo en hilera (maíz/sorgo)",
    "Granos pequeños (trigo/cebada)",
    "Leguminosas / alfalfa",
    "Pastizal agrícola",
    "Suelo desnudo / barbecho",
    "Frutales / huerta",
]


class SueloCultivoCreate(BaseModel):
    parcela_id: int
    textura: str = Field(..., pattern="^(arenoso|arcilloso|limoso|franco)$")
    cobertura_vegetal: str = Field(..., min_length=2, max_length=100)
    condicion_hidrologica: str = Field("buena", pattern="^(pobre|regular|buena)$")
    infiltracion_mm_h: float = Field(..., gt=0, le=500)
    humedad_antecedente: str = Field("AMC-II", pattern="^(AMC-I|AMC-II|AMC-III)$")
    permeabilidad: str = Field("media", pattern="^(alta|media|baja)$")
    tipo_cultivo: str = Field("Maíz", min_length=2, max_length=100)
    condicion_superficie: str = Field("vegetación", pattern="^(suelo desnudo|vegetación|caminos)$")
    practica_agricola: str = Field(
        "labranza convencional",
        pattern="^(labranza convencional|conservación|terrazas)$",
    )
    observaciones: str = ""


class SueloCultivoOut(BaseModel):
    id: int
    parcela_id: int
    textura: str
    grupo_hidrologico: str
    cobertura_vegetal: str
    condicion_hidrologica: str
    infiltracion_mm_h: float
    humedad_antecedente: str
    permeabilidad: str
    tipo_cultivo: str
    condicion_superficie: str
    practica_agricola: str
    observaciones: str


def _to_out(r: SueloCultivo) -> SueloCultivoOut:
    return SueloCultivoOut(
        id=r.id,
        parcela_id=r.parcela_id,
        textura=r.textura,
        grupo_hidrologico=r.grupo_hidrologico,
        cobertura_vegetal=r.cobertura_vegetal,
        condicion_hidrologica=r.condicion_hidrologica,
        infiltracion_mm_h=r.infiltracion_mm_h,
        humedad_antecedente=r.humedad_antecedente,
        permeabilidad=r.permeabilidad or "media",
        tipo_cultivo=r.tipo_cultivo or "Maíz",
        condicion_superficie=r.condicion_superficie or "vegetación",
        practica_agricola=r.practica_agricola or "labranza convencional",
        observaciones=r.observaciones or "",
    )


@router.get("/catalogos")
def obtener_catalogos(_: User = Depends(require_roles(ROLES_VALIDOS))):
    return {
        "texturas": list(TEXTURA_A_GRUPO.keys()),
        "grupos_hidrologicos": TEXTURA_A_GRUPO,
        "coberturas": COBERTURAS_DISPONIBLES,
        "condiciones_hidrologicas": ["pobre", "regular", "buena"],
        "humedad_antecedente": ["AMC-I", "AMC-II", "AMC-III"],
        "permeabilidades": ["alta", "media", "baja"],
        "condiciones_superficie": ["vegetación", "suelo desnudo", "caminos"],
        "practicas_agricolas": ["labranza convencional", "conservación", "terrazas"],
    }


@router.get("", response_model=List[SueloCultivoOut])
def listar_suelos(
    parcela_id: Optional[int] = None,
    db: Session = Depends(get_db),
    _: User = Depends(require_roles(ROLES_VALIDOS)),
):
    q = db.query(SueloCultivo)
    if parcela_id is not None:
        q = q.filter(SueloCultivo.parcela_id == parcela_id)
    rows = q.order_by(SueloCultivo.id.desc()).all()
    return [_to_out(r) for r in rows]


@router.post("", response_model=SueloCultivoOut, status_code=status.HTTP_201_CREATED)
def crear_suelo(
    body: SueloCultivoCreate,
    db: Session = Depends(get_db),
    _: User = Depends(require_roles(WRITE_ROLES)),
):
    parcela = db.query(Parcela).filter(Parcela.id == body.parcela_id).first()
    if not parcela:
        raise HTTPException(status_code=404, detail="La parcela especificada no existe.")

    grupo = TEXTURA_A_GRUPO[body.textura]
    registro = SueloCultivo(
        parcela_id=body.parcela_id,
        textura=body.textura,
        grupo_hidrologico=grupo,
        cobertura_vegetal=body.cobertura_vegetal.strip(),
        condicion_hidrologica=body.condicion_hidrologica,
        infiltracion_mm_h=round(body.infiltracion_mm_h, 2),
        humedad_antecedente=body.humedad_antecedente,
        permeabilidad=body.permeabilidad,
        tipo_cultivo=body.tipo_cultivo.strip(),
        condicion_superficie=body.condicion_superficie,
        practica_agricola=body.practica_agricola,
        observaciones=body.observaciones.strip(),
    )
    db.add(registro)
    db.commit()
    db.refresh(registro)
    return _to_out(registro)


@router.put("/{suelo_id}", response_model=SueloCultivoOut)
def actualizar_suelo(
    suelo_id: int,
    body: SueloCultivoCreate,
    db: Session = Depends(get_db),
    _: User = Depends(require_roles(WRITE_ROLES)),
):
    registro = db.query(SueloCultivo).filter(SueloCultivo.id == suelo_id).first()
    if not registro:
        raise HTTPException(status_code=404, detail="Registro de suelo no encontrado.")

    registro.textura = body.textura
    registro.grupo_hidrologico = TEXTURA_A_GRUPO[body.textura]
    registro.cobertura_vegetal = body.cobertura_vegetal.strip()
    registro.condicion_hidrologica = body.condicion_hidrologica
    registro.infiltracion_mm_h = round(body.infiltracion_mm_h, 2)
    registro.humedad_antecedente = body.humedad_antecedente
    registro.permeabilidad = body.permeabilidad
    registro.tipo_cultivo = body.tipo_cultivo.strip()
    registro.condicion_superficie = body.condicion_superficie
    registro.practica_agricola = body.practica_agricola
    registro.observaciones = body.observaciones.strip()
    db.commit()
    db.refresh(registro)
    return _to_out(registro)
