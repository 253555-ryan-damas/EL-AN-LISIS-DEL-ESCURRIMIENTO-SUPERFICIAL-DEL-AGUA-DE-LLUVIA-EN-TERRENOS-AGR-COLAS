import { useEffect, useState } from "react";
import { CloudRain, Layers, Pencil, Plus, Upload, X } from "lucide-react";
import { apiFetch } from "../../api/client";
import { canEditParcelasSueloLluvia } from "../Auth/LoginView";

const INITIAL_SOIL = {
  textura: "franco",
  cobertura_vegetal: "Cultivo en hilera (maíz/sorgo)",
  condicion_hidrologica: "buena",
  infiltracion_mm_h: "18.5",
  humedad_antecedente: "AMC-II",
  permeabilidad: "media",
  tipo_cultivo: "Maíz",
  condicion_superficie: "vegetación",
  practica_agricola: "labranza convencional",
  observaciones: "",
};

export default function DatosSueloLluvia({ user, parcela, suelos, lluvias, onRefresh }) {
  const [catalogos, setCatalogos] = useState(null);
  const [soilForm, setSoilForm] = useState(INITIAL_SOIL);
  const [editingSoilId, setEditingSoilId] = useState(null);

  const [rainForm, setRainForm] = useState({
    nombre_evento: "",
    fecha: "2026-09-15",
    precipitacion_mm: "55",
    duracion_horas: "1.5",
    intensidad_mm_h: "",
    estacion_nombre: "Estación Base Parcela",
    estacion_ubicacion: "Sitio experimental",
  });

  const [rainFile, setRainFile] = useState(null);
  const [filtroTipo, setFiltroTipo] = useState("todos"); // todos | dia | mes | anio
  const [filtroValor, setFiltroValor] = useState("");
  const [filteredLluvias, setFilteredLluvias] = useState(lluvias);

  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");

  const editable = canEditParcelasSueloLluvia(user?.role);

  useEffect(() => {
    apiFetch("/suelos-cultivos/catalogos").then(setCatalogos).catch(() => {});
  }, []);

  useEffect(() => {
    setFilteredLluvias(lluvias);
  }, [lluvias]);

  async function handleFilterRain(e) {
    e.preventDefault();
    if (!parcela) return;
    setErr("");
    try {
      const params = new URLSearchParams({ parcela_id: String(parcela.id) });
      if (filtroTipo !== "todos" && filtroValor.trim()) {
        params.set(filtroTipo, filtroValor.trim());
      }
      const data = await apiFetch(`/precipitacion?${params.toString()}`);
      setFilteredLluvias(data);
    } catch (error) {
      setErr(error.message);
    }
  }

  async function handleSaveSoil(e) {
    e.preventDefault();
    if (!parcela) return;
    setErr("");
    setMsg("");
    try {
      const payload = {
        parcela_id: parcela.id,
        ...soilForm,
        infiltracion_mm_h: Number(soilForm.infiltracion_mm_h),
      };
      if (editingSoilId) {
        await apiFetch(`/suelos-cultivos/${editingSoilId}`, {
          method: "PUT",
          body: JSON.stringify(payload),
        });
        setMsg("Perfil de suelo actualizado.");
      } else {
        await apiFetch("/suelos-cultivos", {
          method: "POST",
          body: JSON.stringify(payload),
        });
        setMsg("Perfil de suelo y cobertura registrado.");
      }
      setEditingSoilId(null);
      setSoilForm(INITIAL_SOIL);
      await onRefresh();
    } catch (error) {
      setErr(error.message);
    }
  }

  function startEditSoil(s) {
    setEditingSoilId(s.id);
    setSoilForm({
      textura: s.textura,
      cobertura_vegetal: s.cobertura_vegetal,
      condicion_hidrologica: s.condicion_hidrologica,
      infiltracion_mm_h: String(s.infiltracion_mm_h),
      humedad_antecedente: s.humedad_antecedente,
      permeabilidad: s.permeabilidad || "media",
      tipo_cultivo: s.tipo_cultivo || "Maíz",
      condicion_superficie: s.condicion_superficie || "vegetación",
      practica_agricola: s.practica_agricola || "labranza convencional",
      observaciones: s.observaciones || "",
    });
  }

  async function handleAddRain(e) {
    e.preventDefault();
    if (!parcela) return;
    setErr("");
    setMsg("");
    try {
      await apiFetch("/precipitacion", {
        method: "POST",
        body: JSON.stringify({
          parcela_id: parcela.id,
          nombre_evento: rainForm.nombre_evento,
          fecha: rainForm.fecha,
          precipitacion_mm: Number(rainForm.precipitacion_mm),
          duracion_horas: Number(rainForm.duracion_horas),
          intensidad_mm_h: rainForm.intensidad_mm_h ? Number(rainForm.intensidad_mm_h) : null,
          estacion_nombre: rainForm.estacion_nombre,
          estacion_ubicacion: rainForm.estacion_ubicacion,
        }),
      });
      setRainForm({ ...rainForm, nombre_evento: "", intensidad_mm_h: "" });
      setMsg("Evento de precipitación registrado.");
      await onRefresh();
    } catch (error) {
      setErr(error.message);
    }
  }

  async function handleImportRain(e) {
    e.preventDefault();
    if (!parcela || !rainFile) return;
    setErr("");
    setMsg("");
    try {
      const fd = new FormData();
      fd.append("parcela_id", String(parcela.id));
      fd.append("archivo", rainFile);
      const imported = await apiFetch("/precipitacion/import", { method: "POST", body: fd });
      setRainFile(null);
      setMsg(`Se importaron ${imported.length} eventos de precipitación.`);
      await onRefresh();
    } catch (error) {
      setErr(error.message);
    }
  }

  if (!parcela) {
    return (
      <div className="bg-white rounded-xl border border-slate-200 p-8 text-center text-slate-500 text-sm">
        Selecciona o dibuja una parcela en el Mapa 2D primero.
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {(msg || err) && (
        <div
          className={`px-4 py-2.5 rounded-lg text-xs border ${
            err ? "bg-red-50 border-red-200 text-red-700" : "bg-emerald-50 border-emerald-200 text-emerald-800"
          }`}
        >
          {err || msg}
        </div>
      )}

      <div className="grid lg:grid-cols-2 gap-6">
        {/* Suelo y Cobertura */}
        <div className="bg-white rounded-xl border border-slate-200 shadow-sm p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="font-semibold text-slate-800 flex items-center gap-2">
              <Layers className="w-4 h-4 text-amber-600" /> Suelo, Cultivo y Prácticas
            </h3>
            <span className="text-[11px] px-2 py-0.5 rounded-full bg-sky-100 text-sky-800 font-medium">
              Datos medidos / campo
            </span>
          </div>

          {editable && (
            <form onSubmit={handleSaveSoil} className="grid sm:grid-cols-2 gap-3 p-3.5 rounded-lg bg-slate-50 border border-slate-200">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Textura del suelo</label>
                <select
                  value={soilForm.textura}
                  onChange={(e) => setSoilForm({ ...soilForm, textura: e.target.value })}
                  className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg text-sm bg-white"
                >
                  {(catalogos?.texturas || ["arenoso", "franco", "limoso", "arcilloso"]).map((t) => (
                    <option key={t} value={t}>
                      {t.charAt(0).toUpperCase() + t.slice(1)}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Permeabilidad</label>
                <select
                  value={soilForm.permeabilidad}
                  onChange={(e) => setSoilForm({ ...soilForm, permeabilidad: e.target.value })}
                  className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg text-sm bg-white"
                >
                  <option value="alta">Alta</option>
                  <option value="media">Media</option>
                  <option value="baja">Baja</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Tipo de cultivo</label>
                <input
                  type="text"
                  value={soilForm.tipo_cultivo}
                  onChange={(e) => setSoilForm({ ...soilForm, tipo_cultivo: e.target.value })}
                  className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg text-sm bg-white"
                  required
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Infiltración (mm/h)</label>
                <input
                  type="number"
                  step="0.1"
                  min="0.1"
                  value={soilForm.infiltracion_mm_h}
                  onChange={(e) => setSoilForm({ ...soilForm, infiltracion_mm_h: e.target.value })}
                  className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg text-sm bg-white"
                  required
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-slate-700 mb-1">Cobertura vegetal (SCS-CN)</label>
                <select
                  value={soilForm.cobertura_vegetal}
                  onChange={(e) => setSoilForm({ ...soilForm, cobertura_vegetal: e.target.value })}
                  className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg text-sm bg-white"
                >
                  {(catalogos?.coberturas || [soilForm.cobertura_vegetal]).map((c) => (
                    <option key={c} value={c}>{c}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Condición de superficie</label>
                <select
                  value={soilForm.condicion_superficie}
                  onChange={(e) => setSoilForm({ ...soilForm, condicion_superficie: e.target.value })}
                  className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg text-sm bg-white"
                >
                  <option value="vegetación">Vegetación</option>
                  <option value="suelo desnudo">Suelo desnudo</option>
                  <option value="caminos">Caminos / compactado</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Práctica agrícola (ajusta CN)</label>
                <select
                  value={soilForm.practica_agricola}
                  onChange={(e) => setSoilForm({ ...soilForm, practica_agricola: e.target.value })}
                  className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg text-sm bg-white"
                >
                  <option value="labranza convencional">Labranza convencional</option>
                  <option value="conservación">Labranza de conservación (-3 CN)</option>
                  <option value="terrazas">Terrazas / curvas a nivel (-6 CN)</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Condición hidrológica</label>
                <select
                  value={soilForm.condicion_hidrologica}
                  onChange={(e) => setSoilForm({ ...soilForm, condicion_hidrologica: e.target.value })}
                  className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg text-sm bg-white"
                >
                  <option value="buena">Buena</option>
                  <option value="regular">Regular</option>
                  <option value="pobre">Pobre</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Humedad antecedente</label>
                <select
                  value={soilForm.humedad_antecedente}
                  onChange={(e) => setSoilForm({ ...soilForm, humedad_antecedente: e.target.value })}
                  className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg text-sm bg-white"
                >
                  <option value="AMC-I">AMC-I (Seco)</option>
                  <option value="AMC-II">AMC-II (Normal)</option>
                  <option value="AMC-III">AMC-III (Húmedo)</option>
                </select>
              </div>
              <div className="sm:col-span-2 flex justify-end gap-2">
                {editingSoilId && (
                  <button
                    type="button"
                    onClick={() => {
                      setEditingSoilId(null);
                      setSoilForm(INITIAL_SOIL);
                    }}
                    className="px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-slate-700 text-xs flex items-center gap-1 cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" /> Cancelar edición
                  </button>
                )}
                <button
                  type="submit"
                  className="px-3.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold flex items-center gap-1 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" /> {editingSoilId ? "Guardar cambios" : "Registrar suelo"}
                </button>
              </div>
            </form>
          )}

          <div className="space-y-2 max-h-72 overflow-y-auto">
            {suelos.map((s) => (
              <div key={s.id} className="p-3 rounded-lg border border-slate-200 text-xs flex justify-between items-start gap-2">
                <div>
                  <div className="font-semibold text-slate-800 capitalize">
                    Suelo {s.textura} (Grupo {s.grupo_hidrologico}) · Permeabilidad {s.permeabilidad || "media"}
                  </div>
                  <div className="text-slate-600 mt-0.5">
                    Cultivo: <strong>{s.tipo_cultivo || "Maíz"}</strong> · {s.cobertura_vegetal}
                  </div>
                  <div className="text-slate-500 mt-0.5">
                    Superficie: {s.condicion_superficie || "vegetación"} · Práctica: {s.practica_agricola || "labranza convencional"} · Infiltración:{" "}
                    <strong>{s.infiltracion_mm_h} mm/h</strong> ({s.humedad_antecedente})
                  </div>
                </div>
                {editable && (
                  <button
                    type="button"
                    onClick={() => startEditSoil(s)}
                    className="p-1.5 rounded border border-slate-200 text-slate-500 hover:text-emerald-700 hover:border-emerald-300 cursor-pointer"
                    title="Editar suelo"
                  >
                    <Pencil className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>

        {/* Precipitación */}
        <div className="bg-white rounded-xl border border-slate-200 shadow-sm p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="font-semibold text-slate-800 flex items-center gap-2">
              <CloudRain className="w-4 h-4 text-sky-600" /> Eventos de Precipitación
            </h3>
            <span className="text-[11px] px-2 py-0.5 rounded-full bg-sky-100 text-sky-800 font-medium">
              Datos medidos
            </span>
          </div>

          {editable && (
            <>
              <form onSubmit={handleAddRain} className="grid sm:grid-cols-2 gap-3 p-3.5 rounded-lg bg-slate-50 border border-slate-200">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-slate-700 mb-1">Nombre del evento</label>
                  <input
                    type="text"
                    value={rainForm.nombre_evento}
                    onChange={(e) => setRainForm({ ...rainForm, nombre_evento: e.target.value })}
                    placeholder="Ej. Tormenta vespertina septiembre"
                    className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg text-sm bg-white"
                    required
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Fecha</label>
                  <input
                    type="date"
                    value={rainForm.fecha}
                    onChange={(e) => setRainForm({ ...rainForm, fecha: e.target.value })}
                    className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg text-sm bg-white"
                    required
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Lámina total (mm)</label>
                  <input
                    type="number"
                    step="0.1"
                    min="0.1"
                    value={rainForm.precipitacion_mm}
                    onChange={(e) => setRainForm({ ...rainForm, precipitacion_mm: e.target.value })}
                    className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg text-sm bg-white"
                    required
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Duración (horas)</label>
                  <input
                    type="number"
                    step="0.1"
                    min="0.1"
                    value={rainForm.duracion_horas}
                    onChange={(e) => setRainForm({ ...rainForm, duracion_horas: e.target.value })}
                    className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg text-sm bg-white"
                    required
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Intensidad (mm/h, opcional)</label>
                  <input
                    type="number"
                    step="0.1"
                    min="0.1"
                    placeholder="Auto (mm / h)"
                    value={rainForm.intensidad_mm_h}
                    onChange={(e) => setRainForm({ ...rainForm, intensidad_mm_h: e.target.value })}
                    className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg text-sm bg-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Estación meteorológica</label>
                  <input
                    type="text"
                    value={rainForm.estacion_nombre}
                    onChange={(e) => setRainForm({ ...rainForm, estacion_nombre: e.target.value })}
                    className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg text-sm bg-white"
                    required
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Ubicación de estación</label>
                  <input
                    type="text"
                    value={rainForm.estacion_ubicacion}
                    onChange={(e) => setRainForm({ ...rainForm, estacion_ubicacion: e.target.value })}
                    className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg text-sm bg-white"
                    required
                  />
                </div>
                <div className="sm:col-span-2 flex justify-end">
                  <button
                    type="submit"
                    className="px-3.5 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-700 text-white text-xs font-semibold flex items-center gap-1 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" /> Registrar evento
                  </button>
                </div>
              </form>

              <form onSubmit={handleImportRain} className="flex flex-wrap items-center gap-2 p-2.5 rounded-lg bg-sky-50/70 border border-sky-200 text-xs">
                <Upload className="w-4 h-4 text-sky-700 shrink-0" />
                <input
                  type="file"
                  accept=".csv,.xlsx"
                  onChange={(e) => setRainFile(e.target.files?.[0] || null)}
                  className="flex-1 text-xs text-slate-600 file:mr-2 file:py-1 file:px-2 file:rounded file:border-0 file:bg-white file:text-slate-700"
                />
                <button
                  type="submit"
                  disabled={!rainFile}
                  className="px-3 py-1 rounded bg-sky-700 text-white font-semibold disabled:opacity-50 cursor-pointer"
                >
                  Importar CSV/Excel
                </button>
              </form>
            </>
          )}

          {/* Filtros por día, mes o año */}
          <form onSubmit={handleFilterRain} className="flex flex-wrap items-center gap-2 text-xs">
            <select
              value={filtroTipo}
              onChange={(e) => {
                setFiltroTipo(e.target.value);
                setFiltroValor("");
              }}
              className="px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white"
            >
              <option value="todos">Todos los eventos</option>
              <option value="dia">Filtrar por día (YYYY-MM-DD)</option>
              <option value="mes">Filtrar por mes (YYYY-MM)</option>
              <option value="anio">Filtrar por año (YYYY)</option>
            </select>
            {filtroTipo !== "todos" && (
              <input
                type="text"
                value={filtroValor}
                onChange={(e) => setFiltroValor(e.target.value)}
                placeholder={filtroTipo === "dia" ? "2026-08-22" : filtroTipo === "mes" ? "2026-08" : "2026"}
                className="px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white w-36"
              />
            )}
            <button
              type="submit"
              className="px-3 py-1.5 rounded-lg border border-slate-300 bg-slate-100 hover:bg-slate-200 font-medium cursor-pointer"
            >
              Aplicar filtro
            </button>
          </form>

          <div className="space-y-2 max-h-60 overflow-y-auto">
            {filteredLluvias.map((ev) => (
              <div key={ev.id} className="p-3 rounded-lg border border-slate-200 text-xs flex justify-between items-center gap-2">
                <div>
                  <div className="font-semibold text-slate-800">{ev.nombre_evento}</div>
                  <div className="text-slate-500 mt-0.5">
                    {ev.fecha} · {ev.duracion_horas} h · {ev.intensidad_mm_h} mm/h
                  </div>
                  <div className="text-[11px] text-slate-400">
                    Estación: {ev.estacion_nombre || "Estación Base"} ({ev.estacion_ubicacion || "Sitio experimental"})
                  </div>
                </div>
                <div className="text-right">
                  <span className="px-2.5 py-1 rounded-md bg-sky-50 text-sky-800 font-bold text-sm">
                    {ev.precipitacion_mm} mm
                  </span>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
