import {
  BOILER_STATE_ENTITY,
  HOME_ROOMS,
  HOME_SCRIPTS,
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

const ELEC_PREV_COST_ID = "sensor.octopus_energy_electricity_22j0011993_1580000343668_previous_accumulative_consumption_cost";
const GAS_PREV_KWH_ID = "sensor.octopus_energy_gas_g4f91876841900_7439418309_previous_accumulative_consumption_kwh";

async function get30DayEnergySpend(gasRateGbp, gasStandingGbp) {
  return energyHistoryCache.get(async () => {
    try {
      const stats = await queryHomeAssistantStatistics([ELEC_PREV_COST_ID, GAS_PREV_KWH_ID], {
        days: 31,
        period: "day",
        types: ["state"],
      });
      if (!stats) return null;
      const elecSeries = (stats[ELEC_PREV_COST_ID] || []).slice(-30);
      const gasSeries = (stats[GAS_PREV_KWH_ID] || []).slice(-30);
      const rate = Number.isFinite(gasRateGbp) ? gasRateGbp : 0.0665;
      const standing = Number.isFinite(gasStandingGbp) ? gasStandingGbp : 0.29;

      const byDate = new Map();
      for (const pt of elecSeries) {
        const dayKey = new Date(pt.start).toISOString().slice(0, 10);
        const val = Number(pt.state);
        if (!byDate.has(dayKey)) byDate.set(dayKey, { date: dayKey, elecGbp: 0, gasGbp: 0, gasKwh: 0 });
        if (Number.isFinite(val) && val >= 0) byDate.get(dayKey).elecGbp = Math.round(val * 100) / 100;
      }
      for (const pt of gasSeries) {
        const dayKey = new Date(pt.start).toISOString().slice(0, 10);
        const kwh = Number(pt.state);
        if (!byDate.has(dayKey)) byDate.set(dayKey, { date: dayKey, elecGbp: 0, gasGbp: 0, gasKwh: 0 });
        if (Number.isFinite(kwh) && kwh >= 0) {
          byDate.get(dayKey).gasKwh = Math.round(kwh * 10) / 10;
          byDate.get(dayKey).gasGbp = Math.round((kwh * rate + standing) * 100) / 100;
        }
      }
      const daily = [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date)).slice(-30);
      const electricityGbp = Math.round(daily.reduce((acc, d) => acc + d.elecGbp, 0) * 100) / 100;
      const gasGbp = Math.round(daily.reduce((acc, d) => acc + d.gasGbp, 0) * 100) / 100;
      const gasKwh = Math.round(daily.reduce((acc, d) => acc + d.gasKwh, 0) * 10) / 10;
      return {
        days: daily.length,
        electricityGbp,
        gasGbp,
        gasKwh,
        totalGbp: Math.round((electricityGbp + gasGbp) * 100) / 100,
        daily,
      };
    } catch {
      return null;
    }
  });
}

const ROOM_SENSORS = {
  bedroom: {
    tempId: "sensor.timmerflotte_temp_hmd_sensor_temperature_3",
    humidityId: "sensor.timmerflotte_temp_hmd_sensor_humidity_3",
    windowIds: ["binary_sensor.trv_bedroom_front_window", "binary_sensor.trv_bedroom_rear_window_2"],
    batteryIds: ["sensor.trv_bedroom_front_battery", "sensor.trv_bedroom_rear_battery_2"],
  },
  living_room: {
    tempId: "sensor.timmerflotte_temp_hmd_sensor_temperature_2",
    humidityId: "sensor.timmerflotte_temp_hmd_sensor_humidity_2",
    windowIds: ["binary_sensor.trv_living_room_front_window", "binary_sensor.trv_living_room_rear_window"],
    batteryIds: ["sensor.trv_living_room_front_battery", "sensor.trv_living_room_rear_battery"],
  },
  kitchen: {
    tempId: "sensor.timmerflotte_temp_hmd_sensor_temperature",
    humidityId: "sensor.timmerflotte_temp_hmd_sensor_humidity",
    windowIds: ["binary_sensor.trv_kitchen_window", "binary_sensor.trv_extension_window"],
    batteryIds: ["sensor.trv_kitchen_battery", "sensor.trv_extension_battery"],
  },
  office: {
    windowIds: ["binary_sensor.trv_tony_s_office_window_2"],
    batteryIds: ["sensor.trv_tony_s_office_battery_2"],
  },
  study: {
    windowIds: ["binary_sensor.smart_thermostat_valve_0300f72f_window"],
    batteryIds: [],
  },
};

const AMBIENT_SPACES = [
  {
    id: "hallway",
    label: "Hallway",
    tempId: "sensor.your_thermostat_current_temperature",
  },
  {
    id: "top_floor",
    label: "Top Floor",
    tempId: "sensor.top_floor_thermometer_temperature",
    humidityId: "sensor.top_floor_thermometer_humidity",
  },
  {
    id: "garage",
    label: "Shuttle Bay (Garage)",
    tempId: "sensor.zbeacon_th01_temperature",
    humidityId: "sensor.zbeacon_th01_humidity",
  },
];

const LIFE_SUPPORT_LIGHTS = [
  { id: "light.living_room", label: "Living Room" },
  { id: "light.kitchen", label: "Kitchen" },
  { id: "light.extension", label: "Extension" },
  { id: "light.bedroom", label: "Bedroom" },
  { id: "light.hall", label: "Hallway" },
  { id: "light.landing", label: "Landing" },
  { id: "light.tonys_office", label: "Office" },
  { id: "light.outdoors", label: "Outdoors" },
  { id: "light.patio", label: "Patio" },
];

const ALLOWED_LIGHT_IDS = new Set(LIFE_SUPPORT_LIGHTS.map((l) => l.id));

const CREW_ENTITIES = [
  { id: "person.tony_caddies_green", label: "Tony" },
  { id: "person.graeme", label: "Graeme" },
];

const BATTERY_EXCLUDE_RE = /(poppy|ioniq_5|may_|iphone|watch|neo_phobos|tcg17|tcg4air|zappi|charge_target)/i;
const BATTERY_LOW_THRESHOLD = 25;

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
    const gasStanding = haNumericState(byId, "sensor.octopus_energy_gas_g4f91876841900_7439418309_current_standing_charge");
    const elecPrevCost = haNumericState(byId, ELEC_PREV_COST_ID);
    const elecPrevKwh = haNumericState(byId, "sensor.octopus_energy_electricity_22j0011993_1580000343668_previous_accumulative_consumption");
    const gasPrevKwh = haNumericState(byId, GAS_PREV_KWH_ID);
    const gasPrevCost = gasPrevKwh !== null
      ? Math.round((gasPrevKwh * (gasRate ?? 0.0665) + (gasStanding ?? 0.29)) * 100) / 100
      : null;

    const electricity = {
      demandW: haNumericState(byId, "sensor.octopus_energy_electricity_22j0011993_1580000343668_current_demand"),
      yesterdayKwh: elecPrevKwh,
      yesterdayGbp: elecPrevCost !== null ? Math.round(elecPrevCost * 100) / 100 : null,
      rateGbp: haNumericState(byId, "sensor.octopus_energy_electricity_22j0011993_1580000343668_current_rate"),
      offPeak: haBoolState(byId, "binary_sensor.octopus_energy_electricity_22j0011993_1580000343668_off_peak"),
    };

    const gas = {
      yesterdayKwh: gasPrevKwh,
      yesterdayGbp: gasPrevCost,
      rateGbp: gasRate,
    };

    const spend30d = await get30DayEnergySpend(gasRate, gasStanding);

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
