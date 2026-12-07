import csv
import io
import json
import math
from typing import List, Optional

import numpy as np
from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile, status
from pydantic import BaseModel
from scipy.interpolate import griddata
from sqlalchemy.orm import Session

from app.database import get_db
from app.models import DemTerreno, Parcela, SimulacionHidrologica, User
from app.modules.auth import ROLES_VALIDOS, require_roles

router = APIRouter(prefix="/api/dem-3d", tags=["Visor 3D y DEM"])

WRITE_ROLES = ["Administrador", "Analista hidrológico"]


def procesar_puntos_dem(puntos: List[dict]) -> dict:
    """
    Convierte una lista de puntos {lat, lng, elevacion} en una malla 2D regular (matriz de elevaciones)
    y calcula la pendiente (%) en cada celda usando diferencias finitas con NumPy.
    """
    if len(puntos) < 4:
        raise ValueError("El DEM requiere al menos 4 puntos (lat, lng, elevacion).")

    lats = np.array([float(p["lat"]) for p in puntos], dtype=float)
    lngs = np.array([float(p["lng"]) for p in puntos], dtype=float)
    elevs = np.array([float(p["elevacion"]) for p in puntos], dtype=float)

    unique_lats = np.unique(np.round(lats, 6))
    unique_lngs = np.unique(np.round(lngs, 6))

    # Si ya forman una malla regular completa, usarla; si no, interpolar con SciPy griddata
    if len(unique_lats) >= 3 and len(unique_lngs) >= 3 and len(unique_lats) * len(unique_lngs) == len(puntos):
        filas = len(unique_lats)
        cols = len(unique_lngs)
        grid_lat = unique_lats
        grid_lng = unique_lngs
        # Ordenar por lat ascendente, lng ascendente
        orden = np.lexsort((lngs, lats))
        elev_grid = elevs[orden].reshape((filas, cols))
    else:
        n_side = max(12, min(24, int(math.sqrt(len(puntos)) * 2)))
        filas = n_side
        cols = n_side
        grid_lat = np.linspace(lats.min(), lats.max(), filas)
        grid_lng = np.linspace(lngs.min(), lngs.max(), cols)
        mesh_lng, mesh_lat = np.meshgrid(grid_lng, grid_lat)
        elev_grid = griddata(
            points=np.column_stack((lngs, lats)),
            values=elevs,
            xi=(mesh_lng, mesh_lat),
            method="linear",
        )
        # Rellenar posibles NaN en bordes con nearest
        if np.isnan(elev_grid).any():
            nearest_grid = griddata(
                points=np.column_stack((lngs, lats)),
                values=elevs,
                xi=(mesh_lng, mesh_lat),
                method="nearest",
            )
            elev_grid = np.where(np.isnan(elev_grid), nearest_grid, elev_grid)

    lat0 = float(np.mean(grid_lat))
    m_per_deg_lat = 111132.92 - 559.82 * math.cos(2 * math.radians(lat0))
    m_per_deg_lng = 111412.84 * math.cos(math.radians(lat0))

    dy_m = float(abs(grid_lat[-1] - grid_lat[0]) * m_per_deg_lat / max(1, filas - 1))
    dx_m = float(abs(grid_lng[-1] - grid_lng[0]) * m_per_deg_lng / max(1, cols - 1))
    dy_m = max(dy_m, 1.0)
    dx_m = max(dx_m, 1.0)

    dz_dy, dz_dx = np.gradient(elev_grid, dy_m, dx_m)
    pendiente_pct = np.sqrt(dz_dx**2 + dz_dy**2) * 100.0
    pendiente_deg = np.degrees(np.arctan(pendiente_pct / 100.0))

    return {
        "filas": int(filas),
        "columnas": int(cols),
        "dx_m": round(dx_m, 2),
        "dy_m": round(dy_m, 2),
        "lat_min": float(grid_lat.min()),
        "lat_max": float(grid_lat.max()),
        "lng_min": float(grid_lng.min()),
        "lng_max": float(grid_lng.max()),
        "elev_min": round(float(np.min(elev_grid)), 2),
        "elev_max": round(float(np.max(elev_grid)), 2),
        "pendiente_media_pct": round(float(np.mean(pendiente_pct)), 2),
        "pendiente_max_pct": round(float(np.max(pendiente_pct)), 2),
        "elevaciones": np.round(elev_grid, 3).tolist(),
        "pendientes_pct": np.round(pendiente_pct, 2).tolist(),
        "pendientes_deg": np.round(pendiente_deg, 2).tolist(),
    }


