import { useCallback, useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { AlertTriangle, Camera, Mountain, Upload } from "lucide-react";
import { apiFetch } from "../../api/client";
import { canUploadDemAndSimulate } from "../Auth/LoginView";

function elevationToColor(t) {
  const color = new THREE.Color();
  if (t < 0.35) {
    color.setHSL(0.45 - t * 0.4, 0.72, 0.42 + t * 0.15);
  } else if (t < 0.7) {
    const u = (t - 0.35) / 0.35;
    color.setHSL(0.31 - u * 0.18, 0.78, 0.48 + u * 0.06);
  } else {
    const u = (t - 0.7) / 0.3;
    color.setHSL(0.13 - u * 0.09, 0.82, 0.54 - u * 0.1);
  }
  return color;
}

function riskToColor(level) {
  if (level === 2) return new THREE.Color(0xdc2626); // Alto: rojo
  if (level === 1) return new THREE.Color(0xf59e0b); // Medio: ámbar
  return new THREE.Color(0x10b981); // Bajo: verde
}

function slopeOrFlowToColor(t, isFlow = false) {
  const color = new THREE.Color();
  if (isFlow) {
    // Blanco-celeste a azul profundo
    color.setHSL(0.58, 0.85, 0.88 - t * 0.55);
  } else {
    // Verde -> Amarillo -> Rojo
    color.setHSL(0.33 * (1 - t), 0.82, 0.48);
  }
  return color;
}

export default function VisorTerreno3D({ user, parcela, dems, onRefresh }) {
  const mountRef = useRef(null);
  const rendererRef = useRef(null);

  const [selectedDemId, setSelectedDemId] = useState(null);
  const [exaggeration, setExaggeration] = useState(2.5);
  const [wireframe, setWireframe] = useState(false);
  const [capa, setCapa] = useState("elevacion"); // elevacion | pendiente_pct | pendiente_deg | acumulacion | inundacion | erosion
  const [mostrarRutas, setMostrarRutas] = useState(true);

  const [umbralFlujo, setUmbralFlujo] = useState(4);
  const [umbralPendiente, setUmbralPendiente] = useState(8);
  const [analisis, setAnalisis] = useState(null);

  const [uploadName, setUploadName] = useState("DEM personalizado");
  const [file, setFile] = useState(null);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState("");

  const editable = canUploadDemAndSimulate(user?.role);
  const activeDem = dems.find((d) => d.id === selectedDemId) || dems[0] || null;

  useEffect(() => {
    if (dems.length > 0 && !dems.some((d) => d.id === selectedDemId)) {
      setSelectedDemId(dems[0].id);
    }
  }, [dems, selectedDemId]);

  const loadAnalisis = useCallback(async () => {
    if (!activeDem) {
      setAnalisis(null);
      return;
    }
    try {
      const data = await apiFetch(
        `/dem-3d/${activeDem.id}/analisis-espacial?umbral_flujo=${umbralFlujo}&umbral_pendiente_alta=${umbralPendiente}`
      );
      setAnalisis(data);
    } catch {
      setAnalisis(null);
    }
  }, [activeDem, umbralFlujo, umbralPendiente]);

  useEffect(() => {
    loadAnalisis();
  }, [loadAnalisis]);

  useEffect(() => {
    const container = mountRef.current;
    if (!container || !activeDem?.grid?.elevaciones) return;

    const elevMatrix = activeDem.grid.elevaciones;
    const rows = elevMatrix.length;
    const cols = elevMatrix[0]?.length || 0;
    if (rows < 2 || cols < 2) return;

    const width = container.clientWidth || 720;
    const height = 430;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0xf1f5f9);

    const camera = new THREE.PerspectiveCamera(45, width / height, 0.1, 1000);
    camera.position.set(16, 13, 18);

    const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
    renderer.setSize(width, height);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    container.innerHTML = "";
    container.appendChild(renderer.domElement);
    rendererRef.current = renderer;

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controls.maxPolarAngle = Math.PI / 2 - 0.05;

    scene.add(new THREE.AmbientLight(0xffffff, 0.78));
    const dirLight = new THREE.DirectionalLight(0xffffff, 0.88);
    dirLight.position.set(15, 25, 12);
    scene.add(dirLight);

    const planeW = 16;
    const planeH = 16;
    const geometry = new THREE.PlaneGeometry(planeW, planeH, cols - 1, rows - 1);
    geometry.rotateX(-Math.PI / 2);

    const pos = geometry.attributes.position;
    const elevMin = activeDem.elev_min;
    const elevRange = Math.max(activeDem.elev_max - elevMin, 0.5);
    const colors = new Float32Array(pos.count * 3);

    const maxSlopePct = Math.max(activeDem.pendiente_max_pct || 10, 1);
    const maxFlow = Math.max(analisis?.acumulacion_max || 20, 2);

    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const idx = r * cols + c;
        const elev = elevMatrix[r][c];
        const normElev = (elev - elevMin) / elevRange;
        pos.setY(idx, normElev * exaggeration * 1.4);

        let col;
        if (capa === "pendiente_pct" && analisis?.pendientes_pct) {
          col = slopeOrFlowToColor(Math.min(1, analisis.pendientes_pct[r][c] / maxSlopePct));
        } else if (capa === "pendiente_deg" && analisis?.pendientes_deg) {
          col = slopeOrFlowToColor(Math.min(1, analisis.pendientes_deg[r][c] / 25));
        } else if (capa === "acumulacion" && analisis?.acumulacion_flujo) {
          const logNorm = Math.log1p(analisis.acumulacion_flujo[r][c]) / Math.log1p(maxFlow);
          col = slopeOrFlowToColor(Math.min(1, logNorm), true);
        } else if (capa === "inundacion" && analisis?.riesgo_inundacion) {
          col = riskToColor(analisis.riesgo_inundacion[r][c]);
        } else if (capa === "erosion" && analisis?.riesgo_erosion) {
          col = riskToColor(analisis.riesgo_erosion[r][c]);
        } else {
          col = elevationToColor(normElev);
        }

        colors[idx * 3] = col.r;
        colors[idx * 3 + 1] = col.g;
        colors[idx * 3 + 2] = col.b;
      }
    }
    geometry.setAttribute("color", new THREE.BufferAttribute(colors, 3));
    geometry.computeVertexNormals();

    const material = new THREE.MeshStandardMaterial({
      vertexColors: true,
      side: THREE.DoubleSide,
      roughness: 0.75,
      metalness: 0.05,
      wireframe,
    });
    scene.add(new THREE.Mesh(geometry, material));

    // Helper para mapear (lat, lng, elev) a coordenadas 3D del plano
    const latMin = activeDem.grid.lat_min;
    const latMax = activeDem.grid.lat_max;
    const lngMin = activeDem.grid.lng_min;
    const lngMax = activeDem.grid.lng_max;
    const to3D = (lat, lng, elev) => {
      const u = (lng - lngMin) / Math.max(lngMax - lngMin, 1e-6);
      const v = (lat - latMin) / Math.max(latMax - latMin, 1e-6);
      const x = (u - 0.5) * planeW;
      const z = (v - 0.5) * planeH;
      const y = ((elev - elevMin) / elevRange) * exaggeration * 1.4 + 0.12;
      return new THREE.Vector3(x, y, z);
    };

    if (mostrarRutas && analisis) {
      // Rutas de flujo (líneas azules)
      const lineMat = new THREE.LineBasicMaterial({ color: 0x0284c7, linewidth: 2 });
      (analisis.rutas_flujo || []).forEach((ruta) => {
        const pts = ruta.map(([lat, lng, el]) => to3D(lat, lng, el));
        const lineGeo = new THREE.BufferGeometry().setFromPoints(pts);
        scene.add(new THREE.Line(lineGeo, lineMat));
      });

      // Puntos de concentración (esferas rojas)
      const concGeo = new THREE.SphereGeometry(0.22, 12, 12);
      const concMat = new THREE.MeshBasicMaterial({ color: 0xdc2626 });
      (analisis.puntos_concentracion || []).forEach((pt) => {
        const m = new THREE.Mesh(concGeo, concMat);
        m.position.copy(to3D(pt.lat, pt.lng, pt.elevacion));
        scene.add(m);
      });

      // Depresiones (esferas moradas)
      const depGeo = new THREE.SphereGeometry(0.18, 10, 10);
      const depMat = new THREE.MeshBasicMaterial({ color: 0x7c3aed });
      (analisis.depresiones_puntos || []).forEach((pt) => {
        const m = new THREE.Mesh(depGeo, depMat);
        m.position.copy(to3D(pt.lat, pt.lng, pt.elevacion));
        scene.add(m);
      });
    }

    const gridHelper = new THREE.GridHelper(20, 20, 0xcbd5e1, 0xe2e8f0);
    gridHelper.position.y = -0.05;
    scene.add(gridHelper);

    let animId;
    const animate = () => {
      animId = requestAnimationFrame(animate);
      controls.update();
      renderer.render(scene, camera);
    };
    animate();

    const handleResize = () => {
      if (!container) return;
      const w = container.clientWidth || 720;
      camera.aspect = w / height;
      camera.updateProjectionMatrix();
      renderer.setSize(w, height);
    };
    window.addEventListener("resize", handleResize);

    return () => {
      window.removeEventListener("resize", handleResize);
      cancelAnimationFrame(animId);
      controls.dispose();
      geometry.dispose();
      material.dispose();
      renderer.dispose();
    };
  }, [activeDem, exaggeration, wireframe, capa, mostrarRutas, analisis]);

  function handleExportPng() {
    if (!rendererRef.current) return;
    const dataUrl = rendererRef.current.domElement.toDataURL("image/png");
    const a = document.createElement("a");
    a.href = dataUrl;
    a.download = `visor_3d_${capa}.png`;
    a.click();
  }

  async function handleUpload(e) {
    e.preventDefault();
    if (!parcela || !file) return;
    setError("");
    setUploading(true);
    try {
      const formData = new FormData();
      formData.append("parcela_id", String(parcela.id));
      formData.append("nombre", uploadName);
      formData.append("archivo", file);
      const created = await apiFetch("/dem-3d/upload", {
        method: "POST",
        body: formData,
      });
      setFile(null);
      await onRefresh();
      setSelectedDemId(created.id);
    } catch (err) {
      setError(err.message);
    } finally {
      setUploading(false);
    }
  }

  if (!parcela) {
    return (
      <div className="bg-white rounded-xl border border-slate-200 p-8 text-center text-slate-500 text-sm">
        Selecciona una parcela en el Mapa 2D para visualizar su modelo 3D.
      </div>
    );
  }

  return (
    <div className="grid lg:grid-cols-3 gap-5">
      <div className="lg:col-span-2 bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-semibold text-slate-800 flex items-center gap-2">
              <Mountain className="w-4 h-4 text-emerald-600" /> Visor 3D del Terreno (Three.js + NumPy D8)
            </h2>
            <p className="text-xs text-slate-500">
              Rutas de flujo (azul), concentración (rojo) y depresiones (morado).
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <select
              value={capa}
              onChange={(e) => setCapa(e.target.value)}
              className="px-2 py-1 border border-slate-300 rounded bg-white font-medium"
            >
              <option value="elevacion">Capa: Elevación (m.s.n.m.)</option>
              <option value="pendiente_pct">Capa: Pendiente (%)</option>
              <option value="pendiente_deg">Capa: Pendiente (°)</option>
              <option value="acumulacion">Capa: Acumulación de flujo (D8)</option>
              <option value="inundacion">Capa: Riesgo de Inundación</option>
              <option value="erosion">Capa: Riesgo de Erosión</option>
            </select>
            <label className="flex items-center gap-1 text-slate-700">
              <input
                type="checkbox"
                checked={mostrarRutas}
                onChange={(e) => setMostrarRutas(e.target.checked)}
              />
              Rutas D8
            </label>
            <label className="flex items-center gap-1 text-slate-700">
              Relieve:
              <input
                type="range"
                min="1"
                max="5"
                step="0.5"
                value={exaggeration}
                onChange={(e) => setExaggeration(Number(e.target.value))}
                className="w-16"
              />
              <span className="font-mono">{exaggeration}x</span>
            </label>
            <button
              type="button"
              onClick={() => setWireframe((w) => !w)}
              className={`px-2 py-1 rounded border text-xs cursor-pointer ${
                wireframe ? "bg-slate-800 text-white border-slate-800" : "bg-white text-slate-700 border-slate-300"
              }`}
            >
              Malla
            </button>
            <button
              type="button"
              onClick={handleExportPng}
              disabled={!activeDem}
              className="px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-900 text-white text-xs font-semibold flex items-center gap-1 cursor-pointer"
            >
              <Camera className="w-3.5 h-3.5" /> Exportar mapa (PNG)
            </button>
          </div>
        </div>

        {activeDem ? (
          <div className="relative">
            <div ref={mountRef} className="w-full h-[430px]" />
            <div className="px-4 py-2.5 border-t border-slate-200 bg-white flex flex-wrap items-center justify-between gap-3 text-xs">
              <div className="flex items-center gap-2">
                <span className="text-slate-500">Elevación:</span>
                <span className="font-mono font-semibold">{activeDem.elev_min} m</span>
                <div
                  className="w-28 h-2.5 rounded-full border border-slate-300"
                  style={{
                    background: "linear-gradient(90deg, #1e9e6d 0%, #9fd43b 40%, #f59e0b 75%, #dc2626 100%)",
                  }}
                />
                <span className="font-mono font-semibold">{activeDem.elev_max} m</span>
              </div>
              <span className="text-slate-500">
                Rutas: <strong>{analisis?.rutas_flujo?.length || 0}</strong> · Concentración:{" "}
                <strong>{analisis?.puntos_concentracion?.length || 0}</strong> · Depresiones:{" "}
                <strong>{analisis?.depresiones_puntos?.length || 0}</strong>
              </span>
            </div>
          </div>
        ) : (
          <div className="h-[430px] flex items-center justify-center text-slate-500 text-sm">
            No hay DEM cargado para esta parcela. Sube un CSV/JSON a la derecha.
          </div>
        )}
      </div>

      <div className="space-y-4">
        {analisis && (
          <div className="bg-white rounded-xl border border-slate-200 shadow-sm p-4 space-y-3">
            <h3 className="font-semibold text-slate-800 text-sm">Estadísticas de Riesgo (RF-08)</h3>
            <div className="grid grid-cols-2 gap-2 text-xs">
              <div className="p-2.5 rounded-lg bg-sky-50 border border-sky-200">
                <div className="font-semibold text-sky-900 mb-1">Inundación</div>
                <div>Alto: <strong>{analisis.estadisticas_inundacion.alto_pct}%</strong> ({analisis.estadisticas_inundacion.alto_m2} m²)</div>
                <div>Medio: <strong>{analisis.estadisticas_inundacion.medio_pct}%</strong></div>
                <div>Bajo: <strong>{analisis.estadisticas_inundacion.bajo_pct}%</strong></div>
              </div>
              <div className="p-2.5 rounded-lg bg-amber-50 border border-amber-200">
                <div className="font-semibold text-amber-900 mb-1">Erosión Hídrica</div>
                <div>Alto: <strong>{analisis.estadisticas_erosion.alto_pct}%</strong> ({analisis.estadisticas_erosion.alto_m2} m²)</div>
                <div>Medio: <strong>{analisis.estadisticas_erosion.medio_pct}%</strong></div>
                <div>Bajo: <strong>{analisis.estadisticas_erosion.bajo_pct}%</strong></div>
              </div>
            </div>

            {analisis.aporte_aguas_arriba?.hay_aporte && (
              <div className="p-2.5 rounded-lg bg-orange-50 border border-orange-200 text-xs text-orange-900 flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 text-orange-600 shrink-0 mt-0.5" />
                <span>{analisis.aporte_aguas_arriba.detalle}</span>
              </div>
            )}

            <div className="pt-2 border-t border-slate-200 grid grid-cols-2 gap-2 text-xs">
              <div>
                <label className="block text-[11px] text-slate-600 mb-0.5">Umbral flujo (celdas)</label>
                <input
                  type="number"
                  min="2"
                  max="100"
                  value={umbralFlujo}
                  onChange={(e) => setUmbralFlujo(Number(e.target.value))}
                  className="w-full px-2 py-1 border border-slate-300 rounded"
                />
              </div>
              <div>
                <label className="block text-[11px] text-slate-600 mb-0.5">Umbral pendiente (%)</label>
                <input
                  type="number"
                  min="1"
                  max="50"
                  step="0.5"
                  value={umbralPendiente}
                  onChange={(e) => setUmbralPendiente(Number(e.target.value))}
                  className="w-full px-2 py-1 border border-slate-300 rounded"
                />
              </div>
            </div>
          </div>
        )}

        {editable && (
          <form onSubmit={handleUpload} className="bg-white rounded-xl border border-slate-200 shadow-sm p-4 space-y-3">
            <h3 className="font-semibold text-slate-800 text-sm flex items-center gap-1.5">
              <Upload className="w-4 h-4 text-sky-600" /> Cargar archivo DEM (CSV / JSON)
            </h3>
            <p className="text-[11px] text-slate-500">
              Columnas esperadas: <code>lat, long, elevacion</code> (m.s.n.m.).
            </p>
            <input
              type="text"
              value={uploadName}
              onChange={(e) => setUploadName(e.target.value)}
              placeholder="Nombre del DEM"
              className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg text-xs"
              required
            />
            <input
              type="file"
              accept=".csv,.json"
              onChange={(e) => setFile(e.target.files?.[0] || null)}
              className="w-full text-xs text-slate-600 file:mr-2 file:py-1 file:px-2.5 file:rounded file:border-0 file:bg-slate-100 file:text-slate-700"
              required
            />
            {error && <p className="text-xs text-red-600">{error}</p>}
            <button
              type="submit"
              disabled={uploading || !file}
              className="w-full py-2 rounded-lg bg-sky-600 hover:bg-sky-700 text-white text-xs font-semibold disabled:opacity-50 cursor-pointer"
            >
              {uploading ? "Procesando con NumPy/SciPy..." : "Cargar y calcular pendientes"}
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
