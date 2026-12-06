import {
  BOILER_STATE_ENTITY,
  HOME_ROOMS,
  HOME_SCRIPTS,
  SCENE_DIRECT_LIGHTS,
  SCENE_LIGHT_CHECKS,
} from "../../config/household.js";
import { createAsyncCache } from "../lib/cache.js";
import {
  callHomeAssistantService,
  getHomeAssistantStates,
  isHomeAssistantConfigured,
} from "./homeAssistant.js";

const homeControlsCache = createAsyncCache(10 * 1000);
const recentSceneTriggers = new Map();

export async function getHomeControls(forceRefresh = false) {
  if (!isHomeAssistantConfigured()) {
    return { configured: false, error: "Home Assistant token not configured.", rooms: [] };
  }
  return homeControlsCache.get(async () => {
    const byId = await getHomeAssistantStates({ force: forceRefresh });
    const rooms = Object.entries(HOME_ROOMS).map(([id, cfg]) => {
      const states = cfg.entities.map((eid) => byId.get(eid)).filter(Boolean);
      const curTemps = states.map((s) => Number(s.attributes?.current_temperature)).filter(Number.isFinite);
      const targets = states.map((s) => Number(s.attributes?.temperature)).filter(Number.isFinite);
      const currentTemp = curTemps.length
        ? Math.round((curTemps.reduce((a, b) => a + b, 0) / curTemps.length) * 2) / 2
        : null;
      const targetTemp = targets.length
        ? Math.round((targets.reduce((a, b) => a + b, 0) / targets.length) * 2) / 2
        : null;
      const heating =
        states.some((s) => s.attributes?.hvac_action === "heating") ||
        (currentTemp !== null && targetTemp !== null && targetTemp > currentTemp && states.some((s) => s.state !== "off"));
      return { id, label: cfg.label, currentTemp, targetTemp, heating };
    });

    const boilerHeating = byId.get(BOILER_STATE_ENTITY)?.state === "on";
    const activeScenes = [];
    for (const scriptId of HOME_SCRIPTS) {
      const lightId = SCENE_LIGHT_CHECKS[scriptId];
      const lightState = lightId ? byId.get(lightId) : null;
      if (lightState?.state === "on") {
        activeScenes.push(scriptId);
      } else {
        recentSceneTriggers.delete(scriptId);
      }
    }

    return {
      configured: true,
      generatedAt: new Date().toISOString(),
      boilerHeating,
      activeScenes,
      rooms,
    };
  }, { force: forceRefresh });
}

export async function setRoomTemperature(roomId, temperature) {
  const room = HOME_ROOMS[roomId];
  const temp = Number(temperature);
  if (!room || !Number.isFinite(temp) || temp < 5 || temp > 30) {
    return { status: 400, body: { error: "Invalid room or temperature (5-30)" } };
  }
  const rounded = Math.round(temp * 2) / 2;
  await callHomeAssistantService("climate", "set_temperature", {
    entity_id: room.entities,
    temperature: rounded,
  });
  homeControlsCache.invalidate();
  return { status: 200, body: { ok: true, room: roomId, temperature: rounded } };
}

export async function triggerHomeScript(entityId, actionInput) {
  const scriptId = String(entityId || "");
  const action = actionInput === "off" ? "off" : "on";
  if (!HOME_SCRIPTS.has(scriptId)) {
    return { status: 400, body: { error: "Unknown script" } };
  }
  if (action === "off") {
    const lightId = SCENE_LIGHT_CHECKS[scriptId];
    if (lightId) {
      await callHomeAssistantService("light", "turn_off", { entity_id: lightId });
    }
    recentSceneTriggers.delete(scriptId);
    if (scriptId === "script.extension_evening" || scriptId === "script.cabinets_dim") {
      recentSceneTriggers.delete("script.extension_evening");
      recentSceneTriggers.delete("script.cabinets_dim");
    }
  } else {
    const directLights = SCENE_DIRECT_LIGHTS[scriptId] || [];
    await Promise.allSettled([
      callHomeAssistantService("script", "turn_on", { entity_id: scriptId }),
      ...directLights.map((l) => callHomeAssistantService("light", "turn_on", l)),
    ]);
    recentSceneTriggers.set(scriptId, Date.now());
  }
  homeControlsCache.invalidate();
  return { status: 200, body: { ok: true, script: scriptId, action } };
}
