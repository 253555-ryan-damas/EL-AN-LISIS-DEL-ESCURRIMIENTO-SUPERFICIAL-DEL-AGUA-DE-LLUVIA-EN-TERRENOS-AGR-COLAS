const RAW_URL = (import.meta.env.VITE_API_URL || "").replace(/\/$/, "");
const API_BASE = RAW_URL ? `${RAW_URL}/api` : "/api";

export function getToken() {
  return localStorage.getItem("hidroagro_token");
}

export function setToken(token) {
  if (token) {
    localStorage.setItem("hidroagro_token", token);
  } else {
    localStorage.removeItem("hidroagro_token");
  }
}

export async function apiFetch(path, options = {}) {
  const token = getToken();
  const headers = new Headers(options.headers || {});
  if (token) {
    headers.set("Authorization", `Bearer ${token}`);
  }
  if (!(options.body instanceof FormData) && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }

  const res = await fetch(`${API_BASE}${path}`, {
    ...options,
    headers,
  });

  if (!res.ok) {
    let detail = `Error ${res.status}`;
    try {
      const errJson = await res.json();
      if (errJson.detail) detail = errJson.detail;
    } catch {
      // ignore parse error
    }
    throw new Error(detail);
  }

  if (res.status === 204) return null;
  return res.json();
}
