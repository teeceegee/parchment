export const $ = (selector, root = document) => root.querySelector(selector);

export const formatDate = (date, options) => new Intl.DateTimeFormat(undefined, options).format(date);

export const startOfDay = (date) => new Date(date.getFullYear(), date.getMonth(), date.getDate());

export function dateKey(date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

export const escapeHtml = (value) =>
  String(value).replace(/[&<>"']/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#039;",
  }[character]));

export function pulseClass(element, className) {
  if (!element) return;
  element.classList.remove(className);
  void element.offsetWidth;
  element.classList.add(className);
}

export function buildLcarsHeaderClock() {
  return `
    <div class="clock modal-clock" role="button" tabindex="0" aria-label="Refresh Parchment">
      <div class="modal-clock-date js-lcars-date"><span></span><span></span><span></span></div>
      <span class="modal-clock-time js-lcars-time">--:--</span>
    </div>
  `;
}

const TIME_FMT = new Intl.DateTimeFormat(undefined, { hour: "2-digit", minute: "2-digit" });
const WEEKDAY_DAY_FMT = new Intl.DateTimeFormat(undefined, { weekday: "long", day: "numeric" });
const MONTH_FMT = new Intl.DateTimeFormat(undefined, { month: "long" });
const YEAR_FMT = new Intl.DateTimeFormat(undefined, { year: "numeric" });

let lastTimeText = "";
let lastDateHtml = "";
let lastStardate = "";
let lastTimeNodeCount = 0;
let lastDateNodeCount = 0;

export function updateClock() {
  const now = new Date();
  const timeText = TIME_FMT.format(now);
  const timeNodes = document.querySelectorAll("#time, .js-lcars-time");
  if (timeText !== lastTimeText || timeNodes.length !== lastTimeNodeCount) {
    lastTimeText = timeText;
    lastTimeNodeCount = timeNodes.length;
    timeNodes.forEach((el) => {
      if (el.textContent !== timeText) el.textContent = timeText;
    });
  }

  const dateHtml = [WEEKDAY_DAY_FMT.format(now), MONTH_FMT.format(now), YEAR_FMT.format(now)]
    .map((part) => `<span>${escapeHtml(part)}</span>`)
    .join("");
  const dateNodes = document.querySelectorAll("#date, .js-lcars-date");
  if (dateHtml !== lastDateHtml || dateNodes.length !== lastDateNodeCount) {
    lastDateHtml = dateHtml;
    lastDateNodeCount = dateNodes.length;
    dateNodes.forEach((el) => {
      if (el.innerHTML !== dateHtml) el.innerHTML = dateHtml;
    });
  }

  const startOfYear = new Date(now.getFullYear(), 0, 1);
  const dayOfYear = Math.floor((now - startOfYear) / 86400000) + 1;
  const frac = Math.floor(((now.getHours() * 60 + now.getMinutes()) / 1440) * 10);
  const stardate = `SD ${now.getFullYear()}.${String(dayOfYear).padStart(3, "0")}.${frac}`;
  if (stardate !== lastStardate) {
    lastStardate = stardate;
    const stardateEl = $("#stardate");
    if (stardateEl) stardateEl.textContent = stardate;
  }
}
