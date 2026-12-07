import csv
import io
import openpyxl
from fastapi import APIRouter, Depends
from fastapi.responses import StreamingResponse
from reportlab.lib import colors
from reportlab.lib.pagesizes import landscape, letter
from reportlab.lib.styles import getSampleStyleSheet
from reportlab.platypus import Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle
from sqlalchemy.orm import Session

from app.database import get_db
from app.models import DemTerreno, EventoPrecipitacion, Parcela, SimulacionHidrologica, SueloCultivo, User
from app.modules.auth import ROLES_VALIDOS, require_roles

router = APIRouter(prefix="/api/reportes", tags=["Reportes"])

EXPORT_ROLES = ["Administrador", "Analista hidrológico"]


@router.get("/resumen")
def obtener_resumen(
    db: Session = Depends(get_db),
    _: User = Depends(require_roles(ROLES_VALIDOS)),
):
    sims = db.query(SimulacionHidrologica).order_by(SimulacionHidrologica.id.desc()).all()
    filas = []
    for sim in sims:
        parcela = db.query(Parcela).filter(Parcela.id == sim.parcela_id).first()
        suelo = db.query(SueloCultivo).filter(SueloCultivo.id == sim.suelo_id).first()
        lluvia = db.query(EventoPrecipitacion).filter(EventoPrecipitacion.id == sim.precipitacion_id).first()
        dem = db.query(DemTerreno).filter(DemTerreno.parcela_id == sim.parcela_id).order_by(DemTerreno.id.desc()).first()
        if not (parcela and suelo and lluvia):
            continue
        filas.append(
            {
                "id": sim.id,
                "fecha": sim.created_at.strftime("%Y-%m-%d %H:%M") if sim.created_at else "",
                "parcela": parcela.nombre,
                "area_ha": parcela.area_ha,
                "pendiente_media_pct": dem.pendiente_media_pct if dem else 3.0,
                "elev_min": dem.elev_min if dem else None,
                "elev_max": dem.elev_max if dem else None,
                "suelo": f"{suelo.textura} (Grupo {suelo.grupo_hidrologico})",
                "cobertura": suelo.cobertura_vegetal,
                "practica_agricola": suelo.practica_agricola or "labranza convencional",
                "evento_lluvia": lluvia.nombre_evento,
                "precipitacion_mm": lluvia.precipitacion_mm,
                "intensidad_mm_h": lluvia.intensidad_mm_h,
                "numero_curva": sim.numero_curva,
                "lluvia_efectiva_pe_mm": sim.lluvia_efectiva_pe_mm,
                "infiltracion_total_mm": sim.infiltracion_total_mm,
                "volumen_escurrimiento_m3": sim.volumen_escurrimiento_m3,
                "caudal_pico_m3_s": sim.caudal_pico_m3_s,
                "porcentaje_escurrimiento": sim.porcentaje_escurrimiento,
            }
        )
    return {"total_simulaciones": len(filas), "filas": filas}


@router.get("/export/csv")
def exportar_csv(
    db: Session = Depends(get_db),
    _: User = Depends(require_roles(EXPORT_ROLES)),
):
    resumen = obtener_resumen(db=db)
    output = io.StringIO()
    fieldnames = [
        "id",
        "fecha",
        "parcela",
        "area_ha",
        "pendiente_media_pct",
        "suelo",
        "cobertura",
        "practica_agricola",
        "evento_lluvia",
        "precipitacion_mm",
        "intensidad_mm_h",
        "numero_curva",
        "lluvia_efectiva_pe_mm",
        "infiltracion_total_mm",
        "volumen_escurrimiento_m3",
        "caudal_pico_m3_s",
        "porcentaje_escurrimiento",
    ]
    writer = csv.DictWriter(output, fieldnames=fieldnames, extrasaction="ignore")
    writer.writeheader()
    for row in resumen["filas"]:
        writer.writerow(row)

    output.seek(0)
    return StreamingResponse(
        iter([output.getvalue()]),
        media_type="text/csv; charset=utf-8",
        headers={"Content-Disposition": "attachment; filename=reporte_escurrimiento_scs_cn.csv"},
    )


