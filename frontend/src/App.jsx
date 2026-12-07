import { useCallback, useEffect, useState } from "react";
import {
  Calculator,
  CloudRain,
  Droplets,
  FileSpreadsheet,
  LogOut,
  MapPin,
  Mountain,
  Shield,
} from "lucide-react";
import { apiFetch, getToken, setToken } from "./api/client";
import LoginView, { canManageUsers } from "./modules/Auth/LoginView";
import UsersPanel from "./modules/Auth/UsersPanel";
import MapaParcelas2D from "./modules/MapaParcelas2D/MapaParcelas2D";
import DatosSueloLluvia from "./modules/DatosSueloLluvia/DatosSueloLluvia";
import VisorTerreno3D from "./modules/VisorTerreno3D/VisorTerreno3D";
import SimuladorHidrologico from "./modules/SimuladorHidrologico/SimuladorHidrologico";
import Reportes from "./modules/Reportes/Reportes";

const TABS = [
  { id: "mapa2d", label: "Mapa 2D", icon: MapPin },
  { id: "suelo_lluvia", label: "Suelo y Lluvia", icon: CloudRain },
  { id: "visor3d", label: "Visor 3D (DEM)", icon: Mountain },
  { id: "simulador", label: "Simulador SCS-CN", icon: Calculator },
  { id: "reportes", label: "Reportes", icon: FileSpreadsheet },
];

