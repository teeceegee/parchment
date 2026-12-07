export const DEFAULT_ORIGIN = {
  latitude: 55.027203,
  longitude: -1.518937,
  timezone: "Europe/London",
};

export const CALENDAR_COLOURS = {
  Home: "#3867d6",
  Work: "#b04a36",
  Family: "#2d8a62",
};

export const NEXUS_KML_URL = "https://metro-rti.nexus.org.uk/api/geo/trainstatuses.kml";

// Approximate Yellow Line run time (minutes) to Northumberland Park
export const YELLOW_TO_CITY_MINS = [
  ["st james", 42],
  ["monument", 40], // platform 3 only (eastbound out of St James)
  ["manors", 38],
  ["byker", 36],
  ["chillingham road", 34],
  ["walkergate", 32],
  ["wallsend", 30],
  ["hadrian road", 27],
  ["howdon", 25],
  ["percy main", 22],
  ["meadow well", 20],
  ["north shields", 17],
  ["tynemouth", 14],
  ["cullercoats", 12],
  ["whitley bay", 10],
  ["monkseaton", 7],
  ["west monkseaton", 5],
  ["shiremoor", 2],
  ["northumberland park", 0],
];

export const YELLOW_TO_COAST_MINS = [
  ["south shields", 46],
  ["chichester", 44],
  ["tyne dock", 41],
  ["simonside", 39],
  ["bede", 37],
  ["jarrow", 34],
  ["hebburn", 31],
  ["pelaw", 28],
  ["heworth", 26],
  ["felling", 24],
  ["gateshead stadium", 22],
  ["gateshead", 20],
  ["central station", 18],
  ["monument", 16], // platform 2 only (northbound out of Central)
  ["haymarket", 15],
  ["jesmond", 13],
  ["west jesmond", 11],
  ["ilford road", 9],
  ["south gosforth", 8],
  ["longbenton", 5],
  ["four lane ends", 4],
  ["benton", 2],
  ["palmersville", 1],
  ["northumberland park", 0],
];

export const DRIVING_DESTINATIONS = [
  {
    id: "stella-house",
    name: "Stella House",
    lat: 54.969,
    lon: -1.713,
    routeHint: "Newburn Riverside",
    peakAddMins: { am: 10, pm: 11 },
  },
  {
    id: "dukes-academy",
    name: "Duke's Academy",
    lat: 55.1758,
    lon: -1.5477,
    routeHint: "Ashington · A189",
    peakAddMins: { am: 5, pm: 6 },
  },
  {
    id: "newcastle-city-centre",
    name: "Newcastle City Centre",
    lat: 54.978252,
    lon: -1.613157,
    routeHint: "A1058 Coast Rd",
    peakAddMins: { am: 9, pm: 10 },
  },
];

export const VEHICLES = [
  {
    name: "Poppy",
    registry: "T50-TCG",
    model: "Hyundai Ioniq 5",
    batteryId: "sensor.poppy_ev_battery_level",
    rangeId: "sensor.poppy_ev_range_miles",
    chargeId: "binary_sensor.poppy_ev_battery_charge",
    plugId: "binary_sensor.poppy_ev_battery_plug",
    lockId: "lock.poppy_door_lock",
    odometerId: "sensor.poppy_ev_odometer_miles",
    auxBatteryId: "sensor.poppy_car_battery_level",
    avgEfficiencyId: "sensor.poppy_average_efficiency",
    chargingPowerId: "sensor.poppy_ev_charging_power",
    estChargeId: "sensor.poppy_estimated_charge_duration",
    estFastChargeId: "sensor.poppy_estimated_fast_charge_duration",
    regenId: "sensor.poppy_total_energy_regeneration",
    chargePortId: "binary_sensor.poppy_ev_charge_port",
    climateId: "binary_sensor.poppy_air_conditioner",
    climateControlId: "climate.poppy_climate_control",
    setTempId: "sensor.poppy_set_temperature",
    defrostId: "binary_sensor.poppy_defrost",
    tireWarnId: "binary_sensor.poppy_tire_pressure_all",
    lastUpdatedId: "sensor.poppy_last_updated_at",
    locationId: "device_tracker.poppy_location",
    tireIds: {
      fl: "sensor.poppy_tire_pressure_front_left",
      fr: "sensor.poppy_tire_pressure_front_right",
      rl: "sensor.poppy_tire_pressure_rear_left",
      rr: "sensor.poppy_tire_pressure_rear_right",
    },
    openingChecks: [
      ["binary_sensor.poppy_front_left_door", "Front Left Door"],
      ["binary_sensor.poppy_front_right_door", "Front Right Door"],
      ["binary_sensor.poppy_back_left_door", "Rear Left Door"],
      ["binary_sensor.poppy_back_right_door", "Rear Right Door"],
      ["binary_sensor.poppy_hood", "Bonnet"],
      ["binary_sensor.poppy_trunk", "Boot"],
    ],
  },
  {
    name: "May",
    registry: "T40-GCG",
    model: "Hyundai Ioniq 5",
    batteryId: "sensor.ioniq_5_ev_battery_level",
    rangeId: "sensor.may_ev_range_miles",
    chargeId: "binary_sensor.ioniq_5_ev_battery_charge",
    plugId: "binary_sensor.ioniq_5_ev_battery_plug",
    lockId: "lock.ioniq_5_door_lock",
    odometerId: "sensor.may_ev_odometer_miles",
    auxBatteryId: "sensor.ioniq_5_car_battery_level",
    avgEfficiencyId: "sensor.may_average_efficiency",
    chargingPowerId: "sensor.ioniq_5_ev_charging_power",
    estChargeId: "sensor.ioniq_5_estimated_charge_duration",
    estFastChargeId: "sensor.ioniq_5_estimated_fast_charge_duration",
    regenId: "sensor.ioniq_5_total_energy_regeneration",
    chargePortId: "binary_sensor.ioniq_5_ev_charge_port",
    climateId: "binary_sensor.ioniq_5_air_conditioner",
    climateControlId: "climate.ioniq_5_climate_control",
    setTempId: "sensor.ioniq_5_set_temperature",
    defrostId: "binary_sensor.ioniq_5_defrost",
    tireWarnId: "binary_sensor.ioniq_5_tire_pressure_all",
    lastUpdatedId: "sensor.ioniq_5_last_updated_at",
    locationId: "device_tracker.ioniq_5_location",
    openingChecks: [
      ["binary_sensor.ioniq_5_front_left_door", "Front Left Door"],
      ["binary_sensor.ioniq_5_front_right_door", "Front Right Door"],
      ["binary_sensor.ioniq_5_back_left_door", "Rear Left Door"],
      ["binary_sensor.ioniq_5_back_right_door", "Rear Right Door"],
      ["binary_sensor.ioniq_5_hood", "Bonnet"],
      ["binary_sensor.ioniq_5_trunk", "Boot"],
    ],
  },
];

