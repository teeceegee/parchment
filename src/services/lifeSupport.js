import {
  BOILER_STATE_ENTITY,
  HOME_ROOMS,
  HOME_SCRIPTS,
  LIFE_SUPPORT_CONFIG,
  SCENE_LIGHT_CHECKS,
} from "../../config/household.js";
import { createAsyncCache } from "../lib/cache.js";
import {
  callHomeAssistantService,
  getHomeAssistantStates,
  haBoolState,
  haNumericState,
  isHomeAssistantConfigured,
  queryHomeAssistantStatistics,
} from "./homeAssistant.js";

const lifeSupportCache = createAsyncCache(10 * 1000);
const energyHistoryCache = createAsyncCache(60 * 60 * 1000);

const {
  elecPrevCostId: ELEC_PREV_COST_ID,
  gasPrevCostId: GAS_PREV_COST_ID,
  gasPrevKwhId: GAS_PREV_KWH_ID,
  roomSensors: ROOM_SENSORS,
  ambientSpaces: AMBIENT_SPACES,
  lights: LIFE_SUPPORT_LIGHTS,
  crewEntities: CREW_ENTITIES,
  batteryExcludeRe: BATTERY_EXCLUDE_RE,
  batteryLowThreshold: BATTERY_LOW_THRESHOLD,
} = LIFE_SUPPORT_CONFIG;

async function get30DayEnergySpend() {
  return energyHistoryCache.get(async () => {
    try {
      const stats = await queryHomeAssistantStatistics([ELEC_PREV_COST_ID, GAS_PREV_COST_ID], {
        days: 31,
        period: "day",
        types: ["state"],
      });
      if (!stats) return null;
      const elecSeries = (stats[ELEC_PREV_COST_ID] || []).slice(-30);
      const gasSeries = (stats[GAS_PREV_COST_ID] || []).slice(-30);

      const byDate = new Map();
      for (const pt of elecSeries) {
        const dayKey = new Date(pt.start).toISOString().slice(0, 10);
        const val = Number(pt.state);
        if (!byDate.has(dayKey)) byDate.set(dayKey, { date: dayKey, elecGbp: 0, gasGbp: 0 });
        if (Number.isFinite(val) && val >= 0) byDate.get(dayKey).elecGbp = Math.round(val * 100) / 100;
      }
      for (const pt of gasSeries) {
        const dayKey = new Date(pt.start).toISOString().slice(0, 10);
        const val = Number(pt.state);
        if (!byDate.has(dayKey)) byDate.set(dayKey, { date: dayKey, elecGbp: 0, gasGbp: 0 });
        if (Number.isFinite(val) && val >= 0) byDate.get(dayKey).gasGbp = Math.round(val * 100) / 100;
      }
      const daily = [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date)).slice(-30);
      const electricityGbp = Math.round(daily.reduce((acc, d) => acc + d.elecGbp, 0) * 100) / 100;
      const gasGbp = Math.round(daily.reduce((acc, d) => acc + d.gasGbp, 0) * 100) / 100;
      return {
        days: daily.length,
        electricityGbp,
        gasGbp,
        totalGbp: Math.round((electricityGbp + gasGbp) * 100) / 100,
        daily,
      };
    } catch {
      return null;
    }
  });
}

const ALLOWED_LIGHT_IDS = new Set(LIFE_SUPPORT_LIGHTS.map((l) => l.id));

