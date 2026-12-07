import json
import math
from typing import List, Optional

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel
from sqlalchemy.orm import Session

from app.database import get_db
from app.models import (
    DemTerreno,
    EventoPrecipitacion,
    Parcela,
    SimulacionHidrologica,
    SueloCultivo,
    User,
)
from app.modules.auth import ROLES_VALIDOS, require_roles

router = APIRouter(prefix="/api/hidrologia", tags=["Simulador Hidrológico SCS-CN"])

SIM_ROLES = ["Administrador", "Analista hidrológico"]

# Tabla estándar USDA-SCS TR-55 (CN para AMC-II) por cobertura y grupo hidrológico (A, B, C, D)
TABLA_CN_II = {
    "Cultivo en hilera (maíz/sorgo)": {
        "pobre": {"A": 72, "B": 81, "C": 88, "D": 91},
        "regular": {"A": 69, "B": 79, "C": 86, "D": 89},
        "buena": {"A": 67, "B": 78, "C": 85, "D": 89},
    },
    "Granos pequeños (trigo/cebada)": {
        "pobre": {"A": 65, "B": 76, "C": 84, "D": 88},
        "regular": {"A": 64, "B": 75, "C": 83, "D": 87},
        "buena": {"A": 63, "B": 75, "C": 83, "D": 87},
    },
    "Leguminosas / alfalfa": {
        "pobre": {"A": 66, "B": 77, "C": 85, "D": 89},
        "regular": {"A": 62, "B": 74, "C": 82, "D": 86},
        "buena": {"A": 58, "B": 72, "C": 81, "D": 85},
    },
    "Pastizal agrícola": {
        "pobre": {"A": 68, "B": 79, "C": 86, "D": 89},
        "regular": {"A": 49, "B": 69, "C": 79, "D": 84},
        "buena": {"A": 39, "B": 61, "C": 74, "D": 80},
    },
    "Suelo desnudo / barbecho": {
        "pobre": {"A": 77, "B": 86, "C": 91, "D": 94},
        "regular": {"A": 76, "B": 85, "C": 90, "D": 93},
        "buena": {"A": 74, "B": 83, "C": 88, "D": 90},
    },
    "Frutales / huerta": {
        "pobre": {"A": 57, "B": 73, "C": 82, "D": 86},
        "regular": {"A": 43, "B": 65, "C": 76, "D": 82},
        "buena": {"A": 32, "B": 58, "C": 72, "D": 79},
    },
}


def obtener_cn_ajustado(
    cobertura: str,
    condicion: str,
    grupo: str,
    amc: str,
    practica_agricola: str = "labranza convencional",
    condicion_superficie: str = "vegetación",
) -> float:
    tabla_cob = TABLA_CN_II.get(cobertura, TABLA_CN_II["Cultivo en hilera (maíz/sorgo)"])
    tabla_cond = tabla_cob.get(condicion, tabla_cob["buena"])
    cn_ii = float(tabla_cond.get(grupo, 78))

    if amc == "AMC-I":
        cn = (4.2 * cn_ii) / (10.0 - 0.058 * cn_ii)
    elif amc == "AMC-III":
        cn = (23.0 * cn_ii) / (10.0 + 0.13 * cn_ii)
    else:
        cn = cn_ii

    # Ajuste automático por práctica agrícola y condición de superficie
    if practica_agricola == "conservación":
        cn -= 3.0
    elif practica_agricola == "terrazas":
        cn -= 6.0

    if condicion_superficie == "suelo desnudo":
        cn += 4.0
    elif condicion_superficie == "caminos":
        cn += 5.0

    return round(max(30.0, min(98.0, cn)), 2)


