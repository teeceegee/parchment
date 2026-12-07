import { randomBytes } from "node:crypto";
import { createConnection } from "node:net";
import { connect as createTlsConnection } from "node:tls";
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

/**
 * Query Home Assistant long-term daily statistics via WebSocket
 * (recorder/statistics_during_period) with zero runtime dependencies.
 */
export function queryHomeAssistantStatistics(statisticIds, { days = 31, period = "day", types = ["state"] } = {}) {
  const { url, token } = getHaConfig();
  if (!token || !Array.isArray(statisticIds) || !statisticIds.length) {
    return Promise.resolve(null);
  }
  return new Promise((resolve, reject) => {
    let parsed;
    try {
      parsed = new URL(url);
    } catch (err) {
      reject(err);
      return;
    }
    const isTls = parsed.protocol === "https:";
    const port = Number(parsed.port || (isTls ? 443 : 80));
    const connectFn = isTls ? createTlsConnection : createConnection;
    const sock = connectFn({ host: parsed.hostname, port });
    let settled = false;
    let upgraded = false;
    let buf = Buffer.alloc(0);

    const finish = (err, val) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try { sock.destroy(); } catch {}
      if (err) reject(err);
      else resolve(val);
    };

    const timer = setTimeout(() => finish(new Error("Home Assistant WebSocket timeout")), 8000);

    const sendFrame = (text) => {
      const payload = Buffer.from(text);
      if (payload.length >= 65536) {
        finish(new Error("Home Assistant WebSocket outbound frame too large"));
        return;
      }
      const mask = randomBytes(4);
      let header;
      if (payload.length < 126) {
        header = Buffer.alloc(6);
        header[0] = 0x81;
        header[1] = 0x80 | payload.length;
        mask.copy(header, 2);
      } else {
        header = Buffer.alloc(8);
        header[0] = 0x81;
        header[1] = 0x80 | 126;
        header.writeUInt16BE(payload.length, 2);
        mask.copy(header, 4);
      }
      const masked = Buffer.alloc(payload.length);
      for (let i = 0; i < payload.length; i++) masked[i] = payload[i] ^ mask[i & 3];
      sock.write(Buffer.concat([header, masked]));
    };

    sock.on("error", (err) => finish(err));
    sock.on("close", () => finish(new Error("Home Assistant WebSocket closed unexpectedly")));
    sock.on("end", () => finish(new Error("Home Assistant WebSocket ended unexpectedly")));
    sock.on("connect", () => {
      const key = randomBytes(16).toString("base64");
      const basePath = parsed.pathname.replace(/\/+$/, "");
      sock.write(
        `GET ${basePath}/api/websocket HTTP/1.1\r\n` +
        `Host: ${parsed.host}\r\n` +
        `Upgrade: websocket\r\n` +
        `Connection: Upgrade\r\n` +
        `Sec-WebSocket-Key: ${key}\r\n` +
        `Sec-WebSocket-Version: 13\r\n\r\n`
      );
    });

    sock.on("data", (chunk) => {
      if (buf.length + chunk.length > 2 * 1024 * 1024) {
        finish(new Error("Home Assistant WebSocket buffer limit exceeded"));
        return;
      }
      buf = Buffer.concat([buf, chunk]);
      if (!upgraded) {
        const idx = buf.indexOf("\r\n\r\n");
        if (idx === -1) return;
        upgraded = true;
        buf = buf.subarray(idx + 4);
      }
      while (buf.length >= 2) {
        const opcode = buf[0] & 0x0f;
        let len = buf[1] & 0x7f;
        let off = 2;
        if (len === 126) {
          if (buf.length < 4) return;
          len = buf.readUInt16BE(2);
          off = 4;
        } else if (len === 127) {
          if (buf.length < 10) return;
          len = Number(buf.readBigUInt64BE(2));
          off = 10;
        }
        if (buf.length < off + len) return;
        const payload = buf.subarray(off, off + len);
        buf = buf.subarray(off + len);
        if (opcode === 0x8) {
          finish(new Error("WebSocket closed"));
          return;
        }
        if (opcode !== 0x1) continue;
        let msg;
        try {
          msg = JSON.parse(payload.toString("utf8"));
        } catch {
          continue;
        }
        if (msg.type === "auth_required") {
          sendFrame(JSON.stringify({ type: "auth", access_token: token }));
        } else if (msg.type === "auth_invalid") {
          finish(new Error("Home Assistant WebSocket auth failed"));
        } else if (msg.type === "auth_ok") {
          const start = new Date(Date.now() - days * 86400 * 1000).toISOString();
          sendFrame(JSON.stringify({
            id: 1,
            type: "recorder/statistics_during_period",
            start_time: start,
            period,
            statistic_ids: statisticIds,
            types,
          }));
        } else if (msg.id === 1) {
          if (msg.success) finish(null, msg.result || {});
          else finish(new Error(msg.error?.message || "Statistics query failed"));
        }
      }
    });
  });
}