function collectBatteryAttention(byId) {
  const attention = [];
  let totalMonitored = 0;
  const seenNames = new Set();

  for (const [eid, s] of byId.entries()) {
    if (BATTERY_EXCLUDE_RE.test(eid)) continue;
    const dom = eid.split(".")[0];
    const dc = s?.attributes?.device_class;

    if (dom === "sensor" && dc === "battery") {
      if (/type|voltage|state|charging|health/i.test(eid)) continue;
      const pct = Number(s.state);
      if (!Number.isFinite(pct)) continue;
      totalMonitored += 1;
      if (pct <= BATTERY_LOW_THRESHOLD) {
        const rawName = s.attributes?.friendly_name || eid;
        const label = rawName.replace(/\s+Battery(\s+Level)?$/i, "").trim();
        const key = `${label.toLowerCase()}:${Math.round(pct)}`;
        if (seenNames.has(key)) continue;
        seenNames.add(key);
        attention.push({
          id: eid,
          label,
          pct: Math.round(pct),
          critical: pct <= 15,
        });
      }
    } else if (dom === "binary_sensor" && dc === "battery") {
      if (s.state === "unavailable" || s.state === "unknown") continue;
      totalMonitored += 1;
      if (s.state === "on") {
        const rawName = s.attributes?.friendly_name || eid;
        const label = rawName.replace(/\s+Battery$/i, "").trim();
        attention.push({
          id: eid,
          label,
          pct: null,
          critical: true,
        });
      }
    }
  }

  attention.sort((a, b) => (a.pct ?? 0) - (b.pct ?? 0));
  return { totalMonitored, attention };
}

