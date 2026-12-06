import { createAsyncCache } from "../lib/cache.js";

const statesCache = createAsyncCache(10 * 1000);

function getHaConfig() {
  const url = (process.env.HOME_ASSISTANT_URL || "http://192.168.1.20:8123").replace(/\/+$/, "");
  const token = (process.env.HOME_ASSISTANT_TOKEN || "").trim();
  return { url, token };
}

export function isHomeAssistantConfigured() {
  return Boolean(getHaConfig().token);
}

/**
 * Shared Home Assistant /api/states snapshot (10s TTL + inflight coalescing),
 * avoiding duplicate full-entity fetches across vehicles and home controls.
 */
export async function getHomeAssistantStates({ force = false } = {}) {
  const { url, token } = getHaConfig();
  if (!token) return null;
  return statesCache.get(async () => {
    const response = await fetch(`${url}/api/states`, {
      headers: { Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(8000),
    });
    if (!response.ok) throw new Error(`Home Assistant HTTP ${response.status}`);
    const allStates = await response.json();
    return new Map(allStates.map((s) => [s.entity_id, s]));
  }, { force });
}

export function invalidateHomeAssistantStates() {
  statesCache.invalidate();
}

export async function callHomeAssistantService(domain, service, payload) {
  const { url, token } = getHaConfig();
  if (!token) throw new Error("Home Assistant token not configured");
  const response = await fetch(`${url}/api/services/${domain}/${service}`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "content-type": "application/json",
    },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(8000),
  });
  if (!response.ok) throw new Error(`Home Assistant HTTP ${response.status}`);
  invalidateHomeAssistantStates();
  return response.json();
}

export function haNumericState(byId, entityId) {
  const raw = byId.get(entityId)?.state;
  const n = Number(raw);
  return Number.isFinite(n) ? n : null;
}

export function haBoolState(byId, entityId) {
  return byId.get(entityId)?.state === "on";
}