def calcular_scs_cn(
    precipitacion_mm: float,
    duracion_horas: float,
    area_m2: float,
    cn: float,
    pendiente_media_pct: float = 3.0,
) -> dict:
    """
    Implementación real del método SCS-CN (USDA-NRCS):
    - S = (25400 / CN) - 254  [mm]
    - Ia = 0.2 * S            [mm]
    - Pe = (P - Ia)^2 / (P - Ia + S) si P > Ia, sino 0  [mm]
    - Infiltración total F = P - Pe                      [mm]
    - Volumen escurrimiento V = (Pe / 1000) * area_m2    [m³]
    - Caudal pico (Hidrograma Unitario Triangular SCS): qp = 0.208 * A_km2 * Pe / Tp
    """
    s_mm = (25400.0 / cn) - 254.0
    ia_mm = 0.2 * s_mm

    if precipitacion_mm > ia_mm:
        pe_mm = ((precipitacion_mm - ia_mm) ** 2) / (precipitacion_mm - ia_mm + s_mm)
    else:
        pe_mm = 0.0

    infiltracion_mm = precipitacion_mm - pe_mm
    volumen_m3 = (pe_mm / 1000.0) * area_m2
    porcentaje_escurrimiento = (pe_mm / precipitacion_mm * 100.0) if precipitacion_mm > 0 else 0.0

    # Tiempo de concentración aproximado (ecuación de retardo SCS) y caudal pico
    longitud_m = math.sqrt(max(area_m2, 100.0)) * 1.2
    pendiente_pct = max(pendiente_media_pct, 0.5)
    t_lag_h = ((longitud_m ** 0.8) * (((s_mm / 25.4) + 1.0) ** 0.7)) / (1900.0 * (pendiente_pct ** 0.5))
    t_lag_h = max(t_lag_h, 0.08)
    tp_h = 0.5 * duracion_horas + t_lag_h
    area_km2 = area_m2 / 1_000_000.0
    caudal_pico_m3_s = (0.208 * area_km2 * pe_mm) / max(tp_h, 0.05)

    # Serie temporal acumulada en 8 intervalos de la tormenta para graficar evolución real
    pasos = 8
    serie = []
    for i in range(1, pasos + 1):
        frac = i / pasos
        t_h = round(duracion_horas * frac, 2)
        p_acum = precipitacion_mm * frac
        if p_acum > ia_mm:
            pe_acum = ((p_acum - ia_mm) ** 2) / (p_acum - ia_mm + s_mm)
        else:
            pe_acum = 0.0
        inf_acum = p_acum - pe_acum
        serie.append(
            {
                "tiempo_h": t_h,
                "precipitacion_acum_mm": round(p_acum, 2),
                "escurrimiento_acum_mm": round(pe_acum, 2),
                "infiltracion_acum_mm": round(inf_acum, 2),
            }
        )

    return {
        "numero_curva": round(cn, 2),
        "retencion_potencial_s_mm": round(s_mm, 2),
        "abstraccion_inicial_ia_mm": round(ia_mm, 2),
        "lluvia_efectiva_pe_mm": round(pe_mm, 2),
        "infiltracion_total_mm": round(infiltracion_mm, 2),
        "volumen_escurrimiento_m3": round(volumen_m3, 2),
        "caudal_pico_m3_s": round(caudal_pico_m3_s, 4),
        "porcentaje_escurrimiento": round(porcentaje_escurrimiento, 2),
        "serie_temporal": serie,
    }


class SimulacionRequest(BaseModel):
    parcela_id: int
    suelo_id: int
    precipitacion_id: int


@router.post("/simular", status_code=status.HTTP_201_CREATED)
def ejecutar_simulacion(
    body: SimulacionRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_roles(SIM_ROLES)),
):
    parcela = db.query(Parcela).filter(Parcela.id == body.parcela_id).first()
    suelo = db.query(SueloCultivo).filter(SueloCultivo.id == body.suelo_id).first()
    lluvia = db.query(EventoPrecipitacion).filter(EventoPrecipitacion.id == body.precipitacion_id).first()

    if not parcela or not suelo or not lluvia:
        raise HTTPException(status_code=404, detail="Parcela, suelo o evento de precipitación no encontrado.")

    dem: Optional[DemTerreno] = (
        db.query(DemTerreno).filter(DemTerreno.parcela_id == parcela.id).order_by(DemTerreno.id.desc()).first()
    )
    pendiente_media = dem.pendiente_media_pct if dem else 3.0

    cn = obtener_cn_ajustado(
        suelo.cobertura_vegetal,
        suelo.condicion_hidrologica,
        suelo.grupo_hidrologico,
        suelo.humedad_antecedente,
        suelo.practica_agricola or "labranza convencional",
        suelo.condicion_superficie or "vegetación",
    )

    res = calcular_scs_cn(
        precipitacion_mm=lluvia.precipitacion_mm,
        duracion_horas=lluvia.duracion_horas,
        area_m2=parcela.area_m2,
        cn=cn,
        pendiente_media_pct=pendiente_media,
    )

    sim = SimulacionHidrologica(
        parcela_id=parcela.id,
        suelo_id=suelo.id,
        precipitacion_id=lluvia.id,
        numero_curva=res["numero_curva"],
        retencion_potencial_s_mm=res["retencion_potencial_s_mm"],
        abstraccion_inicial_ia_mm=res["abstraccion_inicial_ia_mm"],
        lluvia_efectiva_pe_mm=res["lluvia_efectiva_pe_mm"],
        infiltracion_total_mm=res["infiltracion_total_mm"],
        volumen_escurrimiento_m3=res["volumen_escurrimiento_m3"],
        caudal_pico_m3_s=res["caudal_pico_m3_s"],
        porcentaje_escurrimiento=res["porcentaje_escurrimiento"],
        serie_temporal_json=json.dumps(res["serie_temporal"]),
        created_by=current_user.username,
    )
    db.add(sim)
    db.commit()
    db.refresh(sim)

    return _formatear_simulacion(sim, parcela, suelo, lluvia, pendiente_media)


class ComparacionRequest(BaseModel):
    parcela_id: int
    suelo_id: int
    duracion_horas: float = 1.5


