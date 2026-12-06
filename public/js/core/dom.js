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

export function updateClock() {
  const now = new Date();
  const timeEl = $("#time");
  const dateEl = $("#date");
  if (timeEl) {
    timeEl.textContent = formatDate(now, { hour: "2-digit", minute: "2-digit" });
  }
  if (dateEl) {
    dateEl.innerHTML = [
      formatDate(now, { weekday: "long", day: "numeric" }),
      formatDate(now, { month: "long" }),
      formatDate(now, { year: "numeric" }),
    ]
      .map((part) => `<span>${escapeHtml(part)}</span>`)
      .join("");
  }
  const startOfYear = new Date(now.getFullYear(), 0, 1);
  const dayOfYear = Math.floor((now - startOfYear) / 86400000) + 1;
  const frac = Math.floor(((now.getHours() * 60 + now.getMinutes()) / 1440) * 10);
  const stardateEl = $("#stardate");
  if (stardateEl) {
    stardateEl.textContent = `SD ${now.getFullYear()}.${String(dayOfYear).padStart(3, "0")}.${frac}`;
  }
}
