import { useEffect, useState } from "react";
import { Download, FileSpreadsheet } from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { apiFetch, getToken } from "../../api/client";
import { canExportReports } from "../Auth/LoginView";

export default function Reportes({ user, refreshKey }) {
  const [resumen, setResumen] = useState({ total_simulaciones: 0, filas: [] });
  const [loading, setLoading] = useState(true);
  const exportable = canExportReports(user?.role);

  useEffect(() => {
    setLoading(true);
    apiFetch("/reportes/resumen")
      .then(setResumen)
      .catch(() => {})
      .finally(() => setLoading(false));
  }, [refreshKey]);

  async function handleDownload(endpoint, filename) {
    const token = getToken();
    const res = await fetch(endpoint, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
    if (!res.ok) return;
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  }

  const chartData = resumen.filas.slice(0, 8).map((f) => ({
    nombre: `${f.evento_lluvia.slice(0, 14)} (#${f.id})`,
    "Precipitación (mm)": f.precipitacion_mm,
    "Escurrimiento (mm)": f.lluvia_efectiva_pe_mm,
    "Infiltración (mm)": f.infiltracion_total_mm,
  }));

  return (
    <div className="space-y-6">
      <div className="bg-white rounded-xl border border-slate-200 shadow-sm p-5">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
          <div>
            <h2 className="font-semibold text-slate-800 flex items-center gap-2">
              <FileSpreadsheet className="w-4 h-4 text-emerald-600" /> Reportes Comparativos y Exportación
            </h2>
            <p className="text-xs text-slate-500">
              Historial de simulaciones SCS-CN realizadas ({resumen.total_simulaciones} registros).
            </p>
          </div>
          {exportable && (
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => handleDownload("/api/reportes/export/csv", "reporte_escurrimiento_scs_cn.csv")}
                disabled={resumen.filas.length === 0}
                className="px-3 py-2 rounded-lg bg-slate-700 hover:bg-slate-800 text-white text-xs font-semibold flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" /> CSV
              </button>
              <button
                type="button"
                onClick={() => handleDownload("/api/reportes/export/excel", "reporte_escurrimiento_scs_cn.xlsx")}
                disabled={resumen.filas.length === 0}
                className="px-3 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" /> Excel (.xlsx)
              </button>
              <button
                type="button"
                onClick={() => handleDownload("/api/reportes/export/pdf", "reporte_escurrimiento_scs_cn.pdf")}
                disabled={resumen.filas.length === 0}
                className="px-3 py-2 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" /> PDF
              </button>
            </div>
          )}
        </div>

        {chartData.length > 0 && (
          <div className="h-64 mb-6">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={chartData}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis dataKey="nombre" tick={{ fontSize: 11 }} />
                <YAxis unit=" mm" tick={{ fontSize: 11 }} />
                <Tooltip />
                <Legend wrapperStyle={{ fontSize: 12 }} />
                <Bar dataKey="Precipitación (mm)" fill="#0284c7" radius={[3, 3, 0, 0]} />
                <Bar dataKey="Escurrimiento (mm)" fill="#ea580c" radius={[3, 3, 0, 0]} />
                <Bar dataKey="Infiltración (mm)" fill="#059669" radius={[3, 3, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        )}

        <div className="overflow-x-auto border border-slate-200 rounded-lg">
          <table className="w-full text-xs text-left">
            <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
              <tr>
                <th className="px-3 py-2.5 font-semibold">ID</th>
                <th className="px-3 py-2.5 font-semibold">Parcela</th>
                <th className="px-3 py-2.5 font-semibold">Suelo / Cobertura</th>
                <th className="px-3 py-2.5 font-semibold">Evento (Dato medido)</th>
                <th className="px-3 py-2.5 font-semibold text-right">P (mm)</th>
                <th className="px-3 py-2.5 font-semibold text-right">CN</th>
                <th className="px-3 py-2.5 font-semibold text-right">Pe est. (mm)</th>
                <th className="px-3 py-2.5 font-semibold text-right">Infiltr. est. (mm)</th>
                <th className="px-3 py-2.5 font-semibold text-right">Volumen (m³)</th>
                <th className="px-3 py-2.5 font-semibold text-right">Qp (m³/s)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr>
                  <td colSpan={10} className="px-3 py-6 text-center text-slate-400">
                    Cargando reportes...
                  </td>
                </tr>
              ) : resumen.filas.length === 0 ? (
                <tr>
                  <td colSpan={10} className="px-3 py-6 text-center text-slate-400">
                    No hay simulaciones registradas aún.
                  </td>
                </tr>
              ) : (
                resumen.filas.map((f) => (
                  <tr key={f.id} className="hover:bg-slate-50">
                    <td className="px-3 py-2 font-mono text-slate-500">#{f.id}</td>
                    <td className="px-3 py-2 font-medium text-slate-900">
                      {f.parcela} <span className="text-slate-400">({f.area_ha} ha)</span>
                    </td>
                    <td className="px-3 py-2 text-slate-600">
                      <div className="capitalize">{f.suelo}</div>
                      <div className="text-[11px] text-slate-400">{f.cobertura}</div>
                    </td>
                    <td className="px-3 py-2 text-slate-700">{f.evento_lluvia}</td>
                    <td className="px-3 py-2 text-right font-semibold text-sky-700">{f.precipitacion_mm}</td>
                    <td className="px-3 py-2 text-right font-mono">{f.numero_curva}</td>
                    <td className="px-3 py-2 text-right font-semibold text-orange-700">{f.lluvia_efectiva_pe_mm}</td>
                    <td className="px-3 py-2 text-right font-semibold text-emerald-700">{f.infiltracion_total_mm}</td>
                    <td className="px-3 py-2 text-right font-semibold">{f.volumen_escurrimiento_m3.toLocaleString()}</td>
                    <td className="px-3 py-2 text-right font-mono">{f.caudal_pico_m3_s}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