@router.post("/comparar")
def comparar_escenarios(
    body: ComparacionRequest,
    db: Session = Depends(get_db),
    _: User = Depends(require_roles(SIM_ROLES)),
):
    parcela = db.query(Parcela).filter(Parcela.id == body.parcela_id).first()
    suelo = db.query(SueloCultivo).filter(SueloCultivo.id == body.suelo_id).first()
    if not parcela or not suelo:
        raise HTTPException(status_code=404, detail="Parcela o suelo no encontrado.")

    dem: Optional[DemTerreno] = (
        db.query(DemTerreno).filter(DemTerreno.parcela_id == parcela.id).order_by(DemTerreno.id.desc()).first()
    )
    pendiente_media = dem.pendiente_media_pct if dem else 3.0
    cn = obtener_cn_ajustado(
        suelo.cobertura_vegetal,
        suelo.condicion_hidrologica,
        suelo.grupo_hidrologico,
        suelo.humedad_antecedente,
        suelo.practica_agricola or "labranza convencional",
        suelo.condicion_superficie or "vegetación",
    )

    niveles = [
        ("Baja intensidad", 20.0),
        ("Media intensidad", 50.0),
        ("Alta intensidad", 90.0),
    ]
    escenarios = []
    for etiqueta, p_mm in niveles:
        res = calcular_scs_cn(
            precipitacion_mm=p_mm,
            duracion_horas=body.duracion_horas,
            area_m2=parcela.area_m2,
            cn=cn,
            pendiente_media_pct=pendiente_media,
        )
        escenarios.append(
            {
                "escenario": etiqueta,
                "precipitacion_mm": p_mm,
                "intensidad_mm_h": round(p_mm / body.duracion_horas, 2),
                **res,
            }
        )

    return {
        "parcela": parcela.nombre,
        "area_ha": parcela.area_ha,
        "numero_curva": cn,
        "practica_agricola": suelo.practica_agricola or "labranza convencional",
        "escenarios": escenarios,
    }


@router.get("/simulaciones")
def listar_simulaciones(
    parcela_id: Optional[int] = None,
    db: Session = Depends(get_db),
    _: User = Depends(require_roles(ROLES_VALIDOS)),
):
    q = db.query(SimulacionHidrologica)
    if parcela_id is not None:
        q = q.filter(SimulacionHidrologica.parcela_id == parcela_id)
    sims = q.order_by(SimulacionHidrologica.id.desc()).all()

    salida = []
    for sim in sims:
        parcela = db.query(Parcela).filter(Parcela.id == sim.parcela_id).first()
        suelo = db.query(SueloCultivo).filter(SueloCultivo.id == sim.suelo_id).first()
        lluvia = db.query(EventoPrecipitacion).filter(EventoPrecipitacion.id == sim.precipitacion_id).first()
        dem = db.query(DemTerreno).filter(DemTerreno.parcela_id == sim.parcela_id).order_by(DemTerreno.id.desc()).first()
        if parcela and suelo and lluvia:
            salida.append(
                _formatear_simulacion(sim, parcela, suelo, lluvia, dem.pendiente_media_pct if dem else 3.0)
            )
    return salida


def _formatear_simulacion(
    sim: SimulacionHidrologica,
    parcela: Parcela,
    suelo: SueloCultivo,
    lluvia: EventoPrecipitacion,
    pendiente_media: float,
) -> dict:
    return {
        "id": sim.id,
        "created_at": sim.created_at.isoformat() if sim.created_at else "",
        "created_by": sim.created_by,
        "datos_medidos": {
            "parcela_nombre": parcela.nombre,
            "area_m2": parcela.area_m2,
            "area_ha": parcela.area_ha,
            "pendiente_media_pct": pendiente_media,
            "textura_suelo": suelo.textura,
            "cobertura_vegetal": suelo.cobertura_vegetal,
            "infiltracion_base_mm_h": suelo.infiltracion_mm_h,
            "evento_lluvia": lluvia.nombre_evento,
            "fecha_lluvia": lluvia.fecha,
            "precipitacion_mm": lluvia.precipitacion_mm,
            "intensidad_mm_h": lluvia.intensidad_mm_h,
            "duracion_horas": lluvia.duracion_horas,
        },
        "resultados_estimados": {
            "metodo": "USDA SCS-CN",
            "grupo_hidrologico": suelo.grupo_hidrologico,
            "humedad_antecedente": suelo.humedad_antecedente,
            "numero_curva": sim.numero_curva,
            "retencion_potencial_s_mm": sim.retencion_potencial_s_mm,
            "abstraccion_inicial_ia_mm": sim.abstraccion_inicial_ia_mm,
            "lluvia_efectiva_pe_mm": sim.lluvia_efectiva_pe_mm,
            "infiltracion_total_mm": sim.infiltracion_total_mm,
            "volumen_escurrimiento_m3": sim.volumen_escurrimiento_m3,
            "caudal_pico_m3_s": sim.caudal_pico_m3_s,
            "porcentaje_escurrimiento": sim.porcentaje_escurrimiento,
            "serie_temporal": json.loads(sim.serie_temporal_json),
        },
    }
