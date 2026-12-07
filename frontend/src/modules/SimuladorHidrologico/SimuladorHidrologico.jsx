import { useEffect, useState } from "react";
import { Activity, Calculator, GitCompare, Play } from "lucide-react";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { apiFetch } from "../../api/client";
import { canUploadDemAndSimulate } from "../Auth/LoginView";

export default function SimuladorHidrologico({
  user,
  parcela,
  suelos,
  lluvias,
  simulaciones,
  onSimulacionCreada,
}) {
  const [sueloId, setSueloId] = useState("");
  const [lluviaId, setLluviaId] = useState("");
  const [running, setRunning] = useState(false);
  const [comparing, setComparing] = useState(false);
  const [comparacion, setComparacion] = useState(null);
  const [error, setError] = useState("");
  const [activeSim, setActiveSim] = useState(null);

  const editable = canUploadDemAndSimulate(user?.role);

  useEffect(() => {
    if (suelos.length > 0 && !suelos.some((s) => String(s.id) === String(sueloId))) {
      setSueloId(String(suelos[0].id));
    }
  }, [suelos, sueloId]);

  useEffect(() => {
    if (lluvias.length > 0 && !lluvias.some((l) => String(l.id) === String(lluviaId))) {
      setLluviaId(String(lluvias[0].id));
    }
  }, [lluvias, lluviaId]);

  useEffect(() => {
    if (simulaciones.length > 0) {
      setActiveSim(simulaciones[0]);
    } else {
      setActiveSim(null);
    }
  }, [simulaciones]);

  async function handleRun(e) {
    e.preventDefault();
    if (!parcela || !sueloId || !lluviaId) return;
    setError("");
    setRunning(true);
    try {
      const res = await apiFetch("/hidrologia/simular", {
        method: "POST",
        body: JSON.stringify({
          parcela_id: parcela.id,
          suelo_id: Number(sueloId),
          precipitacion_id: Number(lluviaId),
        }),
      });
      setActiveSim(res);
      await onSimulacionCreada();
    } catch (err) {
      setError(err.message);
    } finally {
      setRunning(false);
    }
  }

  async function handleCompare() {
    if (!parcela || !sueloId) return;
    setError("");
    setComparing(true);
    try {
      const res = await apiFetch("/hidrologia/comparar", {
        method: "POST",
        body: JSON.stringify({
          parcela_id: parcela.id,
          suelo_id: Number(sueloId),
          duracion_horas: 1.5,
        }),
      });
      setComparacion(res);
    } catch (err) {
      setError(err.message);
    } finally {
      setComparing(false);
    }
  }

  if (!parcela) {
    return (
      <div className="bg-white rounded-xl border border-slate-200 p-8 text-center text-slate-500 text-sm">
        Selecciona una parcela en el Mapa 2D para ejecutar simulaciones.
      </div>
    );
  }

  const barData = activeSim
    ? [
        {
          concepto: "Balance hídrico (mm)",
          "Precipitación medida": activeSim.datos_medidos.precipitacion_mm,
          "Escurrimiento estimado (Pe)": activeSim.resultados_estimados.lluvia_efectiva_pe_mm,
          "Infiltración estimada (F)": activeSim.resultados_estimados.infiltracion_total_mm,
        },
      ]
    : [];

  return (
    <div className="space-y-6">
      <div className="bg-white rounded-xl border border-slate-200 shadow-sm p-5">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
          <div>
            <h2 className="font-semibold text-slate-800 flex items-center gap-2">
              <Calculator className="w-4 h-4 text-emerald-600" /> Simulador Hidrológico (Método USDA SCS-CN)
            </h2>
            <p className="text-xs text-slate-500">
              Calcula lluvia efectiva, infiltración y volumen de escurrimiento superficial para{" "}
              <strong>{parcela.nombre}</strong> ({parcela.area_ha.toFixed(2)} ha).
            </p>
          </div>
        </div>

        <form onSubmit={handleRun} className="grid md:grid-cols-3 gap-3 items-end">
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Perfil de suelo y cobertura
            </label>
            <select
              value={sueloId}
              onChange={(e) => setSueloId(e.target.value)}
              className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white"
              required
            >
              {suelos.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.textura} (Grupo {s.grupo_hidrologico}) — {s.cobertura_vegetal} [{s.humedad_antecedente}]
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Evento de precipitación
            </label>
            <select
              value={lluviaId}
              onChange={(e) => setLluviaId(e.target.value)}
              className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white"
              required
            >
              {lluvias.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.nombre_evento} — {l.precipitacion_mm} mm ({l.duracion_horas} h)
                </option>
              ))}
            </select>
          </div>

          <div className="flex flex-wrap gap-2">
            {editable ? (
              <>
                <button
                  type="submit"
                  disabled={running || suelos.length === 0 || lluvias.length === 0}
                  className="flex-1 py-2 px-3 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold flex items-center justify-center gap-1.5 disabled:opacity-50 cursor-pointer"
                >
                  <Play className="w-3.5 h-3.5" />
                  {running ? "Calculando..." : "Ejecutar SCS-CN"}
                </button>
                <button
                  type="button"
                  onClick={handleCompare}
                  disabled={comparing || suelos.length === 0}
                  className="py-2 px-3 rounded-lg bg-sky-600 hover:bg-sky-700 text-white text-xs font-semibold flex items-center justify-center gap-1.5 disabled:opacity-50 cursor-pointer"
                >
                  <GitCompare className="w-3.5 h-3.5" />
                  {comparing ? "Comparando..." : "Comparar Baja / Media / Alta intensidad"}
                </button>
              </>
            ) : (
              <div className="w-full text-xs text-slate-500 bg-slate-100 px-3 py-2 rounded-lg text-center">
                Modo solo consulta
              </div>
            )}
          </div>
        </form>
        {error && <p className="text-xs text-red-600 mt-2">{error}</p>}
      </div>

      {comparacion && (
        <div className="bg-white rounded-xl border border-sky-200 shadow-sm p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="font-semibold text-slate-800 text-sm">
                Comparador de Escenarios (Baja 20 mm / Media 50 mm / Alta 90 mm)
              </h3>
              <p className="text-xs text-slate-500">
                Parcela: {comparacion.parcela} ({comparacion.area_ha} ha) · CN={comparacion.numero_curva} · Práctica:{" "}
                {comparacion.practica_agricola}
              </p>
            </div>
            <span className="px-2.5 py-0.5 rounded-full bg-amber-100 text-amber-800 text-[11px] font-semibold">
              Resultados estimados
            </span>
          </div>

          <div className="grid lg:grid-cols-2 gap-5 items-center">
            <div className="overflow-x-auto border border-slate-200 rounded-lg">
              <table className="w-full text-xs text-left">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                  <tr>
                    <th className="px-3 py-2 font-semibold">Escenario</th>
                    <th className="px-3 py-2 font-semibold text-right">P (mm)</th>
                    <th className="px-3 py-2 font-semibold text-right">Pe (mm)</th>
                    <th className="px-3 py-2 font-semibold text-right">Infiltr. (mm)</th>
                    <th className="px-3 py-2 font-semibold text-right">Volumen (m³)</th>
                    <th className="px-3 py-2 font-semibold text-right">Qp (m³/s)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {comparacion.escenarios.map((esc) => (
                    <tr key={esc.escenario}>
                      <td className="px-3 py-2 font-semibold text-slate-800">{esc.escenario}</td>
                      <td className="px-3 py-2 text-right font-mono">{esc.precipitacion_mm}</td>
                      <td className="px-3 py-2 text-right font-semibold text-orange-700">{esc.lluvia_efectiva_pe_mm}</td>
                      <td className="px-3 py-2 text-right font-semibold text-emerald-700">{esc.infiltracion_total_mm}</td>
                      <td className="px-3 py-2 text-right font-semibold">{esc.volumen_escurrimiento_m3.toLocaleString()}</td>
                      <td className="px-3 py-2 text-right font-mono">{esc.caudal_pico_m3_s}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="h-56">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={comparacion.escenarios}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                  <XAxis dataKey="escenario" tick={{ fontSize: 11 }} />
                  <YAxis unit=" mm" tick={{ fontSize: 11 }} />
                  <Tooltip />
                  <Legend wrapperStyle={{ fontSize: 11 }} />
                  <Bar dataKey="precipitacion_mm" name="Precipitación (mm)" fill="#0284c7" radius={[3, 3, 0, 0]} />
                  <Bar dataKey="lluvia_efectiva_pe_mm" name="Escurrimiento Pe (mm)" fill="#ea580c" radius={[3, 3, 0, 0]} />
                  <Bar dataKey="infiltracion_total_mm" name="Infiltración (mm)" fill="#059669" radius={[3, 3, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>
        </div>
      )}

      {activeSim && (
        <>
          <div className="grid lg:grid-cols-2 gap-5">
            {/* Datos medidos */}
            <div className="bg-white rounded-xl border border-sky-200 shadow-sm p-5">
              <div className="flex items-center justify-between mb-3">
                <h3 className="font-semibold text-slate-800 text-sm">Entradas de la simulación</h3>
                <span className="px-2.5 py-0.5 rounded-full bg-sky-100 text-sky-800 text-[11px] font-semibold">
                  Datos medidos
                </span>
              </div>
              <dl className="grid grid-cols-2 gap-3 text-xs">
                <div className="p-2.5 rounded-lg bg-slate-50">
                  <dt className="text-slate-500">Área de parcela</dt>
                  <dd className="font-bold text-slate-900 mt-0.5">
                    {activeSim.datos_medidos.area_ha} ha ({activeSim.datos_medidos.area_m2.toLocaleString()} m²)
                  </dd>
                </div>
                <div className="p-2.5 rounded-lg bg-slate-50">
                  <dt className="text-slate-500">Pendiente media (DEM)</dt>
                  <dd className="font-bold text-slate-900 mt-0.5">
                    {activeSim.datos_medidos.pendiente_media_pct} %
                  </dd>
                </div>
                <div className="p-2.5 rounded-lg bg-slate-50">
                  <dt className="text-slate-500">Suelo e infiltración base</dt>
                  <dd className="font-bold text-slate-900 mt-0.5 capitalize">
                    {activeSim.datos_medidos.textura_suelo} ({activeSim.datos_medidos.infiltracion_base_mm_h} mm/h)
                  </dd>
                </div>
                <div className="p-2.5 rounded-lg bg-slate-50">
                  <dt className="text-slate-500">Cobertura vegetal</dt>
                  <dd className="font-bold text-slate-900 mt-0.5">{activeSim.datos_medidos.cobertura_vegetal}</dd>
                </div>
                <div className="p-2.5 rounded-lg bg-sky-50 border border-sky-100">
                  <dt className="text-sky-700">Precipitación total (P)</dt>
                  <dd className="font-bold text-sky-900 text-base mt-0.5">
                    {activeSim.datos_medidos.precipitacion_mm} mm
                  </dd>
                </div>
                <div className="p-2.5 rounded-lg bg-sky-50 border border-sky-100">
                  <dt className="text-sky-700">Intensidad / Duración</dt>
                  <dd className="font-bold text-sky-900 mt-0.5">
                    {activeSim.datos_medidos.intensidad_mm_h} mm/h · {activeSim.datos_medidos.duracion_horas} h
                  </dd>
                </div>
              </dl>
            </div>

            {/* Resultados estimados */}
            <div className="bg-white rounded-xl border border-emerald-200 shadow-sm p-5">
              <div className="flex items-center justify-between mb-3">
                <h3 className="font-semibold text-slate-800 text-sm">Balance Hidrológico (USDA SCS-CN)</h3>
                <span className="px-2.5 py-0.5 rounded-full bg-amber-100 text-amber-800 text-[11px] font-semibold">
                  Resultados estimados
                </span>
              </div>
              <dl className="grid grid-cols-2 gap-3 text-xs">
                <div className="p-2.5 rounded-lg bg-emerald-50 border border-emerald-100">
                  <dt className="text-emerald-700">Lluvia efectiva / Escurrimiento (Pe)</dt>
                  <dd className="font-bold text-emerald-900 text-base mt-0.5">
                    {activeSim.resultados_estimados.lluvia_efectiva_pe_mm} mm (
                    {activeSim.resultados_estimados.porcentaje_escurrimiento}%)
                  </dd>
                </div>
                <div className="p-2.5 rounded-lg bg-emerald-50 border border-emerald-100">
                  <dt className="text-emerald-700">Volumen de escurrimiento</dt>
                  <dd className="font-bold text-emerald-900 text-base mt-0.5">
                    {activeSim.resultados_estimados.volumen_escurrimiento_m3.toLocaleString()} m³
                  </dd>
                </div>
                <div className="p-2.5 rounded-lg bg-slate-50">
                  <dt className="text-slate-500">Infiltración total estimada (F)</dt>
                  <dd className="font-bold text-slate-900 mt-0.5">
                    {activeSim.resultados_estimados.infiltracion_total_mm} mm
                  </dd>
                </div>
                <div className="p-2.5 rounded-lg bg-slate-50">
                  <dt className="text-slate-500">Caudal pico estimado (qp)</dt>
                  <dd className="font-bold text-slate-900 mt-0.5">
                    {activeSim.resultados_estimados.caudal_pico_m3_s} m³/s
                  </dd>
                </div>
                <div className="p-2.5 rounded-lg bg-slate-50">
                  <dt className="text-slate-500">Número de Curva (CN)</dt>
                  <dd className="font-bold text-slate-900 mt-0.5">
                    {activeSim.resultados_estimados.numero_curva} (Grupo{" "}
                    {activeSim.resultados_estimados.grupo_hidrologico},{" "}
                    {activeSim.resultados_estimados.humedad_antecedente})
                  </dd>
                </div>
                <div className="p-2.5 rounded-lg bg-slate-50">
                  <dt className="text-slate-500">Retención S / Abstracción Ia</dt>
                  <dd className="font-bold text-slate-900 mt-0.5">
                    {activeSim.resultados_estimados.retencion_potencial_s_mm} mm /{" "}
                    {activeSim.resultados_estimados.abstraccion_inicial_ia_mm} mm
                  </dd>
                </div>
              </dl>
            </div>
          </div>

          {/* Gráficas Recharts */}
          <div className="grid lg:grid-cols-2 gap-5">
            <div className="bg-white rounded-xl border border-slate-200 shadow-sm p-5">
              <h3 className="font-semibold text-slate-800 text-sm mb-3 flex items-center gap-2">
                <Activity className="w-4 h-4 text-sky-600" /> Precipitación vs. Escurrimiento e Infiltración
              </h3>
              <div className="h-64">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={barData}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                    <XAxis dataKey="concepto" tick={{ fontSize: 12 }} />
                    <YAxis unit=" mm" tick={{ fontSize: 12 }} />
                    <Tooltip />
                    <Legend wrapperStyle={{ fontSize: 12 }} />
                    <Bar dataKey="Precipitación medida" fill="#0284c7" radius={[4, 4, 0, 0]} />
                    <Bar dataKey="Escurrimiento estimado (Pe)" fill="#ea580c" radius={[4, 4, 0, 0]} />
                    <Bar dataKey="Infiltración estimada (F)" fill="#059669" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="bg-white rounded-xl border border-slate-200 shadow-sm p-5">
              <h3 className="font-semibold text-slate-800 text-sm mb-3">
                Evolución acumulada durante el evento (SCS-CN)
              </h3>
              <div className="h-64">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={activeSim.resultados_estimados.serie_temporal}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                    <XAxis dataKey="tiempo_h" unit=" h" tick={{ fontSize: 12 }} />
                    <YAxis unit=" mm" tick={{ fontSize: 12 }} />
                    <Tooltip />
                    <Legend wrapperStyle={{ fontSize: 12 }} />
                    <Area
                      type="monotone"
                      dataKey="precipitacion_acum_mm"
                      name="Precipitación acumulada (mm)"
                      stroke="#0284c7"
                      fill="#bae6fd"
                    />
                    <Area
                      type="monotone"
                      dataKey="infiltracion_acum_mm"
                      name="Infiltración acumulada (mm)"
                      stroke="#059669"
                      fill="#a7f3d0"
                    />
                    <Area
                      type="monotone"
                      dataKey="escurrimiento_acum_mm"
                      name="Escurrimiento acumulado (mm)"
                      stroke="#ea580c"
                      fill="#fed7aa"
                    />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