export default function App() {
  const [user, setUser] = useState(null);
  const [checkingAuth, setCheckingAuth] = useState(true);
  const [activeTab, setActiveTab] = useState("mapa2d");

  const [parcelas, setParcelas] = useState([]);
  const [selectedParcelaId, setSelectedParcelaId] = useState(null);
  const [suelos, setSuelos] = useState([]);
  const [lluvias, setLluvias] = useState([]);
  const [dems, setDems] = useState([]);
  const [simulaciones, setSimulaciones] = useState([]);
  const [reportRefreshKey, setReportRefreshKey] = useState(0);
  const [showUsersPanel, setShowUsersPanel] = useState(false);

  useEffect(() => {
    const token = getToken();
    if (!token) {
      setCheckingAuth(false);
      return;
    }
    apiFetch("/auth/me")
      .then(setUser)
      .catch(() => setToken(null))
      .finally(() => setCheckingAuth(false));
  }, []);

  const loadParcelas = useCallback(async (preferId = null) => {
    const list = await apiFetch("/parcelas");
    setParcelas(list);
    if (preferId) {
      setSelectedParcelaId(preferId);
    } else if (list.length > 0) {
      setSelectedParcelaId((prev) => (prev && list.some((p) => p.id === prev) ? prev : list[0].id));
    } else {
      setSelectedParcelaId(null);
    }
  }, []);

  const loadParcelaDetails = useCallback(async (parcelaId) => {
    if (!parcelaId) {
      setSuelos([]);
      setLluvias([]);
      setDems([]);
      setSimulaciones([]);
      return;
    }
    const [s, l, d, sim] = await Promise.all([
      apiFetch(`/suelos-cultivos?parcela_id=${parcelaId}`),
      apiFetch(`/precipitacion?parcela_id=${parcelaId}`),
      apiFetch(`/dem-3d?parcela_id=${parcelaId}`),
      apiFetch(`/hidrologia/simulaciones?parcela_id=${parcelaId}`),
    ]);
    setSuelos(s);
    setLluvias(l);
    setDems(d);
    setSimulaciones(sim);
  }, []);

  useEffect(() => {
    if (user) {
      loadParcelas().catch(() => {});
    }
  }, [user, loadParcelas]);

  useEffect(() => {
    if (user && selectedParcelaId) {
      loadParcelaDetails(selectedParcelaId).catch(() => {});
    }
  }, [user, selectedParcelaId, loadParcelaDetails]);

  function handleLogout() {
    setToken(null);
    setUser(null);
    setParcelas([]);
    setSelectedParcelaId(null);
  }

  if (checkingAuth) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 text-slate-500 text-sm">
        Verificando sesión...
      </div>
    );
  }

  if (!user) {
    return <LoginView onLoginSuccess={setUser} />;
  }

  const activeParcela = parcelas.find((p) => p.id === selectedParcelaId) || null;

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col">
      <header className="bg-white border-b border-slate-200 sticky top-0 z-30">
        <div className="max-w-7xl mx-auto px-4 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="p-2 rounded-lg bg-emerald-600 text-white">
              <Droplets className="w-5 h-5" />
            </div>
            <div>
              <h1 className="font-bold text-slate-900 leading-tight">HidroAgro MVP</h1>
              <p className="text-[11px] text-slate-500">Análisis de Escurrimiento Superficial Agrícola</p>
            </div>
          </div>

          <div className="flex items-center gap-3">
            {parcelas.length > 0 && (
              <select
                value={selectedParcelaId || ""}
                onChange={(e) => setSelectedParcelaId(Number(e.target.value))}
                className="px-3 py-1.5 rounded-lg border border-slate-300 bg-slate-50 text-xs font-medium text-slate-800"
              >
                {parcelas.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.nombre} ({p.area_ha.toFixed(2)} ha)
                  </option>
                ))}
              </select>
            )}

            <div className="text-right hidden sm:block">
              <div className="text-xs font-semibold text-slate-800">{user.full_name}</div>
              <div className="text-[11px] text-emerald-700 font-medium">{user.role}</div>
            </div>

            {canManageUsers(user.role) && (
              <button
                type="button"
                onClick={() => setShowUsersPanel(true)}
                className="px-2.5 py-1.5 rounded-lg border border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100 text-xs font-semibold flex items-center gap-1 cursor-pointer"
              >
                <Shield className="w-3.5 h-3.5" /> Usuarios
              </button>
            )}

            <button
              type="button"
              onClick={handleLogout}
              className="p-2 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-100 cursor-pointer"
              title="Cerrar sesión"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </div>

        <nav className="max-w-7xl mx-auto px-4 flex gap-1 overflow-x-auto">
          {TABS.map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`px-4 py-2.5 text-xs font-semibold flex items-center gap-1.5 border-b-2 transition whitespace-nowrap cursor-pointer ${
                  active
                    ? "border-emerald-600 text-emerald-700 bg-emerald-50/40"
                    : "border-transparent text-slate-600 hover:text-slate-900 hover:bg-slate-50"
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                {tab.label}
              </button>
            );
          })}
        </nav>
      </header>

      <main className="max-w-7xl w-full mx-auto px-4 py-6 flex-1">
        {activeTab === "mapa2d" && (
          <MapaParcelas2D
            user={user}
            parcelas={parcelas}
            dems={dems}
            selectedParcelaId={selectedParcelaId}
            onSelectParcela={setSelectedParcelaId}
            onParcelasChange={loadParcelas}
          />
        )}

        {activeTab === "suelo_lluvia" && (
          <DatosSueloLluvia
            user={user}
            parcela={activeParcela}
            suelos={suelos}
            lluvias={lluvias}
            onRefresh={() => loadParcelaDetails(selectedParcelaId)}
          />
        )}

        {activeTab === "visor3d" && (
          <VisorTerreno3D
            user={user}
            parcela={activeParcela}
            dems={dems}
            onRefresh={() => loadParcelaDetails(selectedParcelaId)}
          />
        )}

        {activeTab === "simulador" && (
          <SimuladorHidrologico
            user={user}
            parcela={activeParcela}
            suelos={suelos}
            lluvias={lluvias}
            simulaciones={simulaciones}
            onSimulacionCreada={async () => {
              await loadParcelaDetails(selectedParcelaId);
              setReportRefreshKey((k) => k + 1);
            }}
          />
        )}

        {activeTab === "reportes" && <Reportes user={user} refreshKey={reportRefreshKey} />}
      </main>
      {showUsersPanel && <UsersPanel onClose={() => setShowUsersPanel(false)} />}
    </div>
  );
}
