from datetime import datetime, timezone
from sqlalchemy import Boolean, Column, DateTime, Float, ForeignKey, Integer, String, Text
from sqlalchemy.orm import relationship

from app.database import Base


def utcnow():
    return datetime.now(timezone.utc)


class User(Base):
    __tablename__ = "users"

    id = Column(Integer, primary_key=True, index=True)
    username = Column(String(64), unique=True, index=True, nullable=False)
    password_hash = Column(String(128), nullable=False)
    full_name = Column(String(120), nullable=False)
    role = Column(String(50), nullable=False)
    created_at = Column(DateTime, default=utcnow)


class Parcela(Base):
    __tablename__ = "parcelas"

    id = Column(Integer, primary_key=True, index=True)
    nombre = Column(String(150), nullable=False)
    descripcion = Column(Text, default="")
    coordenadas_json = Column(Text, nullable=False)  # JSON list of [lat, lng]
    area_m2 = Column(Float, nullable=False)
    area_ha = Column(Float, nullable=False)
    centroide_lat = Column(Float, nullable=False)
    centroide_lng = Column(Float, nullable=False)
    owner_id = Column(Integer, ForeignKey("users.id"), nullable=True)
    created_at = Column(DateTime, default=utcnow)

    suelos = relationship("SueloCultivo", back_populates="parcela", cascade="all, delete-orphan")
    precipitaciones = relationship("EventoPrecipitacion", back_populates="parcela", cascade="all, delete-orphan")
    dems = relationship("DemTerreno", back_populates="parcela", cascade="all, delete-orphan")
    simulaciones = relationship("SimulacionHidrologica", back_populates="parcela", cascade="all, delete-orphan")


class SueloCultivo(Base):
    __tablename__ = "suelos_cultivos"

    id = Column(Integer, primary_key=True, index=True)
    parcela_id = Column(Integer, ForeignKey("parcelas.id"), nullable=False)
    textura = Column(String(50), nullable=False)  # arenoso, arcilloso, limoso, franco
    grupo_hidrologico = Column(String(5), nullable=False)  # A, B, C, D
    cobertura_vegetal = Column(String(100), nullable=False)
    condicion_hidrologica = Column(String(30), default="buena")  # pobre, regular, buena
    infiltracion_mm_h = Column(Float, nullable=False)
    humedad_antecedente = Column(String(10), default="AMC-II")  # AMC-I, AMC-II, AMC-III
    permeabilidad = Column(String(20), default="media")  # alta, media, baja
    tipo_cultivo = Column(String(100), default="Maíz")
    condicion_superficie = Column(String(50), default="vegetación")  # suelo desnudo, vegetación, caminos
    practica_agricola = Column(String(60), default="labranza convencional")  # labranza convencional, conservación, terrazas
    observaciones = Column(Text, default="")
    created_at = Column(DateTime, default=utcnow)

    parcela = relationship("Parcela", back_populates="suelos")


class EventoPrecipitacion(Base):
    __tablename__ = "eventos_precipitacion"

    id = Column(Integer, primary_key=True, index=True)
    parcela_id = Column(Integer, ForeignKey("parcelas.id"), nullable=False)
    nombre_evento = Column(String(150), nullable=False)
    fecha = Column(String(30), nullable=False)
    precipitacion_mm = Column(Float, nullable=False)
    intensidad_mm_h = Column(Float, nullable=False)
    duracion_horas = Column(Float, nullable=False)
    estacion_nombre = Column(String(120), default="Estación Base Parcela")
    estacion_ubicacion = Column(String(150), default="Sitio experimental")
    es_medido = Column(Boolean, default=True)
    created_at = Column(DateTime, default=utcnow)

    parcela = relationship("Parcela", back_populates="precipitaciones")


class DemTerreno(Base):
    __tablename__ = "dems_terreno"

    id = Column(Integer, primary_key=True, index=True)
    parcela_id = Column(Integer, ForeignKey("parcelas.id"), nullable=False)
    nombre = Column(String(150), nullable=False)
    puntos_json = Column(Text, nullable=False)  # JSON list of {lat, lng, elevacion}
    grid_json = Column(Text, nullable=False)  # JSON 2D matrix of elevations & slopes
    filas = Column(Integer, nullable=False)
    columnas = Column(Integer, nullable=False)
    elev_min = Column(Float, nullable=False)
    elev_max = Column(Float, nullable=False)
    pendiente_media_pct = Column(Float, nullable=False)
    pendiente_max_pct = Column(Float, nullable=False)
    created_at = Column(DateTime, default=utcnow)

    parcela = relationship("Parcela", back_populates="dems")


class SimulacionHidrologica(Base):
    __tablename__ = "simulaciones_hidrologicas"

    id = Column(Integer, primary_key=True, index=True)
    parcela_id = Column(Integer, ForeignKey("parcelas.id"), nullable=False)
    suelo_id = Column(Integer, ForeignKey("suelos_cultivos.id"), nullable=False)
    precipitacion_id = Column(Integer, ForeignKey("eventos_precipitacion.id"), nullable=False)
    numero_curva = Column(Float, nullable=False)
    retencion_potencial_s_mm = Column(Float, nullable=False)
    abstraccion_inicial_ia_mm = Column(Float, nullable=False)
    lluvia_efectiva_pe_mm = Column(Float, nullable=False)
    infiltracion_total_mm = Column(Float, nullable=False)
    volumen_escurrimiento_m3 = Column(Float, nullable=False)
    caudal_pico_m3_s = Column(Float, nullable=False)
    porcentaje_escurrimiento = Column(Float, nullable=False)
    serie_temporal_json = Column(Text, nullable=False)
    created_by = Column(String(64), default="sistema")
    created_at = Column(DateTime, default=utcnow)

    parcela = relationship("Parcela", back_populates="simulaciones")
