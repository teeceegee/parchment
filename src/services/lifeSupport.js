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
} from "./homeAssistant.js";

const lifeSupportCache = createAsyncCache(10 * 1000);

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

    const electricity = {
      demandW: haNumericState(byId, "sensor.octopus_energy_electricity_22j0011993_1580000343668_current_demand"),
      todayKwh: haNumericState(byId, "sensor.octopus_energy_electricity_22j0011993_1580000343668_current_accumulative_consumption"),
      todayCostGbp: haNumericState(byId, "sensor.octopus_energy_electricity_22j0011993_1580000343668_current_accumulative_cost"),
      rateGbp: haNumericState(byId, "sensor.octopus_energy_electricity_22j0011993_1580000343668_current_rate"),
      offPeak: haBoolState(byId, "binary_sensor.octopus_energy_electricity_22j0011993_1580000343668_off_peak"),
    };

    const gas = {
      todayKwh: haNumericState(byId, "sensor.octopus_energy_gas_g4f91876841900_7439418309_current_accumulative_consumption_kwh"),
      todayCostGbp: haNumericState(byId, "sensor.octopus_energy_gas_g4f91876841900_7439418309_current_accumulative_cost"),
      rateGbp: haNumericState(byId, "sensor.octopus_energy_gas_g4f91876841900_7439418309_current_rate"),
    };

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
      energy: { electricity, gas },
      appliances,
      activeScenes,
      lights,
      security: { alarmState, crew },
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
