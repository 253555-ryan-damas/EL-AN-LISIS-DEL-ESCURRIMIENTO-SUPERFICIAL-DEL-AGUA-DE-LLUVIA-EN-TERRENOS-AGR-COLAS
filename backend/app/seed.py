import json
import math
from sqlalchemy.orm import Session

from app.models import (
    DemTerreno,
    EventoPrecipitacion,
    Parcela,
    SimulacionHidrologica,
    SueloCultivo,
    User,
)
from app.modules.auth import hash_password
from app.modules.dem_3d import procesar_puntos_dem
from app.modules.hidrologia import calcular_scs_cn, obtener_cn_ajustado
from app.modules.parcelas import calcular_area_y_centroide


def generar_puntos_dem_ejemplo() -> list[dict]:
    """Genera una malla regular 16x16 de elevaciones agrícolas realistas (sin aleatoriedad)."""
    lat_base, lng_base = 20.5180, -100.8125
    dlat = 0.00025
    dlng = 0.00028
    puntos = []
    for i in range(16):
        for j in range(16):
            lat = round(lat_base + i * dlat, 6)
            lng = round(lng_base + j * dlng, 6)
            # Pendiente general hacia el sureste + micro-cauce natural en el centro
            pendiente_base = 1768.0 - 0.52 * i - 0.28 * j
            cauce = -1.6 * math.exp(-((j - (7.5 + 0.15 * i)) ** 2) / 6.0)
            loma = 0.8 * math.sin(i * 0.4) * math.cos(j * 0.35)
            elevacion = round(pendiente_base + cauce + loma, 2)
            puntos.append({"lat": lat, "lng": lng, "elevacion": elevacion})
    return puntos


def seed_database(db: Session) -> None:
    if db.query(User).count() == 0:
        demo_users = [
            ("admin", "admin123", "Ing. Laura Mendoza", "Administrador"),
            ("tecnico", "tecnico123", "Ing. Carlos Ramírez", "Técnico agrícola"),
            ("analista", "analista123", "M.C. Sofía Herrera", "Analista hidrológico"),
            ("productor", "productor123", "Sr. José Luis Vega", "Productor agrícola"),
            ("consulta", "consulta123", "Visitante Consulta", "Usuario de consulta"),
        ]
        for username, pwd, full_name, role in demo_users:
            db.add(
                User(
                    username=username,
                    password_hash=hash_password(pwd),
                    full_name=full_name,
                    role=role,
                )
            )
        db.commit()

    if db.query(Parcela).count() == 0:
        admin_user = db.query(User).filter(User.username == "admin").first()
        coords = [
            [20.5180, -100.8125],
            [20.5180, -100.8082],
            [20.5218, -100.8082],
            [20.5218, -100.8125],
        ]
        area_m2, area_ha, lat0, lng0 = calcular_area_y_centroide(coords)
        parcela = Parcela(
            nombre="Parcela Experimental San Isidro",
            descripcion="Lote agrícola demostrativo con cultivo de maíz de temporal y micro-cauce central.",
            coordenadas_json=json.dumps(coords),
            area_m2=area_m2,
            area_ha=area_ha,
            centroide_lat=lat0,
            centroide_lng=lng0,
            owner_id=admin_user.id if admin_user else None,
        )
        db.add(parcela)
        db.commit()
        db.refresh(parcela)

        suelo1 = SueloCultivo(
            parcela_id=parcela.id,
            textura="franco",
            grupo_hidrologico="B",
            cobertura_vegetal="Cultivo en hilera (maíz/sorgo)",
            condicion_hidrologica="buena",
            infiltracion_mm_h=18.5,
            humedad_antecedente="AMC-II",
            observaciones="Suelo franco-arcilloso en capa superficial, buena cobertura de rastrojo.",
        )
        suelo2 = SueloCultivo(
            parcela_id=parcela.id,
            textura="arcilloso",
            grupo_hidrologico="D",
            cobertura_vegetal="Suelo desnudo / barbecho",
            condicion_hidrologica="pobre",
            infiltracion_mm_h=4.2,
            humedad_antecedente="AMC-III",
            observaciones="Escenario crítico post-labranza con suelo húmedo.",
        )
        db.add_all([suelo1, suelo2])
        db.commit()
        db.refresh(suelo1)

        ev1 = EventoPrecipitacion(
            parcela_id=parcela.id,
            nombre_evento="Tormenta convectiva moderada",
            fecha="2026-07-14",
            precipitacion_mm=48.0,
            intensidad_mm_h=32.0,
            duracion_horas=1.5,
            es_medido=True,
        )
        ev2 = EventoPrecipitacion(
            parcela_id=parcela.id,
            nombre_evento="Lluvia intensa de verano",
            fecha="2026-08-22",
            precipitacion_mm=82.0,
            intensidad_mm_h=41.0,
            duracion_horas=2.0,
            es_medido=True,
        )
        ev3 = EventoPrecipitacion(
            parcela_id=parcela.id,
            nombre_evento="Llovizna prolongada",
            fecha="2026-09-05",
            precipitacion_mm=18.0,
            intensidad_mm_h=4.5,
            duracion_horas=4.0,
            es_medido=True,
        )
        db.add_all([ev1, ev2, ev3])
        db.commit()
        db.refresh(ev2)

        puntos_dem = generar_puntos_dem_ejemplo()
        grid = procesar_puntos_dem(puntos_dem)
        dem = DemTerreno(
            parcela_id=parcela.id,
            nombre="DEM Base San Isidro (16x16)",
            puntos_json=json.dumps(puntos_dem),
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

        cn = obtener_cn_ajustado(
            suelo1.cobertura_vegetal,
            suelo1.condicion_hidrologica,
            suelo1.grupo_hidrologico,
            suelo1.humedad_antecedente,
        )
        res = calcular_scs_cn(
            precipitacion_mm=ev2.precipitacion_mm,
            duracion_horas=ev2.duracion_horas,
            area_m2=parcela.area_m2,
            cn=cn,
            pendiente_media_pct=dem.pendiente_media_pct,
        )
        sim = SimulacionHidrologica(
            parcela_id=parcela.id,
            suelo_id=suelo1.id,
            precipitacion_id=ev2.id,
            numero_curva=res["numero_curva"],
            retencion_potencial_s_mm=res["retencion_potencial_s_mm"],
            abstraccion_inicial_ia_mm=res["abstraccion_inicial_ia_mm"],
            lluvia_efectiva_pe_mm=res["lluvia_efectiva_pe_mm"],
            infiltracion_total_mm=res["infiltracion_total_mm"],
            volumen_escurrimiento_m3=res["volumen_escurrimiento_m3"],
            caudal_pico_m3_s=res["caudal_pico_m3_s"],
            porcentaje_escurrimiento=res["porcentaje_escurrimiento"],
            serie_temporal_json=json.dumps(res["serie_temporal"]),
            created_by="sistema",
        )
        db.add(sim)
        db.commit()
