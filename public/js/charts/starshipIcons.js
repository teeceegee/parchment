export function pickShipClass(hex) {
  const s = String(hex || "0");
  let hash = 0;
  for (let i = 0; i < s.length; i++) {
    hash = (hash * 31 + s.charCodeAt(i)) >>> 0;
  }
  const bucket = hash % 20;
  if (bucket < 7) return "federation"; // 35%
  if (bucket < 11) return "klingon";   // 20%
  if (bucket < 15) return "romulan";   // 20%
  if (bucket < 18) return "vulcan";    // 15%
  return "cardassian";                 // 10%
}

export function buildPlaneSvg(headingDeg, movement, isSelected, hex = "") {
  const color = isSelected
    ? "#ffffff"
    : movement === "arrival"
      ? "#ffaa44"
      : movement === "departure"
        ? "#4ce0b3"
        : "#99ccff";
  const shipClass = pickShipClass(hex);
  let shapeHtml = "";

  if (shipClass === "klingon") {
    shapeHtml = `
      <path d="M12 1.8 L13.8 4.8 L12.9 7.2 L12.8 11.2 L21.4 15.6 L20.4 17.3 L13.4 14.6 L13.1 19.6 L14.8 21.8 L9.2 21.8 L10.9 19.6 L10.6 14.6 L3.6 17.3 L2.6 15.6 L11.2 11.2 L11.1 7.2 L10.2 4.8 Z" fill="${color}" stroke="#000" stroke-width="0.9" stroke-linejoin="round" />
      <rect x="2.2" y="13.5" width="1.6" height="4.8" rx="0.7" fill="${color}" stroke="#000" stroke-width="0.7" />
      <rect x="20.2" y="13.5" width="1.6" height="4.8" rx="0.7" fill="${color}" stroke="#000" stroke-width="0.7" />
    `;
  } else if (shipClass === "romulan") {
    shapeHtml = `
      <path d="M12 2 L14.4 6.2 L13.2 8.2 L18.6 10.2 L20.8 14.6 L19.6 20.6 L17.6 20.6 L18.2 15.2 L15.4 12.2 L12 11.2 L8.6 12.2 L5.8 15.2 L6.4 20.6 L4.4 20.6 L3.2 14.6 L5.4 10.2 L10.8 8.2 L9.6 6.2 Z" fill="${color}" stroke="#000" stroke-width="0.9" stroke-linejoin="round" />
      <path d="M7.6 17.5 Q12 20.8 16.4 17.5" fill="none" stroke="${color}" stroke-width="2.1" stroke-linecap="round" />
    `;
  } else if (shipClass === "vulcan") {
    shapeHtml = `
      <circle cx="12" cy="14.2" r="7.2" fill="none" stroke="#000" stroke-width="3.6" />
      <circle cx="12" cy="14.2" r="7.2" fill="none" stroke="${color}" stroke-width="2.1" />
      <path d="M12 1.6 L13.7 8.4 L13.4 21.8 L12 22.6 L10.6 21.8 L10.3 8.4 Z" fill="${color}" stroke="#000" stroke-width="0.9" stroke-linejoin="round" />
    `;
  } else if (shipClass === "cardassian") {
    shapeHtml = `
      <path d="M12 2.2 L15.2 4.6 L19.8 7.8 L18.2 11.6 L14.2 12.4 L13.2 21.8 L12 22.4 L10.8 21.8 L9.8 12.4 L5.8 11.6 L4.2 7.8 L8.8 4.6 Z" fill="${color}" stroke="#000" stroke-width="0.9" stroke-linejoin="round" />
      <circle cx="12" cy="7.2" r="1.3" fill="#000" opacity="0.55" />
    `;
  } else {
    shapeHtml = `
      <ellipse cx="12" cy="7.4" rx="6.6" ry="5.1" fill="${color}" stroke="#000" stroke-width="0.9" />
      <path d="M10.4 11.4 L13.6 11.4 L13.1 17.5 L12 18.7 L10.9 17.5 Z" fill="${color}" stroke="#000" stroke-width="0.8" stroke-linejoin="round" />
      <path d="M10.6 14.2 L7.1 15.8 M13.4 14.2 L16.9 15.8" stroke="${color}" stroke-width="1.6" stroke-linecap="round" />
      <rect x="5.4" y="13.2" width="2.3" height="8.2" rx="1.15" fill="${color}" stroke="#000" stroke-width="0.8" />
      <rect x="16.3" y="13.2" width="2.3" height="8.2" rx="1.15" fill="${color}" stroke="#000" stroke-width="0.8" />
      <circle cx="12" cy="7.2" r="1.2" fill="#000" opacity="0.55" />
    `;
  }

  return `
    <svg class="airspace-plane-svg" data-ship="${shipClass}" viewBox="0 0 24 24" style="transform: rotate(${Math.round(headingDeg || 0)}deg)" aria-hidden="true">
      ${shapeHtml}
    </svg>
  `;
}
