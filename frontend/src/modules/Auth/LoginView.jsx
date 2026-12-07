import { useState } from "react";
import { Droplets, Lock, ShieldCheck, UserCheck } from "lucide-react";
import { apiFetch, setToken } from "../../api/client";

export function canManageUsers(role) {
  return role === "Administrador";
}

export function canEditParcelasSueloLluvia(role) {
  return ["Administrador", "Técnico agrícola"].includes(role);
}

export function canDeleteParcelas(role) {
  return role === "Administrador";
}

export function canUploadDemAndSimulate(role) {
  return ["Administrador", "Analista hidrológico"].includes(role);
}

export function canExportReports(role) {
  return ["Administrador", "Analista hidrológico"].includes(role);
}

export function canWrite(role) {
  return canEditParcelasSueloLluvia(role) || canUploadDemAndSimulate(role);
}

const DEMO_CREDENTIALS = [
  { username: "admin", password: "admin123", role: "Administrador", desc: "Control total del sistema" },
  { username: "tecnico", password: "tecnico123", role: "Técnico agrícola", desc: "Parcelas, suelos y DEM" },
  { username: "analista", password: "analista123", role: "Analista hidrológico", desc: "Simulaciones SCS-CN y reportes" },
  { username: "productor", password: "productor123", role: "Productor agrícola", desc: "Gestión de sus parcelas" },
  { username: "consulta", password: "consulta123", role: "Usuario de consulta", desc: "Solo lectura y exportación" },
];

export default function LoginView({ onLoginSuccess }) {
  const [username, setUsername] = useState("analista");
  const [password, setPassword] = useState("analista123");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  async function handleSubmit(e) {
    e.preventDefault();
    setError("");
    setLoading(true);
    try {
      const data = await apiFetch("/auth/login", {
        method: "POST",
        body: JSON.stringify({ username, password }),
      });
      setToken(data.access_token);
      onLoginSuccess(data.user);
    } catch (err) {
      setError(err.message || "Error al iniciar sesión");
    } finally {
      setLoading(false);
    }
  }

  function fillDemo(item) {
    setUsername(item.username);
    setPassword(item.password);
    setError("");
  }

  return (
    <div className="min-h-screen bg-gradient-to-br from-emerald-950 via-slate-900 to-sky-950 flex items-center justify-center p-4">
      <div className="w-full max-w-4xl grid md:grid-cols-2 bg-white rounded-2xl shadow-2xl overflow-hidden border border-slate-200">
        <div className="p-8 bg-slate-900 text-white flex flex-col justify-between">
          <div>
            <div className="flex items-center gap-3 mb-6">
              <div className="p-2.5 rounded-xl bg-emerald-500/20 border border-emerald-400/30">
                <Droplets className="w-7 h-7 text-emerald-400" />
              </div>
              <div>
                <h1 className="text-xl font-bold tracking-tight">HidroAgro MVP</h1>
                <p className="text-xs text-slate-400">Escurrimiento Superficial Agrícola</p>
              </div>
            </div>
            <p className="text-sm text-slate-300 leading-relaxed mb-6">
              Plataforma modular para delimitar parcelas en 2D, inspeccionar modelos de elevación en 3D y estimar escurrimiento superficial mediante el método USDA SCS-CN.
            </p>
            <div className="space-y-2">
              <p className="text-xs font-semibold uppercase tracking-wider text-emerald-400 mb-2 flex items-center gap-1.5">
                <ShieldCheck className="w-4 h-4" /> Acceso rápido por rol (Demo)
              </p>
              {DEMO_CREDENTIALS.map((item) => (
                <button
                  key={item.username}
                  type="button"
                  onClick={() => fillDemo(item)}
                  className={`w-full text-left px-3 py-2 rounded-lg border text-xs transition flex items-center justify-between ${
                    username === item.username
                      ? "bg-emerald-500/20 border-emerald-400 text-white"
                      : "bg-slate-800/70 border-slate-700 text-slate-300 hover:bg-slate-800"
                  }`}
                >
                  <div>
                    <div className="font-semibold">{item.role}</div>
                    <div className="text-[11px] text-slate-400">{item.desc}</div>
                  </div>
                  <span className="font-mono text-[11px] text-emerald-300">{item.username}</span>
                </button>
              ))}
            </div>
          </div>
          <p className="text-[11px] text-slate-500 mt-6">
            MVP v0.1 — SQLite + FastAPI + NumPy/SciPy + Leaflet + Three.js
          </p>
        </div>

        <div className="p-8 flex flex-col justify-center">
          <div className="mb-6">
            <h2 className="text-2xl font-bold text-slate-900">Iniciar sesión</h2>
            <p className="text-sm text-slate-500 mt-1">
              Ingresa tus credenciales o selecciona un rol de prueba.
            </p>
          </div>

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">Usuario</label>
              <div className="relative">
                <UserCheck className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
                <input
                  type="text"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  className="w-full pl-9 pr-3 py-2 border border-slate-300 rounded-lg text-sm focus:ring-2 focus:ring-emerald-500 focus:border-emerald-500 outline-none"
                  required
                />
              </div>
            </div>

            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">Contraseña</label>
              <div className="relative">
                <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
                <input
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full pl-9 pr-3 py-2 border border-slate-300 rounded-lg text-sm focus:ring-2 focus:ring-emerald-500 focus:border-emerald-500 outline-none"
                  required
                />
              </div>
            </div>

            {error && (
              <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-red-700 text-xs">
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={loading}
              className="w-full py-2.5 px-4 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-semibold text-sm transition disabled:opacity-60 cursor-pointer"
            >
              {loading ? "Verificando..." : "Entrar a la plataforma"}
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
