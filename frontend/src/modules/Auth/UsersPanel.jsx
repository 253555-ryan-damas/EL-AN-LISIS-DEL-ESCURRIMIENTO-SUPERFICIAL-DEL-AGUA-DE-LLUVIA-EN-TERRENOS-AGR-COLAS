import { useEffect, useState } from "react";
import { Shield, X } from "lucide-react";
import { apiFetch } from "../../api/client";

const ROLES = [
  "Administrador",
  "Técnico agrícola",
  "Analista hidrológico",
  "Productor agrícola",
  "Usuario de consulta",
];

export default function UsersPanel({ onClose }) {
  const [users, setUsers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");

  async function loadUsers() {
    setLoading(true);
    try {
      const data = await apiFetch("/auth/users");
      setUsers(data);
    } catch (error) {
      setErr(error.message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadUsers();
  }, []);

  async function handleRoleChange(userId, newRole) {
    setMsg("");
    setErr("");
    try {
      const updated = await apiFetch(`/auth/users/${userId}/role`, {
        method: "PATCH",
        body: JSON.stringify({ role: newRole }),
      });
      setUsers((prev) => prev.map((u) => (u.id === userId ? updated : u)));
      setMsg(`Rol de ${updated.username} actualizado a ${updated.role}.`);
    } catch (error) {
      setErr(error.message);
    }
  }

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
      <div className="bg-white rounded-xl border border-slate-200 shadow-xl w-full max-w-2xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between bg-slate-50">
          <h3 className="font-semibold text-slate-800 flex items-center gap-2 text-sm">
            <Shield className="w-4 h-4 text-emerald-600" /> Gestión de Usuarios y Roles
          </h3>
          <button type="button" onClick={onClose} className="text-slate-400 hover:text-slate-700 cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="p-5 space-y-3">
          {(msg || err) && (
            <div
              className={`px-3 py-2 rounded-lg text-xs border ${
                err ? "bg-red-50 border-red-200 text-red-700" : "bg-emerald-50 border-emerald-200 text-emerald-800"
              }`}
            >
              {err || msg}
            </div>
          )}
          {loading ? (
            <p className="text-xs text-slate-500">Cargando usuarios...</p>
          ) : (
            <div className="border border-slate-200 rounded-lg overflow-hidden">
              <table className="w-full text-xs text-left">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                  <tr>
                    <th className="px-3 py-2 font-semibold">Usuario</th>
                    <th className="px-3 py-2 font-semibold">Nombre</th>
                    <th className="px-3 py-2 font-semibold">Rol asignado</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {users.map((u) => (
                    <tr key={u.id}>
                      <td className="px-3 py-2 font-mono text-slate-700">{u.username}</td>
                      <td className="px-3 py-2 text-slate-800">{u.full_name}</td>
                      <td className="px-3 py-2">
                        <select
                          value={u.role}
                          onChange={(e) => handleRoleChange(u.id, e.target.value)}
                          className="px-2 py-1 border border-slate-300 rounded text-xs bg-white"
                        >
                          {ROLES.map((r) => (
                            <option key={r} value={r}>
                              {r}
                            </option>
                          ))}
                        </select>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