export const HOME_ROOMS = {
  bedroom: { label: "Bedroom", entities: ["climate.trv_bedroom_front", "climate.trv_bedroom_rear_2"] },
  living_room: { label: "Living Room", entities: ["climate.trv_living_room_front", "climate.trv_living_room_rear"] },
  kitchen: { label: "Kitchen/Extension", entities: ["climate.trv_kitchen"] },
  office: { label: "Office", entities: ["climate.trv_tony_s_office"] },
  study: { label: "Study", entities: ["climate.trv_graeme_study"] },
};

export const BOILER_STATE_ENTITY = "binary_sensor.your_thermostat_state";

export const HOME_SCRIPTS = new Set([
  "script.extension_evening",
  "script.living_room_calm",
  "script.cabinets_dim",
]);

export const SCENE_LIGHT_CHECKS = {
  "script.extension_evening": "light.extension",
  "script.living_room_calm": "light.living_room",
  "script.cabinets_dim": "light.kitchen",
};

export const SCENE_DIRECT_LIGHTS = {
  "script.extension_evening": [
    { entity_id: "light.extension_lights", brightness: 143 },
    { entity_id: "light.extension_lightstrip", brightness: 165 },
    { entity_id: "light.extension_lamp_top", brightness: 150 },
    { entity_id: "light.extension_lamp_middle", brightness: 165 },
    { entity_id: "light.extension_lamp_bottom", brightness: 92 },
  ],
  "script.living_room_calm": [
    { entity_id: "light.living_room", brightness: 121 },
    { entity_id: "light.smart_rgb_bulb_2010231812886490832448e1e93876ed", brightness: 76 },
  ],
  "script.cabinets_dim": [
    { entity_id: "light.kitchen_lightstrip_right", brightness: 77 },
    { entity_id: "light.kitchen_strip_left_2", brightness: 77 },
    { entity_id: "light.kitchen_lightstrip_corner", brightness: 77 },
  ],
};

export const LIFE_SUPPORT_CONFIG = {
  elecPrevCostId: "sensor.octopus_energy_electricity_22j0011993_1580000343668_previous_accumulative_cost",
  gasPrevCostId: "sensor.octopus_energy_gas_g4f91876841900_7439418309_previous_accumulative_cost",
  gasPrevKwhId: "sensor.octopus_energy_gas_g4f91876841900_7439418309_previous_accumulative_consumption_kwh",
  roomSensors: {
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
  },
  ambientSpaces: [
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
  ],
  lights: [
    { id: "light.living_room", label: "Living Room" },
    { id: "light.kitchen", label: "Kitchen" },
    { id: "light.extension", label: "Extension" },
    { id: "light.bedroom", label: "Bedroom" },
    { id: "light.hall", label: "Hallway" },
    { id: "light.landing", label: "Landing" },
    { id: "light.tonys_office", label: "Office" },
    { id: "light.outdoors", label: "Outdoors" },
    { id: "light.patio", label: "Patio" },
  ],
  crewEntities: [
    { id: "person.tony_caddies_green", label: "Tony" },
    { id: "person.graeme", label: "Graeme" },
  ],
  batteryExcludeRe: /(poppy|ioniq_5|may_|iphone|watch|neo_phobos|tcg17|tcg4air|zappi|charge_target)/i,
  batteryLowThreshold: 25,
};
