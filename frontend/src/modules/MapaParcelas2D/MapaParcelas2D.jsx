import { useEffect, useMemo, useRef, useState } from "react";
import L from "leaflet";
import { Camera, MapPin, Pencil, RotateCcw, Save, Trash2, X } from "lucide-react";
import { apiFetch } from "../../api/client";
import { canDeleteParcelas, canEditParcelasSueloLluvia } from "../Auth/LoginView";

function calcularAreaAproximadaHa(coords) {
  if (!coords || coords.length < 3) return 0;
  const lat0 = coords.reduce((acc, p) => acc + p[0], 0) / coords.length;
  const lng0 = coords.reduce((acc, p) => acc + p[1], 0) / coords.length;
  const mPerLat = 111132.92 - 559.82 * Math.cos((2 * lat0 * Math.PI) / 180);
  const mPerLng = 111412.84 * Math.cos((lat0 * Math.PI) / 180);
  const xy = coords.map(([lat, lng]) => [(lng - lng0) * mPerLng, (lat - lat0) * mPerLat]);
  let area2 = 0;
  for (let i = 0; i < xy.length; i++) {
    const [x1, y1] = xy[i];
    const [x2, y2] = xy[(i + 1) % xy.length];
    area2 += x1 * y2 - x2 * y1;
  }
  return Math.abs(area2) / 2 / 10000;
}

