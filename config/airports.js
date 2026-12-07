export const NCL_AIRPORT = {
  icao: "EGNT",
  iata: "NCL",
  name: "Newcastle International",
  lat: 55.0375,
  lon: -1.6917,
};

export const SECTOR_RADIUS_NM = 60;
export const NCL_SWEEP_RADIUS_NM = 150;

export const IATA_CITY_MAP = {
  LHR: "London Heathrow",
  LGW: "London Gatwick",
  BRS: "Bristol",
  SOU: "Southampton",
  EXT: "Exeter",
  BHD: "Belfast City",
  BFS: "Belfast Intl",
  DUB: "Dublin",
  ABZ: "Aberdeen",
  JER: "Jersey",
  GCI: "Guernsey",
  IOM: "Isle of Man",
  AMS: "Amsterdam",
  CDG: "Paris CDG",
  DXB: "Dubai",
  ALC: "Alicante",
  AGP: "Malaga",
  PMI: "Palma de Mallorca",
  TFS: "Tenerife South",
  LPA: "Gran Canaria",
  ACE: "Lanzarote",
  FAO: "Faro",
  KRK: "Krakow",
  GDN: "Gdansk",
  WRO: "Wroclaw",
  BGO: "Bergen",
  SVG: "Stavanger",
  CPH: "Copenhagen",
  DUS: "Dusseldorf",
  FRA: "Frankfurt",
  GVA: "Geneva",
  FCO: "Rome",
  MLA: "Malta",
  PFO: "Paphos",
  LCA: "Larnaca",
  AYT: "Antalya",
  DLM: "Dalaman",
  BJV: "Bodrum",
  HRG: "Hurghada",
  SSH: "Sharm el-Sheikh",
  CUN: "Cancun",
  MCO: "Orlando",
  REU: "Reus",
  IBZ: "Ibiza",
  MAH: "Menorca",
  FUE: "Fuerteventura",
  CFU: "Corfu",
  RHO: "Rhodes",
  HER: "Heraklion",
  ZTH: "Zakynthos",
  EWR: "Newark",
};

export function cityForIata(iata) {
  const code = String(iata || "").toUpperCase();
  return IATA_CITY_MAP[code] || code || null;
}