@router.get("/export/excel")
def exportar_excel(
    db: Session = Depends(get_db),
    _: User = Depends(require_roles(EXPORT_ROLES)),
):
    resumen = obtener_resumen(db=db)
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = "Resumen SCS-CN"

    headers = [
        "ID",
        "Fecha",
        "Parcela",
        "Área (ha)",
        "Pendiente Media (%)",
        "Suelo",
        "Práctica Agrícola",
        "Evento Lluvia",
        "P (mm)",
        "Intensidad (mm/h)",
        "CN",
        "Pe (mm)",
        "Infiltración (mm)",
        "Volumen (m³)",
        "Qp (m³/s)",
        "Escurrimiento (%)",
    ]
    ws.append(headers)
    for r in resumen["filas"]:
        ws.append(
            [
                r["id"],
                r["fecha"],
                r["parcela"],
                r["area_ha"],
                r["pendiente_media_pct"],
                r["suelo"],
                r["practica_agricola"],
                r["evento_lluvia"],
                r["precipitacion_mm"],
                r["intensidad_mm_h"],
                r["numero_curva"],
                r["lluvia_efectiva_pe_mm"],
                r["infiltracion_total_mm"],
                r["volumen_escurrimiento_m3"],
                r["caudal_pico_m3_s"],
                r["porcentaje_escurrimiento"],
            ]
        )

    buf = io.BytesIO()
    wb.save(buf)
    buf.seek(0)
    return StreamingResponse(
        buf,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": "attachment; filename=reporte_escurrimiento_scs_cn.xlsx"},
    )


@router.get("/export/pdf")
def exportar_pdf(
    db: Session = Depends(get_db),
    _: User = Depends(require_roles(EXPORT_ROLES)),
):
    resumen = obtener_resumen(db=db)
    buf = io.BytesIO()
    doc = SimpleDocTemplate(buf, pagesize=landscape(letter), leftMargin=24, rightMargin=24, topMargin=24, bottomMargin=24)
    styles = getSampleStyleSheet()
    elements = [
        Paragraph("HidroAgro MVP — Reporte Técnico de Escurrimiento Superficial (USDA SCS-CN)", styles["Title"]),
        Spacer(1, 8),
        Paragraph(f"Total de simulaciones registradas: {resumen['total_simulaciones']}", styles["Normal"]),
        Spacer(1, 12),
    ]

    table_data = [
        ["ID", "Parcela", "Área (ha)", "Pend. (%)", "Evento Lluvia", "P (mm)", "CN", "Pe (mm)", "Infiltr. (mm)", "Vol. (m³)", "Qp (m³/s)"]
    ]
    for r in resumen["filas"]:
        table_data.append(
            [
                str(r["id"]),
                r["parcela"][:24],
                f"{r['area_ha']:.2f}",
                f"{r['pendiente_media_pct']:.2f}",
                r["evento_lluvia"][:22],
                f"{r['precipitacion_mm']:.1f}",
                f"{r['numero_curva']:.1f}",
                f"{r['lluvia_efectiva_pe_mm']:.2f}",
                f"{r['infiltracion_total_mm']:.2f}",
                f"{r['volumen_escurrimiento_m3']:.1f}",
                f"{r['caudal_pico_m3_s']:.3f}",
            ]
        )

    t = Table(table_data, repeatRows=1)
    t.setStyle(
        TableStyle(
            [
                ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#065f46")),
                ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
                ("FONTSIZE", (0, 0), (-1, -1), 8),
                ("GRID", (0, 0), (-1, -1), 0.5, colors.HexColor("#cbd5e1")),
                ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, colors.HexColor("#f8fafc")]),
                ("ALIGN", (2, 1), (-1, -1), "RIGHT"),
            ]
        )
    )
    elements.append(t)
    doc.build(elements)
    buf.seek(0)
    return StreamingResponse(
        buf,
        media_type="application/pdf",
        headers={"Content-Disposition": "attachment; filename=reporte_escurrimiento_scs_cn.pdf"},
    )