export default function MapaParcelas2D({
  user,
  parcelas,
  dems = [],
  selectedParcelaId,
  onSelectParcela,
  onParcelasChange,
}) {
  const mapContainerRef = useRef(null);
  const mapRef = useRef(null);
  const savedLayerRef = useRef(null);
  const spatialLayerRef = useRef(null);
  const drawLayerRef = useRef(null);

  const [capa2d, setCapa2d] = useState("base"); // base | elevacion | pendiente_pct | acumulacion | inundacion | erosion
  const [analisis, setAnalisis] = useState(null);

  const [drawing, setDrawing] = useState(false);
  const [vertices, setVertices] = useState([]);
  const [nombre, setNombre] = useState("");
  const [descripcion, setDescripcion] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const editable = canEditParcelasSueloLluvia(user?.role);
  const deletable = canDeleteParcelas(user?.role);
  const areaPreviewHa = useMemo(() => calcularAreaAproximadaHa(vertices), [vertices]);

  useEffect(() => {
    if (!mapContainerRef.current || mapRef.current) return;

    const map = L.map(mapContainerRef.current, {
      center: [20.5199, -100.8103],
      zoom: 16,
    });

    const osm = L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
      attribution: "&copy; OpenStreetMap",
      maxZoom: 19,
    });
    const satelite = L.tileLayer(
      "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}",
      { attribution: "Esri World Imagery", maxZoom: 19 }
    );
    const topo = L.tileLayer("https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png", {
      attribution: "&copy; OpenTopoMap",
      maxZoom: 17,
    });

    osm.addTo(map);
    L.control.layers({ "Mapa Base (OSM)": osm, "Satélite (Esri)": satelite, "Topográfico": topo }).addTo(map);

    savedLayerRef.current = L.layerGroup().addTo(map);
    spatialLayerRef.current = L.layerGroup().addTo(map);
    drawLayerRef.current = L.layerGroup().addTo(map);
    mapRef.current = map;

    return () => {
      map.remove();
      mapRef.current = null;
    };
  }, []);

  // Click handler for drawing mode
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    const handleClick = (e) => {
      if (!drawing) return;
      const { lat, lng } = e.latlng;
      setVertices((prev) => [...prev, [Number(lat.toFixed(6)), Number(lng.toFixed(6))]]);
    };

    map.on("click", handleClick);
    map.getContainer().style.cursor = drawing ? "crosshair" : "";
    return () => {
      map.off("click", handleClick);
      map.getContainer().style.cursor = "";
    };
  }, [drawing]);

  // Render saved parcels
  useEffect(() => {
    const group = savedLayerRef.current;
    const map = mapRef.current;
    if (!group || !map) return;
    group.clearLayers();

    parcelas.forEach((p) => {
      const isSelected = p.id === selectedParcelaId;
      const poly = L.polygon(p.coordenadas, {
        color: isSelected ? "#059669" : "#0284c7",
        weight: isSelected ? 3 : 2,
        fillOpacity: isSelected ? 0.32 : 0.16,
      });
      poly.bindPopup(
        `<div style="min-width:160px">
          <strong>${p.nombre}</strong><br/>
          <span>Área: ${p.area_ha.toFixed(2)} ha (${p.area_m2.toLocaleString()} m²)</span><br/>
          <small>${p.descripcion || "Sin descripción"}</small>
        </div>`
      );
      poly.on("click", () => onSelectParcela(p.id));
      poly.addTo(group);
    });

    const active = parcelas.find((p) => p.id === selectedParcelaId);
    if (active && active.coordenadas?.length >= 3 && !drawing) {
      map.fitBounds(L.polygon(active.coordenadas).getBounds(), { padding: [35, 35], maxZoom: 17 });
    }
  }, [parcelas, selectedParcelaId, drawing, onSelectParcela]);

  // Cargar análisis espacial cuando cambia el DEM de la parcela seleccionada
  useEffect(() => {
    const activeDem = dems[0];
    if (!activeDem || capa2d === "base") {
      setAnalisis(null);
      return;
    }
    apiFetch(`/dem-3d/${activeDem.id}/analisis-espacial`)
      .then(setAnalisis)
      .catch(() => setAnalisis(null));
  }, [dems, capa2d]);

  // Renderizar capa espacial (celdas, rutas de flujo, depresiones, concentración)
  useEffect(() => {
    const group = spatialLayerRef.current;
    if (!group) return;
    group.clearLayers();
    if (capa2d === "base" || !analisis) return;

    const { rows, cols } = { rows: analisis.filas, cols: analisis.columnas };
    const dlat = (analisis.lat_max - analisis.lat_min) / Math.max(rows - 1, 1);
    const dlng = (analisis.lng_max - analisis.lng_min) / Math.max(cols - 1, 1);
    const activeDem = dems[0];

    const getCellColor = (r, c) => {
      if (capa2d === "inundacion") {
        const v = analisis.riesgo_inundacion[r][c];
        return v === 2 ? "#dc2626" : v === 1 ? "#f59e0b" : "#10b981";
      }
      if (capa2d === "erosion") {
        const v = analisis.riesgo_erosion[r][c];
        return v === 2 ? "#dc2626" : v === 1 ? "#f59e0b" : "#10b981";
      }
      if (capa2d === "acumulacion") {
        const t = Math.log1p(analisis.acumulacion_flujo[r][c]) / Math.log1p(Math.max(analisis.acumulacion_max, 2));
        return `hsl(205, 85%, ${Math.round(88 - t * 55)}%)`;
      }
      if (capa2d === "pendiente_pct") {
        const t = Math.min(1, analisis.pendientes_pct[r][c] / 15);
        return `hsl(${Math.round(120 * (1 - t))}, 80%, 48%)`;
      }
      if (capa2d === "elevacion" && activeDem?.grid?.elevaciones) {
        const e = activeDem.grid.elevaciones[r][c];
        const t = (e - activeDem.elev_min) / Math.max(activeDem.elev_max - activeDem.elev_min, 0.5);
        return `hsl(${Math.round(150 - t * 130)}, 75%, 48%)`;
      }
      return "#10b981";
    };

    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const lat = analisis.lat_min + r * dlat;
        const lng = analisis.lng_min + c * dlng;
        L.rectangle(
          [
            [lat - dlat / 2, lng - dlng / 2],
            [lat + dlat / 2, lng + dlng / 2],
          ],
          { color: "transparent", fillColor: getCellColor(r, c), fillOpacity: 0.45, weight: 0 }
        ).addTo(group);
      }
    }

    (analisis.rutas_flujo || []).forEach((ruta) => {
      L.polyline(
        ruta.map(([lat, lng]) => [lat, lng]),
        { color: "#0284c7", weight: 2.5, opacity: 0.9 }
      ).addTo(group);
    });

    (analisis.depresiones_puntos || []).forEach((pt) => {
      L.circleMarker([pt.lat, pt.lng], {
        radius: 5,
        color: "#7c3aed",
        fillColor: "#a78bfa",
        fillOpacity: 0.9,
      })
        .bindTooltip(`Depresión (${pt.elevacion} m)`)
        .addTo(group);
    });

    (analisis.puntos_concentracion || []).forEach((pt) => {
      L.circleMarker([pt.lat, pt.lng], {
        radius: 6,
        color: "#b91c1c",
        fillColor: "#ef4444",
        fillOpacity: 0.95,
      })
        .bindTooltip(`Concentración flujo (${pt.acumulacion} celdas)`)
        .addTo(group);
    });
  }, [analisis, capa2d, dems]);

  function handleExportMapaPng() {
    const active = parcelas.find((p) => p.id === selectedParcelaId);
    if (!active) return;
    const canvas = document.createElement("canvas");
    canvas.width = 800;
    canvas.height = 560;
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "#f8fafc";
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    const coords = active.coordenadas;
    const lats = coords.map((p) => p[0]);
    const lngs = coords.map((p) => p[1]);
    const minLat = analisis ? Math.min(...lats, analisis.lat_min) : Math.min(...lats);
    const maxLat = analisis ? Math.max(...lats, analisis.lat_max) : Math.max(...lats);
    const minLng = analisis ? Math.min(...lngs, analisis.lng_min) : Math.min(...lngs);
    const maxLng = analisis ? Math.max(...lngs, analisis.lng_max) : Math.max(...lngs);
    const pad = 50;
    const toXY = (lat, lng) => [
      pad + ((lng - minLng) / Math.max(maxLng - minLng, 1e-6)) * (canvas.width - 2 * pad),
      canvas.height - pad - ((lat - minLat) / Math.max(maxLat - minLat, 1e-6)) * (canvas.height - 2 * pad),
    ];

    ctx.beginPath();
    coords.forEach(([lat, lng], i) => {
      const [x, y] = toXY(lat, lng);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.closePath();
    ctx.fillStyle = "rgba(16, 185, 129, 0.2)";
    ctx.fill();
    ctx.strokeStyle = "#059669";
    ctx.lineWidth = 3;
    ctx.stroke();

    if (analisis) {
      ctx.strokeStyle = "#0284c7";
      ctx.lineWidth = 2;
      (analisis.rutas_flujo || []).forEach((ruta) => {
        ctx.beginPath();
        ruta.forEach(([lat, lng], i) => {
          const [x, y] = toXY(lat, lng);
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        });
        ctx.stroke();
      });
      ctx.fillStyle = "#dc2626";
      (analisis.puntos_concentracion || []).forEach((pt) => {
        const [x, y] = toXY(pt.lat, pt.lng);
        ctx.beginPath();
        ctx.arc(x, y, 5, 0, Math.PI * 2);
        ctx.fill();
      });
    }

    ctx.fillStyle = "#0f172a";
    ctx.font = "bold 16px sans-serif";
    ctx.fillText(`${active.nombre} (${active.area_ha.toFixed(2)} ha) — Capa: ${capa2d}`, 24, 28);

    const a = document.createElement("a");
    a.href = canvas.toDataURL("image/png");
    a.download = `mapa_2d_${capa2d}.png`;
    a.click();
  }

  // Render drawing vertices & preview polygon
  useEffect(() => {
    const group = drawLayerRef.current;
    if (!group) return;
    group.clearLayers();

    vertices.forEach((pt, idx) => {
      L.circleMarker(pt, {
        radius: 6,
        color: "#ea580c",
        fillColor: "#fb923c",
        fillOpacity: 1,
      })
        .bindTooltip(`V${idx + 1}`, { direction: "top" })
        .addTo(group);
    });

    if (vertices.length >= 2) {
      L.polyline(vertices, { color: "#ea580c", dashArray: "6,4", weight: 2 }).addTo(group);
    }
    if (vertices.length >= 3) {
      L.polygon(vertices, { color: "#ea580c", fillColor: "#fb923c", fillOpacity: 0.25, weight: 2 }).addTo(group);
    }
  }, [vertices]);

  async function handleSaveParcela(e) {
    e.preventDefault();
    if (vertices.length < 3) {
      setError("Marca al menos 3 vértices en el mapa.");
      return;
    }
    for (let i = 0; i < vertices.length; i++) {
      const [lat, lng] = vertices[i];
      if (Number.isNaN(lat) || lat < -90 || lat > 90 || Number.isNaN(lng) || lng < -180 || lng > 180) {
        setError(`Coordenadas inválidas en vértice ${i + 1} (lat [-90, 90], lng [-180, 180]).`);
        return;
      }
    }
    setSaving(true);
    setError("");
    try {
      const created = await apiFetch("/parcelas", {
        method: "POST",
        body: JSON.stringify({
          nombre,
          descripcion,
          coordenadas: vertices,
        }),
      });
      setDrawing(false);
      setVertices([]);
      setNombre("");
      setDescripcion("");
      await onParcelasChange(created.id);
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(id) {
    if (!window.confirm("¿Eliminar esta parcela y sus registros asociados?")) return;
    try {
      await apiFetch(`/parcelas/${id}`, { method: "DELETE" });
      await onParcelasChange(null);
    } catch (err) {
      setError(err.message);
    }
  }

  return (
    <div className="grid lg:grid-cols-3 gap-5">
      <div className="lg:col-span-2 bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden flex flex-col">
        <div className="px-4 py-3 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2 bg-slate-50">
          <div>
            <h2 className="font-semibold text-slate-800 flex items-center gap-2">
              <MapPin className="w-4 h-4 text-emerald-600" /> Mapa 2D de Parcelas Agrícolas (Leaflet)
            </h2>
            <p className="text-xs text-slate-500">
              {drawing
                ? "Haz clic en el mapa para trazar los vértices del polígono."
                : "Haz clic sobre una parcela para seleccionarla."}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {dems.length > 0 && !drawing && (
              <select
                value={capa2d}
                onChange={(e) => setCapa2d(e.target.value)}
                className="px-2 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-medium"
              >
                <option value="base">Capa: Polígono base</option>
                <option value="elevacion">Capa: Elevación</option>
                <option value="pendiente_pct">Capa: Pendiente (%)</option>
                <option value="acumulacion">Capa: Acumulación flujo (D8)</option>
                <option value="inundacion">Capa: Riesgo Inundación</option>
                <option value="erosion">Capa: Riesgo Erosión</option>
              </select>
            )}
            {!drawing && selectedParcelaId && (
              <button
                type="button"
                onClick={handleExportMapaPng}
                className="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-900 text-white text-xs font-semibold flex items-center gap-1 cursor-pointer"
              >
                <Camera className="w-3.5 h-3.5" /> Exportar mapa (PNG)
              </button>
            )}
            {editable && !drawing && (
            <button
              type="button"
              onClick={() => {
                setDrawing(true);
                setVertices([]);
                setError("");
              }}
              className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
            >
              <Pencil className="w-3.5 h-3.5" /> Dibujar nueva parcela
            </button>
            )}
          </div>
          {drawing && (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setVertices((v) => v.slice(0, -1))}
                disabled={vertices.length === 0}
                className="px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-slate-700 text-xs hover:bg-slate-100 disabled:opacity-50 flex items-center gap-1 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" /> Deshacer
              </button>
              <button
                type="button"
                onClick={() => {
                  setDrawing(false);
                  setVertices([]);
                }}
                className="px-2.5 py-1.5 rounded-lg border border-red-200 bg-red-50 text-red-700 text-xs hover:bg-red-100 flex items-center gap-1 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" /> Cancelar
              </button>
            </div>
          )}
        </div>
        <div ref={mapContainerRef} className="w-full h-[460px]" />
      </div>

      <div className="space-y-4">
        {drawing ? (
          <form
            onSubmit={handleSaveParcela}
            className="bg-white rounded-xl border border-orange-200 shadow-sm p-4 space-y-3"
          >
            <h3 className="font-semibold text-slate-800 text-sm">Guardar nueva parcela</h3>
            <div className="p-2.5 rounded-lg bg-orange-50 border border-orange-200 text-xs text-orange-900">
              <div>Vértices marcados: <strong>{vertices.length}</strong></div>
              <div>
                Área estimada: <strong>{areaPreviewHa.toFixed(3)} ha</strong> ({(areaPreviewHa * 10000).toFixed(0)} m²)
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Nombre de la parcela</label>
              <input
                type="text"
                value={nombre}
                onChange={(e) => setNombre(e.target.value)}
                placeholder="Ej. Lote Norte - Temporal"
                className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
                required
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Descripción</label>
              <textarea
                rows={2}
                value={descripcion}
                onChange={(e) => setDescripcion(e.target.value)}
                placeholder="Pendiente, cultivo actual, observaciones..."
                className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
              />
            </div>
            {error && <p className="text-xs text-red-600">{error}</p>}
            <button
              type="submit"
              disabled={saving || vertices.length < 3}
              className="w-full py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold disabled:opacity-50 flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Save className="w-4 h-4" /> {saving ? "Guardando..." : "Guardar parcela"}
            </button>
          </form>
        ) : (
          <div className="bg-white rounded-xl border border-slate-200 shadow-sm p-4">
            <h3 className="font-semibold text-slate-800 text-sm mb-3">
              Parcelas registradas ({parcelas.length})
            </h3>
            <div className="space-y-2 max-h-[410px] overflow-y-auto pr-1">
              {parcelas.map((p) => {
                const active = p.id === selectedParcelaId;
                return (
                  <div
                    key={p.id}
                    onClick={() => onSelectParcela(p.id)}
                    className={`p-3 rounded-lg border cursor-pointer transition ${
                      active
                        ? "border-emerald-500 bg-emerald-50/70"
                        : "border-slate-200 hover:border-slate-300 bg-white"
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="font-semibold text-sm text-slate-900">{p.nombre}</div>
                        <div className="text-xs text-emerald-700 font-medium mt-0.5">
                          {p.area_ha.toFixed(2)} ha · {p.area_m2.toLocaleString()} m²
                        </div>
                      </div>
                      {deletable && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleDelete(p.id);
                          }}
                          className="text-slate-400 hover:text-red-600 p-1"
                          title="Eliminar parcela"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                    {p.descripcion && (
                      <p className="text-xs text-slate-500 mt-1 line-clamp-2">{p.descripcion}</p>
                    )}
                    <p className="text-[11px] text-slate-400 mt-1 font-mono">
                      Centroide: {p.centroide_lat}, {p.centroide_lng}
                    </p>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