export async function getLifeSupport(forceRefresh = false) {
  if (!isHomeAssistantConfigured()) {
    return { configured: false, error: "Home Assistant token not configured." };
  }
  return lifeSupportCache.get(async () => {
    const byId = await getHomeAssistantStates({ force: forceRefresh });

    const zones = Object.entries(HOME_ROOMS).map(([id, cfg]) => {
      const states = cfg.entities.map((eid) => byId.get(eid)).filter(Boolean);
      const sensorCfg = ROOM_SENSORS[id] || {};
      const dedicatedTemp = sensorCfg.tempId ? haNumericState(byId, sensorCfg.tempId) : null;
      const trvTemps = states.map((s) => Number(s.attributes?.current_temperature)).filter(Number.isFinite);
      const currentTemp = dedicatedTemp !== null
        ? Math.round(dedicatedTemp * 10) / 10
        : trvTemps.length
          ? Math.round((trvTemps.reduce((a, b) => a + b, 0) / trvTemps.length) * 10) / 10
          : null;
      const targets = states.map((s) => Number(s.attributes?.temperature)).filter(Number.isFinite);
      const targetTemp = targets.length
        ? Math.round((targets.reduce((a, b) => a + b, 0) / targets.length) * 2) / 2
        : null;
      const humidity = sensorCfg.humidityId ? haNumericState(byId, sensorCfg.humidityId) : null;
      const windowOpen = (sensorCfg.windowIds || []).some((wid) => haBoolState(byId, wid));
      const batteries = (sensorCfg.batteryIds || []).map((bid) => haNumericState(byId, bid)).filter(Number.isFinite);
      const minBattery = batteries.length ? Math.round(Math.min(...batteries)) : null;
      const heating =
        states.some((s) => s.attributes?.hvac_action === "heating") ||
        (currentTemp !== null && targetTemp !== null && targetTemp > currentTemp && states.some((s) => s.state !== "off"));

      return {
        id,
        label: cfg.label,
        currentTemp,
        targetTemp,
        humidity: humidity !== null ? Math.round(humidity) : null,
        heating,
        windowOpen,
        minBattery,
      };
    });

    const ambient = AMBIENT_SPACES.map((space) => {
      const temp = haNumericState(byId, space.tempId);
      const humidity = space.humidityId ? haNumericState(byId, space.humidityId) : null;
      return {
        id: space.id,
        label: space.label,
        temp: temp !== null ? Math.round(temp * 10) / 10 : null,
        humidity: humidity !== null ? Math.round(humidity) : null,
      };
    });

    const boilerHeating = haBoolState(byId, BOILER_STATE_ENTITY);
    const boilerBoost = haBoolState(byId, "binary_sensor.your_thermostat_boost");
    const trvDemand = haBoolState(byId, "binary_sensor.any_trv_calling_for_heat");
    const waterHeater = byId.get("water_heater.your_thermostat")?.state || null;
    const thermostatMode = byId.get("sensor.your_thermostat_mode")?.state || null;

    const gasRate = haNumericState(byId, "sensor.octopus_energy_gas_g4f91876841900_7439418309_current_rate");
    const elecPrevCost = haNumericState(byId, ELEC_PREV_COST_ID);
    const elecPrevKwh = haNumericState(byId, "sensor.octopus_energy_electricity_22j0011993_1580000343668_previous_accumulative_consumption");
    const gasPrevKwh = haNumericState(byId, GAS_PREV_KWH_ID);
    const gasPrevCost = haNumericState(byId, GAS_PREV_COST_ID);

    const electricity = {
      demandW: haNumericState(byId, "sensor.myenergi_hub_20867418_power_grid")
        ?? haNumericState(byId, "sensor.myenergi_hub_20867418_home_consumption"),
      yesterdayKwh: elecPrevKwh,
      yesterdayGbp: elecPrevCost !== null ? Math.round(elecPrevCost * 100) / 100 : null,
      rateGbp: haNumericState(byId, "sensor.octopus_energy_electricity_22j0011993_1580000343668_current_rate"),
      offPeak: haBoolState(byId, "binary_sensor.octopus_energy_electricity_22j0011993_1580000343668_off_peak"),
    };

    const gas = {
      yesterdayKwh: gasPrevKwh,
      yesterdayGbp: gasPrevCost !== null ? Math.round(gasPrevCost * 100) / 100 : null,
      rateGbp: gasRate,
    };

    const spend30d = await get30DayEnergySpend();

    const appliances = [
      {
        id: "washer",
        label: "Washer",
        active: haBoolState(byId, "binary_sensor.washing_machine_power"),
        powerW: haNumericState(byId, "sensor.washing_machine_power"),
      },
      {
        id: "dryer",
        label: "Dryer",
        active: haBoolState(byId, "binary_sensor.tumble_dryer_power"),
        powerW: haNumericState(byId, "sensor.tumble_dryer_power"),
      },
    ];

    const activeScenes = [];
    for (const scriptId of HOME_SCRIPTS) {
      const lightId = SCENE_LIGHT_CHECKS[scriptId];
      if (lightId && byId.get(lightId)?.state === "on") {
        activeScenes.push(scriptId);
      }
    }

    const lights = LIFE_SUPPORT_LIGHTS.map((item) => {
      const s = byId.get(item.id);
      const state = s?.state || "unavailable";
      const rawBri = Number(s?.attributes?.brightness);
      const brightnessPct = state === "on" && Number.isFinite(rawBri)
        ? Math.max(1, Math.round((rawBri / 255) * 100))
        : state === "on"
          ? 100
          : 0;
      return {
        id: item.id,
        label: item.label,
        available: state !== "unavailable" && state !== "unknown",
        on: state === "on",
        brightnessPct,
      };
    });

    const alarmState = byId.get("alarm_control_panel.newcastle_upon_tyne_alarm")?.state || "unknown";
    const crew = CREW_ENTITIES.map((member) => {
      const s = byId.get(member.id);
      return {
        id: member.id,
        label: member.label,
        home: s?.state === "home",
        state: s?.state || "unknown",
      };
    });
    const batteries = collectBatteryAttention(byId);

    return {
      configured: true,
      generatedAt: new Date().toISOString(),
      zones,
      ambient,
      boiler: {
        heating: boilerHeating,
        boost: boilerBoost,
        trvDemand,
        waterHeater,
        mode: thermostatMode,
      },
      energy: { electricity, gas, spend30d },
      appliances,
      activeScenes,
      lights,
      security: { alarmState, crew },
      batteries,
    };
  }, { force: forceRefresh });
}

export async function toggleLifeSupportLight(entityId, turnOn) {
  const id = String(entityId || "");
  if (!ALLOWED_LIGHT_IDS.has(id)) {
    return { status: 400, body: { error: "Unknown light entity" } };
  }
  const service = turnOn ? "turn_on" : "turn_off";
  await callHomeAssistantService("light", service, { entity_id: id });
  lifeSupportCache.invalidate();
  return { status: 200, body: { ok: true, entityId: id, on: Boolean(turnOn) } };
}
