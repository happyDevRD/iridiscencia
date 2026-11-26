/**
 * Cliente del portal de entrega. El nginx del sitio reenvía /api/entrega/ → ProStock
 * (/api/public/delivery/). Igual que la selección: enlace directo del WhatsApp (/entrega/e_…) o
 * usuario + contraseña; la sesión (12 h) queda en una cookie HttpOnly con ruta /api/entrega.
 */
import { ApiError } from "../seleccion/api";

export { ApiError };

export type DeliveryFile = {
  /** Ruta dentro de la entrega («Video/resumen.mp4» si viene en una subcarpeta) */
  name: string;
  size: number;
  kind: "IMAGE" | "VIDEO" | "OTHER";
};

export type Delivery = {
  studio: string;
  title?: string | null;
  customerFirstName?: string | null;
  orderNumber?: string | null;
  expiresAt: string;
  files: DeliveryFile[];
  totalBytes: number;
  zipName: string;
};

const BASE = "/api/entrega";
const NETWORK = "No se pudo conectar con el estudio. Revisa tu conexión e intenta de nuevo.";

function fallback(status: number): string {
  if (status === 401) return "Usuario o contraseña incorrectos.";
  if (status === 429) return "Demasiados intentos. Espera unos minutos y vuelve a intentarlo.";
  if (status === 410) return "El enlace de tus fotos venció. Escríbenos y te lo activamos de nuevo.";
  return NETWORK;
}

async function call<T>(url: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, { ...init, headers: init?.body ? { "Content-Type": "application/json" } : undefined });
  } catch {
    throw new ApiError(0, NETWORK);
  }
  if (!res.ok) {
    let message = "";
    try {
      const body = await res.json();
      if (typeof body?.message === "string") message = body.message;
    } catch {
      /* respuesta sin cuerpo JSON */
    }
    throw new ApiError(res.status, message || fallback(res.status));
  }
  return res.json() as Promise<T>;
}

type LoginResult = { username: string };

export const login = (username: string, password: string) =>
  call<LoginResult>(`${BASE}/login`, { method: "POST", body: JSON.stringify({ username, password }) });

export async function accessWithKey(key: string): Promise<LoginResult> {
  try {
    return await call<LoginResult>(`${BASE}/acceso`, { method: "POST", body: JSON.stringify({ key }) });
  } catch (e) {
    if (e instanceof ApiError && e.status === 401 && e.message === fallback(401)) {
      throw new ApiError(401, "Este enlace no es válido. Entra con tu usuario y contraseña.");
    }
    throw e;
  }
}

export async function logout(): Promise<void> {
  try {
    await fetch(`${BASE}/logout`, { method: "POST" });
  } catch {
    /* sin red: la cookie vence sola */
  }
}

export const getDelivery = () => call<Delivery>(`${BASE}/me`);

export const imageUrl = (name: string, size: "thumb" | "view") =>
  `${BASE}/me/image?name=${encodeURIComponent(name)}&size=${size}`;

export const fileUrl = (name: string) => `${BASE}/me/file?name=${encodeURIComponent(name)}`;

export const zipUrl = () => `${BASE}/me/zip`;

function pathSegment(): string {
  const raw = window.location.pathname.replace(/^\/entrega\/?/, "").split("/")[0] ?? "";
  try {
    return decodeURIComponent(raw).trim();
  } catch {
    return raw.trim();
  }
}

/** Llave del enlace directo que viene en la ruta: /entrega/e_<id>_<firma>. */
export function keyFromPath(): string {
  const seg = pathSegment();
  return seg.startsWith("e_") ? seg : "";
}

/** Usuario que viene en la ruta: /entrega/<usuario>. */
export function usernameFromPath(): string {
  const seg = pathSegment();
  return seg.startsWith("e_") ? "" : seg;
}

/** 1536 → "1,5 KB"; base 1024, como lo muestran los teléfonos y Windows. */
export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 1024) return `${Math.max(0, Math.round(bytes || 0))} B`;
  const units = ["KB", "MB", "GB", "TB"];
  let value = bytes / 1024;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return `${value.toLocaleString("es-DO", { maximumFractionDigits: value >= 100 ? 0 : 1 })} ${units[unit]}`;
}

/** Nombre del archivo sin la subcarpeta. */
export const baseName = (name: string) => name.slice(name.lastIndexOf("/") + 1);
