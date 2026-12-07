/**
 * Fetches JSON from an upstream endpoint with an explicit timeout.
 */
export async function fetchJson(url, { timeoutMs = 8000, headers = {} } = {}) {
  const res = await fetch(url, {
    signal: AbortSignal.timeout(timeoutMs),
    headers: {
      Accept: "application/json",
      "User-Agent": "Parchment-LCARS/2.0",
      ...headers,
    },
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}