def analizar_hidrologia_dem(
    grid: dict,
    lluvia_efectiva_mm: float = 25.0,
    umbral_flujo: int = 4,
    umbral_pendiente_alta: float = 8.0,
    parcela_actual: Parcela | None = None,
    otras_parcelas: list[Parcela] | None = None,
) -> dict:
    """
    Motor espacial hidrológico sobre la matriz DEM (NumPy):
    - Pendientes (% y °)
    - Depresiones / sumideros
    - Dirección y acumulación de flujo (algoritmo D8)
    - Rutas principales de escurrimiento y puntos de concentración
    - Clasificación de riesgo de inundación y erosión hídrica (RF-08)
    """
    elev = np.array(grid["elevaciones"], dtype=float)
    pend_pct = np.array(grid["pendientes_pct"], dtype=float)
    pend_deg = (
        np.array(grid["pendientes_deg"], dtype=float)
        if "pendientes_deg" in grid
        else np.degrees(np.arctan(pend_pct / 100.0))
    )

    rows, cols = elev.shape
    dx_m = float(grid.get("dx_m", 25.0))
    dy_m = float(grid.get("dy_m", 25.0))
    lat_min = float(grid["lat_min"])
    lat_max = float(grid["lat_max"])
    lng_min = float(grid["lng_min"])
    lng_max = float(grid["lng_max"])

    lats = np.linspace(lat_min, lat_max, rows)
    lngs = np.linspace(lng_min, lng_max, cols)

    # 8 vecinos D8: (dr, dc, distancia_m)
    vecinos = [
        (-1, 0, dy_m),
        (-1, 1, math.hypot(dx_m, dy_m)),
        (0, 1, dx_m),
        (1, 1, math.hypot(dx_m, dy_m)),
        (1, 0, dy_m),
        (1, -1, math.hypot(dx_m, dy_m)),
        (0, -1, dx_m),
        (-1, -1, math.hypot(dx_m, dy_m)),
    ]

    next_r = np.full((rows, cols), -1, dtype=int)
    next_c = np.full((rows, cols), -1, dtype=int)
    depresiones_mask = np.zeros((rows, cols), dtype=int)
    depresiones_pts = []

    for r in range(rows):
        for c in range(cols):
            best_slope = 0.0
            best_nr, best_nc = -1, -1
            min_neighbor_elev = elev[r, c]
            for dr, dc, dist in vecinos:
                nr, nc = r + dr, c + dc
                if 0 <= nr < rows and 0 <= nc < cols:
                    if elev[nr, nc] < min_neighbor_elev:
                        min_neighbor_elev = elev[nr, nc]
                    slope = (elev[r, c] - elev[nr, nc]) / dist
                    if slope > best_slope:
                        best_slope = slope
                        best_nr, best_nc = nr, nc
            if best_nr != -1:
                next_r[r, c] = best_nr
                next_c[r, c] = best_nc
            elif 0 < r < rows - 1 and 0 < c < cols - 1:
                depresiones_mask[r, c] = 1
                depresiones_pts.append(
                    {
                        "lat": round(float(lats[r]), 6),
                        "lng": round(float(lngs[c]), 6),
                        "elevacion": round(float(elev[r, c]), 2),
                    }
                )

    # Acumulación de flujo D8 ordenando de mayor a menor elevación
    flow_accum = np.ones((rows, cols), dtype=int)
    orden_desc = np.argsort(-elev.ravel())
    for idx in orden_desc:
        r, c = divmod(int(idx), cols)
        nr, nc = int(next_r[r, c]), int(next_c[r, c])
        if nr != -1 and nc != -1:
            flow_accum[nr, nc] += flow_accum[r, c]

    # Extraer rutas principales de escurrimiento (polilíneas donde flow_accum >= umbral_efectivo)
    umbral_efectivo = umbral_flujo
    candidatos = np.argwhere(flow_accum >= umbral_efectivo)
    if len(candidatos) < 3:
        umbral_efectivo = max(2, int(np.percentile(flow_accum, 80)))
        candidatos = np.argwhere(flow_accum >= umbral_efectivo)

    rutas_flujo = []
    visitados_inicio = set()
    # Ordenar candidatos por acumulación ascendente para trazar desde cabecera de flujo hasta salida
    candidatos_ord = sorted(candidatos.tolist(), key=lambda rc: int(flow_accum[rc[0], rc[1]]))
    for r0, c0 in candidatos_ord:
        if (r0, c0) in visitados_inicio:
            continue
        linea = []
        r, c = r0, c0
        pasos = 0
        while 0 <= r < rows and 0 <= c < cols and pasos < rows * cols:
            visitados_inicio.add((r, c))
            linea.append([round(float(lats[r]), 6), round(float(lngs[c]), 6), round(float(elev[r, c]), 2)])
            nr, nc = int(next_r[r, c]), int(next_c[r, c])
            if nr == -1 or nc == -1 or (nr == r and nc == c):
                break
            r, c = nr, nc
            pasos += 1
        if len(linea) >= 2:
            rutas_flujo.append(linea)
        if len(rutas_flujo) >= 25:
            break

    # Si no hubo sumideros estrictos interiores, marcar zonas bajas con acumulación >= 3
    if not depresiones_pts:
        elev_umbral_bajo = float(np.percentile(elev, 15))
        bajas = np.argwhere((elev <= elev_umbral_bajo) & (flow_accum >= 3))
        for r, c in bajas[:8]:
            depresiones_mask[r, c] = 1
            depresiones_pts.append(
                {
                    "lat": round(float(lats[r]), 6),
                    "lng": round(float(lngs[c]), 6),
                    "elevacion": round(float(elev[r, c]), 2),
                }
            )

    # Puntos de concentración / posible desbordamiento (top celdas de mayor acumulación)
    umbral_conc = max(umbral_efectivo * 2, int(np.percentile(flow_accum, 92)))
    conc_coords = np.argwhere(flow_accum >= umbral_conc)
    if len(conc_coords) == 0:
        conc_coords = np.argwhere(flow_accum >= int(np.max(flow_accum)))
    conc_ord = sorted(conc_coords.tolist(), key=lambda rc: -int(flow_accum[rc[0], rc[1]]))
    puntos_concentracion = []
    for r, c in conc_ord[:10]:
        puntos_concentracion.append(
            {
                "lat": round(float(lats[r]), 6),
                "lng": round(float(lngs[c]), 6),
                "elevacion": round(float(elev[r, c]), 2),
                "acumulacion": int(flow_accum[r, c]),
            }
        )

    # Clasificación de riesgo de inundación (0=Bajo, 1=Medio, 2=Alto)
    riesgo_inundacion = np.zeros((rows, cols), dtype=int)
    for r in range(rows):
        for c in range(cols):
            fa = int(flow_accum[r, c])
            es_dep = depresiones_mask[r, c] == 1
            if (es_dep and fa >= 3) or fa >= umbral_flujo * 2:
                riesgo_inundacion[r, c] = 2
            elif fa >= umbral_flujo or es_dep or (pend_pct[r, c] < 1.5 and fa >= max(3, umbral_flujo // 2)):
                riesgo_inundacion[r, c] = 1

    # Clasificación de riesgo de erosión hídrica (0=Bajo, 1=Medio, 2=Alto)
    riesgo_erosion = np.zeros((rows, cols), dtype=int)
    factor_lluvia = max(lluvia_efectiva_mm, 5.0) / 25.0
    for r in range(rows):
        for c in range(cols):
            p = float(pend_pct[r, c]) * factor_lluvia
            if p >= umbral_pendiente_alta:
                riesgo_erosion[r, c] = 2
            elif p >= umbral_pendiente_alta * 0.5:
                riesgo_erosion[r, c] = 1

    total_celdas = rows * cols
    cell_area_m2 = dx_m * dy_m

    def stats_riesgo(mat: np.ndarray) -> dict:
        bajo = int(np.sum(mat == 0))
        medio = int(np.sum(mat == 1))
        alto = int(np.sum(mat == 2))
        return {
            "bajo_m2": round(bajo * cell_area_m2, 1),
            "bajo_pct": round(bajo / total_celdas * 100.0, 1),
            "medio_m2": round(medio * cell_area_m2, 1),
            "medio_pct": round(medio / total_celdas * 100.0, 1),
            "alto_m2": round(alto * cell_area_m2, 1),
            "alto_pct": round(alto / total_celdas * 100.0, 1),
        }

    # Indicador de parcela cercana aguas arriba
    aporte_aguas_arriba = {"hay_aporte": False, "detalle": "Sin parcelas cercanas registradas aguas arriba."}
    if parcela_actual and otras_parcelas:
        cercanas = []
        for op in otras_parcelas:
            if op.id == parcela_actual.id:
                continue
            dlat = (op.centroide_lat - parcela_actual.centroide_lat) * 111132.0
            dlng = (op.centroide_lng - parcela_actual.centroide_lng) * 111412.0 * math.cos(math.radians(parcela_actual.centroide_lat))
            dist_m = math.hypot(dlat, dlng)
            if dist_m <= 2000.0:
                cercanas.append(f"{op.nombre} ({dist_m:.0f} m)")
        if cercanas:
            aporte_aguas_arriba = {
                "hay_aporte": True,
                "detalle": f"Parcelas cercanas (<2 km) con posible aporte: {', '.join(cercanas[:3])}.",
            }

    return {
        "filas": rows,
        "columnas": cols,
        "lat_min": lat_min,
        "lat_max": lat_max,
        "lng_min": lng_min,
        "lng_max": lng_max,
        "umbral_flujo": umbral_flujo,
        "umbral_pendiente_alta": umbral_pendiente_alta,
        "lluvia_efectiva_ref_mm": round(lluvia_efectiva_mm, 2),
        "pendientes_pct": np.round(pend_pct, 2).tolist(),
        "pendientes_deg": np.round(pend_deg, 2).tolist(),
        "acumulacion_flujo": flow_accum.tolist(),
        "acumulacion_max": int(np.max(flow_accum)),
        "depresiones_mask": depresiones_mask.tolist(),
        "depresiones_puntos": depresiones_pts,
        "rutas_flujo": rutas_flujo,
        "puntos_concentracion": puntos_concentracion,
        "riesgo_inundacion": riesgo_inundacion.tolist(),
        "riesgo_erosion": riesgo_erosion.tolist(),
        "estadisticas_inundacion": stats_riesgo(riesgo_inundacion),
        "estadisticas_erosion": stats_riesgo(riesgo_erosion),
        "aporte_aguas_arriba": aporte_aguas_arriba,
    }


class DemJsonCreate(BaseModel):
    parcela_id: int
    nombre: str
    puntos: List[dict]


class DemOut(BaseModel):
    id: int
    parcela_id: int
    nombre: str
    filas: int
    columnas: int
    elev_min: float
    elev_max: float
    pendiente_media_pct: float
    pendiente_max_pct: float
    grid: dict


@router.get("", response_model=List[DemOut])
def listar_dems(
    parcela_id: Optional[int] = None,
    db: Session = Depends(get_db),
    _: User = Depends(require_roles(ROLES_VALIDOS)),
):
    q = db.query(DemTerreno)
    if parcela_id is not None:
        q = q.filter(DemTerreno.parcela_id == parcela_id)
    rows = q.order_by(DemTerreno.id.desc()).all()
    return [
        DemOut(
            id=r.id,
            parcela_id=r.parcela_id,
            nombre=r.nombre,
            filas=r.filas,
            columnas=r.columnas,
            elev_min=r.elev_min,
            elev_max=r.elev_max,
            pendiente_media_pct=r.pendiente_media_pct,
            pendiente_max_pct=r.pendiente_max_pct,
            grid=json.loads(r.grid_json),
        )
        for r in rows
    ]


@router.get("/{dem_id}/analisis-espacial")
def obtener_analisis_espacial(
    dem_id: int,
    umbral_flujo: int = 4,
    umbral_pendiente_alta: float = 8.0,
    db: Session = Depends(get_db),
    _: User = Depends(require_roles(ROLES_VALIDOS)),
):
    dem = db.query(DemTerreno).filter(DemTerreno.id == dem_id).first()
    if not dem:
        raise HTTPException(status_code=404, detail="DEM no encontrado.")

    parcela = db.query(Parcela).filter(Parcela.id == dem.parcela_id).first()
    otras_parcelas = db.query(Parcela).all()
    ultima_sim = (
        db.query(SimulacionHidrologica)
        .filter(SimulacionHidrologica.parcela_id == dem.parcela_id)
        .order_by(SimulacionHidrologica.id.desc())
        .first()
    )
    lluvia_efectiva_mm = ultima_sim.lluvia_efectiva_pe_mm if ultima_sim else 25.0

    grid = json.loads(dem.grid_json)
    return analizar_hidrologia_dem(
        grid=grid,
        lluvia_efectiva_mm=lluvia_efectiva_mm,
        umbral_flujo=max(2, umbral_flujo),
        umbral_pendiente_alta=max(1.0, umbral_pendiente_alta),
        parcela_actual=parcela,
        otras_parcelas=otras_parcelas,
    )


@router.post("/json", response_model=DemOut, status_code=status.HTTP_201_CREATED)
def cargar_dem_json(
    body: DemJsonCreate,
    db: Session = Depends(get_db),
    _: User = Depends(require_roles(WRITE_ROLES)),
):
    parcela = db.query(Parcela).filter(Parcela.id == body.parcela_id).first()
    if not parcela:
        raise HTTPException(status_code=404, detail="Parcela no encontrada.")

    try:
        grid = procesar_puntos_dem(body.puntos)
    except (ValueError, KeyError, TypeError) as exc:
        raise HTTPException(status_code=400, detail=f"Error al procesar DEM: {exc}")

    dem = DemTerreno(
        parcela_id=body.parcela_id,
        nombre=body.nombre.strip(),
        puntos_json=json.dumps(body.puntos),
        grid_json=json.dumps(grid),
        filas=grid["filas"],
        columnas=grid["columnas"],
        elev_min=grid["elev_min"],
        elev_max=grid["elev_max"],
        pendiente_media_pct=grid["pendiente_media_pct"],
        pendiente_max_pct=grid["pendiente_max_pct"],
    )
    db.add(dem)
    db.commit()
    db.refresh(dem)
    return DemOut(
        id=dem.id,
        parcela_id=dem.parcela_id,
        nombre=dem.nombre,
        filas=dem.filas,
        columnas=dem.columnas,
        elev_min=dem.elev_min,
        elev_max=dem.elev_max,
        pendiente_media_pct=dem.pendiente_media_pct,
        pendiente_max_pct=dem.pendiente_max_pct,
        grid=grid,
    )


@router.post("/upload", response_model=DemOut, status_code=status.HTTP_201_CREATED)
async def subir_dem_archivo(
    parcela_id: int = Form(...),
    nombre: str = Form("DEM cargado"),
    archivo: UploadFile = File(...),
    db: Session = Depends(get_db),
    _: User = Depends(require_roles(WRITE_ROLES)),
):
    parcela = db.query(Parcela).filter(Parcela.id == parcela_id).first()
    if not parcela:
        raise HTTPException(status_code=404, detail="Parcela no encontrada.")

    contenido = (await archivo.read()).decode("utf-8-sig")
    filename = (archivo.filename or "").lower()

    puntos = []
    try:
        if filename.endswith(".json"):
            data = json.loads(contenido)
            raw_pts = data["puntos"] if isinstance(data, dict) and "puntos" in data else data
            for item in raw_pts:
                puntos.append(
                    {
                        "lat": float(item.get("lat")),
                        "lng": float(item.get("lng", item.get("long"))),
                        "elevacion": float(item.get("elevacion", item.get("elevation", item.get("z")))),
                    }
                )
        else:
            reader = csv.DictReader(io.StringIO(contenido))
            for row in reader:
                norm = {k.strip().lower(): v.strip() for k, v in row.items() if k}
                lat = float(norm.get("lat") or norm.get("latitud"))
                lng = float(norm.get("long") or norm.get("lng") or norm.get("longitud"))
                elev = float(norm.get("elevacion") or norm.get("elevación") or norm.get("elevation") or norm.get("z"))
                puntos.append({"lat": lat, "lng": lng, "elevacion": elev})
    except Exception as exc:
        raise HTTPException(
            status_code=400,
            detail=f"No se pudo leer el archivo CSV/JSON (columnas esperadas: lat, long/lng, elevacion). Detalle: {exc}",
        )

    try:
        grid = procesar_puntos_dem(puntos)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))

    dem = DemTerreno(
        parcela_id=parcela_id,
        nombre=nombre.strip() or archivo.filename or "DEM cargado",
        puntos_json=json.dumps(puntos),
        grid_json=json.dumps(grid),
        filas=grid["filas"],
        columnas=grid["columnas"],
        elev_min=grid["elev_min"],
        elev_max=grid["elev_max"],
        pendiente_media_pct=grid["pendiente_media_pct"],
        pendiente_max_pct=grid["pendiente_max_pct"],
    )
    db.add(dem)
    db.commit()
    db.refresh(dem)
    return DemOut(
        id=dem.id,
        parcela_id=dem.parcela_id,
        nombre=dem.nombre,
        filas=dem.filas,
        columnas=dem.columnas,
        elev_min=dem.elev_min,
        elev_max=dem.elev_max,
        pendiente_media_pct=dem.pendiente_media_pct,
        pendiente_max_pct=dem.pendiente_max_pct,
        grid=grid,
    )
