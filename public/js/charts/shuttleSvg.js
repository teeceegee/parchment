import { escapeHtml } from "../core/dom.js";

export function buildTngShuttleSvg(ev) {
  const nameUpper = escapeHtml(String(ev.name || "SHUTTLE").toUpperCase());
  const regUpper = escapeHtml(String(ev.registry || "NCC-1701").toUpperCase());
  const livery = {
    top0: "#e6e9ef",
    top1: "#c4cbd6",
    top2: "#9aa3b2",
    belly0: "#7c8798",
    belly1: "#4e5868",
    nac0: "#d6dbe4",
    nac1: "#a6b0c0",
    nac2: "#737d8f",
    dorsal: "#adb6c4",
    pylon: "#7c8798",
    stroke: "#242c3b",
    panel: "rgba(30,38,52,0.42)",
    textMain: "#18202c",
    textReg: "#232c3d",
    stripe1: "#b83b28",
    stripe2: "#ff9933",
  };
  const mode = ev?.details?.climateMode || "off";
  const climateClass = mode === "heat" ? " is-heating-active" : mode === "cool" ? " is-cooling-active" : "";
  const warpGlow = ev.charging ? "#66d9ff" : ev.plugged ? "#99ccff" : "#3b82b8";
  const bussardGlow = ev.charging ? "#ff6b35" : "#d94e28";
  return `
    <svg class="shuttle-svg${ev.charging ? " is-charging" : ""}${climateClass}" viewBox="0 0 820 290" role="img" aria-label="Starfleet Type-6 Shuttlecraft ${nameUpper}">
      <defs>
        <linearGradient id="bayWallGrad" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#3a332b" />
          <stop offset="60%" stop-color="#584e42" />
          <stop offset="100%" stop-color="#36302a" />
        </linearGradient>
        <linearGradient id="bayDeckGrad" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#222326" />
          <stop offset="45%" stop-color="#16171a" />
          <stop offset="100%" stop-color="#0b0c0e" />
        </linearGradient>
        <linearGradient id="bayDoorGlow" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="rgba(102, 217, 255, 0.16)" />
          <stop offset="50%" stop-color="rgba(153, 204, 255, 0.08)" />
          <stop offset="100%" stop-color="rgba(102, 217, 255, 0.22)" />
        </linearGradient>
        <linearGradient id="bayLightCone" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="rgba(255, 224, 160, 0.14)" />
          <stop offset="100%" stop-color="rgba(255, 224, 160, 0)" />
        </linearGradient>
        <linearGradient id="hullTopGrad" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="${livery.top0}" />
          <stop offset="55%" stop-color="${livery.top1}" />
          <stop offset="100%" stop-color="${livery.top2}" />
        </linearGradient>
        <linearGradient id="hullBellyGrad" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="${livery.belly0}" />
          <stop offset="100%" stop-color="${livery.belly1}" />
        </linearGradient>
        <linearGradient id="nacelleBodyGrad" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="${livery.nac0}" />
          <stop offset="50%" stop-color="${livery.nac1}" />
          <stop offset="100%" stop-color="${livery.nac2}" />
        </linearGradient>
        <linearGradient id="cockpitGrad" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stop-color="#4b7599" />
          <stop offset="60%" stop-color="#192a3d" />
          <stop offset="100%" stop-color="#0b131e" />
        </linearGradient>
        <linearGradient id="warpGlowGrad" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stop-color="${warpGlow}" stop-opacity="0.95" />
          <stop offset="100%" stop-color="#1e4e7a" stop-opacity="0.7" />
        </linearGradient>
        <radialGradient id="bussardGrad" cx="35%" cy="45%" r="65%">
          <stop offset="0%" stop-color="#ffb86c" />
          <stop offset="45%" stop-color="${bussardGlow}" />
          <stop offset="100%" stop-color="#7a1c0c" />
        </radialGradient>
      </defs>

      <rect width="820" height="214" rx="10" fill="url(#bayWallGrad)" />
      <path d="M 0 0 L 820 0 L 820 214 L 0 214 Z" fill="none" stroke="#2c2b2e" stroke-width="2" />
      <path d="M 38 0 L 66 214 M 112 0 L 130 214 M 708 0 L 690 214 M 782 0 L 754 214" stroke="#2c2a29" stroke-width="7" />
      <rect x="200" y="18" width="420" height="196" rx="4" fill="#18191c" stroke="#2c2a29" stroke-width="5" />
      <rect x="206" y="24" width="408" height="190" fill="url(#bayDoorGlow)" />
      <line x1="206" y1="54" x2="614" y2="54" stroke="rgba(102, 217, 255, 0.14)" stroke-width="1" />
      <line x1="206" y1="88" x2="614" y2="88" stroke="rgba(102, 217, 255, 0.14)" stroke-width="1" />
      <line x1="206" y1="122" x2="614" y2="122" stroke="rgba(102, 217, 255, 0.14)" stroke-width="1" />
      <line x1="206" y1="156" x2="614" y2="156" stroke="rgba(102, 217, 255, 0.14)" stroke-width="1" />
      <polygon points="220,16 320,16 355,214 185,214" fill="url(#bayLightCone)" />
      <polygon points="500,16 600,16 635,214 465,214" fill="url(#bayLightCone)" />
      <rect x="216" y="10" width="108" height="6" rx="3" fill="#fff0d1" opacity="0.92" />
      <rect x="496" y="10" width="108" height="6" rx="3" fill="#fff0d1" opacity="0.92" />
      <rect x="16" y="72" width="14" height="58" rx="4" fill="#e6a832" opacity="0.82" />
      <rect x="16" y="138" width="14" height="28" rx="4" fill="#6b9ac4" opacity="0.78" />
      <rect x="790" y="72" width="14" height="58" rx="4" fill="#c97b63" opacity="0.82" />
      <rect x="790" y="138" width="14" height="28" rx="4" fill="#e6a832" opacity="0.78" />

      <rect x="0" y="214" width="820" height="76" rx="6" fill="url(#bayDeckGrad)" />
      <line x1="0" y1="214" x2="820" y2="214" stroke="#4a4640" stroke-width="2" />
      <line x1="152" y1="214" x2="54" y2="290" stroke="rgba(255,255,255,0.08)" stroke-width="1.5" />
      <line x1="668" y1="214" x2="766" y2="290" stroke="rgba(255,255,255,0.08)" stroke-width="1.5" />
      <path d="M 150 250 L 670 250" stroke="#e6b830" stroke-width="3" stroke-dasharray="28 12" opacity="0.85" />
      <path d="M 110 274 L 710 274" stroke="rgba(230,184,48,0.45)" stroke-width="2" />
      <text x="64" y="268" fill="#e6b830" font-family="Antonio, 'DIN Condensed', sans-serif" font-size="14" font-weight="800" letter-spacing="2" opacity="0.92">BAY 02</text>

      <ellipse cx="400" cy="244" rx="225" ry="12" fill="rgba(0,0,0,0.68)" />

      <path d="M 225 224 L 245 242 L 320 242 L 330 226" fill="none" stroke="#6c778c" stroke-width="4.5" stroke-linejoin="round" />
      <path d="M 480 224 L 492 242 L 568 242 L 580 226" fill="none" stroke="#6c778c" stroke-width="4.5" stroke-linejoin="round" />

      <path d="M 556 122 L 626 132 L 634 196 L 560 218 Z" fill="${livery.belly0}" stroke="${livery.stroke}" stroke-width="1.8" />
      <rect x="614" y="144" width="14" height="38" rx="3" fill="#ff7b3b" opacity="0.88" />
      <path d="M 106 176 L 154 218 L 574 224 L 610 198 L 570 174 Z" fill="url(#hullBellyGrad)" stroke="${livery.stroke}" stroke-width="1.8" />
      <path d="M 96 154 L 166 94 L 268 78 L 538 78 L 586 112 L 598 176 L 562 204 L 146 200 L 96 172 Z" fill="url(#hullTopGrad)" stroke="${livery.stroke}" stroke-width="2" stroke-linejoin="round" />

      <path d="M 122 146 L 176 102 L 254 92 L 244 146 Z" fill="url(#cockpitGrad)" stroke="${livery.stroke}" stroke-width="1.8" />
      <path d="M 136 140 L 180 107 L 204 103 L 164 140 Z" fill="rgba(153,204,255,0.32)" />
      <line x1="186" y1="99" x2="178" y2="146" stroke="#3c4b62" stroke-width="2" />

      <path d="M 278 78 L 294 67 L 482 67 L 500 78 Z" fill="${livery.dorsal}" stroke="${livery.stroke}" stroke-width="1.6" />
      <rect x="330" y="69" width="76" height="5" rx="2" fill="#d9623b" opacity="0.9" />

      <path d="M 244 148 L 572 148 L 568 156 L 238 156 Z" fill="${livery.stripe1}" />
      <path d="M 240 158 L 566 158 L 564 162 L 236 162 Z" fill="${livery.stripe2}" />

      <line x1="268" y1="78" x2="254" y2="198" stroke="${livery.panel}" stroke-width="1.5" />
      <line x1="484" y1="78" x2="484" y2="202" stroke="${livery.panel}" stroke-width="1.5" />
      <rect x="284" y="166" width="52" height="24" rx="4" fill="rgba(0,0,0,0.22)" stroke="${livery.panel}" stroke-width="1.2" />

      <text x="368" y="101" text-anchor="middle" fill="${livery.textReg}" font-family="Antonio, 'DIN Condensed', sans-serif" font-size="11.5" font-weight="700" letter-spacing="2.8">USS ENTERPRISE · ${regUpper}</text>
      <text x="368" y="138" text-anchor="middle" fill="${livery.textMain}" font-family="Antonio, 'DIN Condensed', sans-serif" font-size="38" font-weight="800" letter-spacing="6">${nameUpper}</text>

      <path d="M 468 176 L 520 176 L 548 214 L 492 214 Z" fill="${livery.pylon}" stroke="${livery.stroke}" stroke-width="1.8" />
      <path d="M 322 192 L 664 192 Q 692 192 702 210 Q 692 228 664 228 L 322 228 Z" fill="url(#nacelleBodyGrad)" stroke="${livery.stroke}" stroke-width="2" />
      <g class="shuttle-bussard">
        <path d="M 322 192 Q 290 192 284 210 Q 290 228 322 228 Z" fill="url(#bussardGrad)" stroke="${livery.stroke}" stroke-width="1.8" />
        <ellipse cx="304" cy="206" rx="9" ry="4" fill="rgba(255,230,190,0.45)" />
      </g>
      <rect x="358" y="201" width="290" height="11" rx="5.5" fill="url(#warpGlowGrad)" stroke="#141c29" stroke-width="1.5" class="shuttle-warp-grille" />
      <line x1="420" y1="201" x2="420" y2="212" stroke="rgba(10,16,28,0.5)" stroke-width="2" />
      <line x1="485" y1="201" x2="485" y2="212" stroke="rgba(10,16,28,0.5)" stroke-width="2" />
      <line x1="550" y1="201" x2="550" y2="212" stroke="rgba(10,16,28,0.5)" stroke-width="2" />
    </svg>
  `;
}
