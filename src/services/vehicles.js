import { VEHICLES } from "../../config/household.js";
import { createAsyncCache } from "../lib/cache.js";
import {
  callHomeAssistantService,
  getHomeAssistantStates,
  haBoolState,
  haNumericState,
  isHomeAssistantConfigured,
} from "./homeAssistant.js";

const vehiclesCache = createAsyncCache(25 * 1000);

function projectEv(byId, cfg) {
  const battery = haNumericState(byId, cfg.batteryId);
  const range = haNumericState(byId, cfg.rangeId);
  const lockState = byId.get(cfg.lockId)?.state;
  const odometer = haNumericState(byId, cfg.odometerId);
  const auxBattery = haNumericState(byId, cfg.auxBatteryId);
  const avgEfficiency = haNumericState(byId, cfg.avgEfficiencyId);
  const chargingPower = haNumericState(byId, cfg.chargingPowerId);
  const estChargeMin = haNumericState(byId, cfg.estChargeId);
  const estFastChargeMin = haNumericState(byId, cfg.estFastChargeId);
  const regenWh = haNumericState(byId, cfg.regenId);
  const openings = (cfg.openingChecks || [])
    .filter(([eid]) => haBoolState(byId, eid) === true)
    .map(([, label]) => label);
  const kpaToPsi = (eid) => {
    const val = haNumericState(byId, eid);
    return val !== null ? Math.round(val * 0.145038) : null;
  };
  const tiresPsi = cfg.tireIds
    ? {
        fl: kpaToPsi(cfg.tireIds.fl),
        fr: kpaToPsi(cfg.tireIds.fr),
        rl: kpaToPsi(cfg.tireIds.rl),
        rr: kpaToPsi(cfg.tireIds.rr),
      }
    : null;
  const lastUpdatedRaw = byId.get(cfg.lastUpdatedId)?.state;
  const locState = cfg.locationId ? byId.get(cfg.locationId) : null;
  const climateEntity = cfg.climateControlId ? byId.get(cfg.climateControlId) : null;
  const rawAttrTemp = climateEntity?.attributes?.temperature;
  const attrTemp = Number(rawAttrTemp);
  const setTemp = rawAttrTemp != null && Number.isFinite(attrTemp) ? attrTemp : haNumericState(byId, cfg.setTempId);
  const attrCabin = Number(climateEntity?.attributes?.current_temperature);
  const cabinTemp = climateEntity?.attributes?.current_temperature != null && Number.isFinite(attrCabin)
    ? attrCabin
    : null;
  const lat = Number(locState?.attributes?.latitude);
  const lon = Number(locState?.attributes?.longitude);
  const rawZone = locState?.state;
  const zone =
    rawZone && !["unknown", "unavailable"].includes(rawZone)
      ? rawZone === "not_home"
        ? "AWAY"
        : rawZone.toUpperCase()
      : null;

  const climateOn = haBoolState(byId, cfg.climateId) || climateEntity?.state === "auto";
  const defrostOn = haBoolState(byId, cfg.defrostId);
  const climateMode = climateOn || defrostOn
    ? (setTemp !== null && setTemp < 19 && !defrostOn ? "cool" : "heat")
    : "off";

  return {
    name: cfg.name,
    registry: cfg.registry,
    model: cfg.model || "Hyundai Ioniq 5",
    battery: battery !== null ? Math.round(battery) : null,
    range: range !== null ? Math.round(range) : null,
    charging: haBoolState(byId, cfg.chargeId),
    plugged: haBoolState(byId, cfg.plugId),
    locked: lockState === "locked" ? true : lockState === "unlocked" ? false : null,
    location: Number.isFinite(lat) && Number.isFinite(lon) ? { lat, lon, zone } : null,
    details: {
      odometerMiles: odometer !== null ? Math.round(odometer) : null,
      auxBattery: auxBattery !== null ? Math.round(auxBattery) : null,
      avgEfficiency: avgEfficiency !== null ? Number(avgEfficiency.toFixed(2)) : null,
      chargingPower: chargingPower !== null ? Number(chargingPower.toFixed(1)) : null,
      estChargeMin: estChargeMin !== null ? Math.round(estChargeMin) : null,
      estFastChargeMin: estFastChargeMin !== null ? Math.round(estFastChargeMin) : null,
      regenKwh: regenWh !== null ? Number((regenWh / 1000).toFixed(1)) : null,
      chargePortOpen: haBoolState(byId, cfg.chargePortId),
      climateOn,
      climateMode,
      setTemp: setTemp !== null ? Number(setTemp.toFixed(1)) : null,
      cabinTemp: cabinTemp !== null ? Number(cabinTemp.toFixed(1)) : null,
      defrostOn,
      tireWarning: haBoolState(byId, cfg.tireWarnId),
      tiresPsi,
      openings,
      lastUpdated: lastUpdatedRaw && !["unknown", "unavailable"].includes(lastUpdatedRaw) ? lastUpdatedRaw : null,
    },
  };
}

export async function getVehiclesTelemetry(forceRefresh = false) {
  if (!isHomeAssistantConfigured()) {
    return { configured: false, error: "Home Assistant token not configured.", evs: [] };
  }
  return vehiclesCache.get(async () => {
    const byId = await getHomeAssistantStates({ force: forceRefresh });
    return {
      configured: true,
      generatedAt: new Date().toISOString(),
      evs: VEHICLES.map((cfg) => projectEv(byId, cfg)),
    };
  }, { force: forceRefresh });
}

export function getCachedVehiclesFallback() {
  return vehiclesCache.cached?.evs || [];
}

export async function setVehicleClimate(vehicleName, actionInput) {
  if (!isHomeAssistantConfigured()) {
    return { status: 503, body: { error: "Home Assistant token not configured." } };
  }
  const key = String(vehicleName || "").trim().toLowerCase();
  const cfg = VEHICLES.find((v) => v.name.toLowerCase() === key);
  const action = String(actionInput || "").trim().toLowerCase();
  if (!cfg || !cfg.climateControlId || !["heat", "cool", "off"].includes(action)) {
    return { status: 400, body: { error: "Invalid vehicle or climate action (heat|cool|off)" } };
  }

  let temperature = null;
  if (action === "off") {
    await callHomeAssistantService("climate", "turn_off", {
      entity_id: cfg.climateControlId,
    });
  } else {
    temperature = action === "heat" ? 22 : 16;
    await callHomeAssistantService("climate", "set_temperature", {
      entity_id: cfg.climateControlId,
      temperature,
      hvac_mode: "auto",
    });
  }
  vehiclesCache.invalidate();
  return { status: 200, body: { ok: true, vehicle: cfg.name, action, temperature } };
}
