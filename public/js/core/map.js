import { escapeHtml } from "./dom.js";

/**
 * Initializes a Leaflet dark night-tile map using Parchment's cached /api/map-tile proxy.
 */
export function createLcarsNightMap(element, [lat, lon], zoom = 14, { maxZoom = 19, minZoom = 4 } = {}) {
  if (!element || !window.L) return null;
  const map = window.L.map(element, {
    zoomControl: false,
    attributionControl: false,
  }).setView([lat, lon], zoom);
  window.L.tileLayer("/api/map-tile/{z}/{x}/{y}.png", { maxZoom, minZoom }).addTo(map);
  setTimeout(() => map.invalidateSize(), 70);
  return map;
}

export function addLcarsBeacon(map, lat, lon, label) {
  if (!map || !window.L) return null;
  const beaconIcon = window.L.divIcon({
    className: "shuttle-beacon-wrap",
    html: `<span class="shuttle-beacon-ring"></span><span class="shuttle-beacon-dot"></span><span class="shuttle-beacon-tag">${escapeHtml(label)}</span>`,
    iconSize: [24, 24],
    iconAnchor: [12, 12],
  });
  return window.L.marker([lat, lon], { icon: beaconIcon }).addTo(map);
}
