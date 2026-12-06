const state = { view: "agenda", offset: 0, events: [] };
const $ = (selector) => document.querySelector(selector);
let pullStartY = null;

const formatDate = (date, options) => new Intl.DateTimeFormat(undefined, options).format(date);
const startOfDay = (date) => new Date(date.getFullYear(), date.getMonth(), date.getDate());
const escapeHtml = (value) => String(value).replace(/[&<>"']/g, (character) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;" }[character]));
const appointmentPattern = /\b(appointment|meeting|meet-up|meetup|conference|call|interview|session|lesson|class|school|workshop|briefing|review|check-in|catch-up|consultation|doctor|gp|dentist|dental|hygienist|orthodont|optician|optometrist|eye test|hospital|clinic|physio|physiotherapy|therapy|therapist|hair|haircut|barber|salon|nail|massage|chiropod|podiat|vaccin|flu jab)\b/i;
const eventPattern = /\b(concert|gig|cinema|film|movie|theatre|theater|show|festival|match|ticket|booking|reservation|restaurant|dinner|lunch|brunch|exhibition|museum|tour|flight|train)\b/i;

function weatherIcon(condition, small = false) {
  const name = condition.toLowerCase();
  const slug = name.includes("partly") ? "partly-cloudy-day"
    : name.includes("thunder") ? "thunderstorms"
    : name.includes("snow") ? "snow"
    : name.includes("drizzle") ? "drizzle"
    : name.includes("rain") || name.includes("showers") ? "rain"
    : name.includes("fog") ? "fog"
    : name.includes("cloud") ? "cloudy"
    : "clear-day";
  return `<img class="weather-icon${small ? " weather-icon-small" : ""}" src="/weather-icons/${slug}.svg" alt="" aria-hidden="true">`;
}

document.addEventListener("touchstart", (event) => {
  if (event.touches.length === 1 && event.touches[0].clientY <= 32 && window.scrollY === 0) {
    pullStartY = event.touches[0].clientY;
  }
}, { passive: true });

document.addEventListener("touchend", (event) => {
  if (pullStartY !== null && event.changedTouches.length === 1 && event.changedTouches[0].clientY - pullStartY >= 96) {
    window.location.reload();
  }
  pullStartY = null;
}, { passive: true });

function updateClock() {
  const now = new Date();
  $("#time").textContent = formatDate(now, { hour: "2-digit", minute: "2-digit" });
  $("#date").innerHTML = [
    formatDate(now, { weekday: "long", day: "numeric" }),
    formatDate(now, { month: "long" }),
    formatDate(now, { year: "numeric" }),
  ].map((part) => `<span>${escapeHtml(part)}</span>`).join("");

  const startOfYear = new Date(now.getFullYear(), 0, 1);
  const dayOfYear = Math.floor((now - startOfYear) / 86400000) + 1;
  const frac = Math.floor(((now.getHours() * 60 + now.getMinutes()) / 1440) * 10);
  const stardateEl = $("#stardate");
  if (stardateEl) {
    stardateEl.textContent = `SD ${now.getFullYear()}.${String(dayOfYear).padStart(3, "0")}.${frac}`;
  }
}

function rangeForState() {
  const base = startOfDay(new Date());
  base.setDate(base.getDate() + state.offset);
  if (state.view === "appointments" || state.view === "events") {
    const end = new Date(base);
    end.setDate(end.getDate() + 31);
    return { start: base, end };
  }
  if (state.view === "month") {
    const monthStart = new Date(base.getFullYear(), base.getMonth(), 1);
    const gridStart = new Date(monthStart);
    gridStart.setDate(gridStart.getDate() - gridStart.getDay());
    const gridEnd = new Date(gridStart);
    gridEnd.setDate(gridEnd.getDate() + 42);
    return { start: gridStart, end: gridEnd, monthStart };
  }
  const end = new Date(base);
  end.setDate(end.getDate() + (state.view === "week" ? 7 : 1));
  return { start: base, end };
}

function weatherDateForState() {
  const date = startOfDay(new Date());
  if (state.view !== "month") date.setDate(date.getDate() + state.offset);
  return dateKey(date);
}

function renderHeading(range) {
  const summary = state.view === "appointments" || state.view === "events";
  const label = summary
    ? "NEXT 30 DAYS"
    : state.view === "month"
    ? "MONTH"
    : state.view === "week"
    ? "WEEK"
    : state.view === "agenda" || state.offset === 0
    ? "TODAY"
    : "DAY";
  $(".section-heading").classList.toggle("summary-heading", summary);
  const swipeHint = $("#swipe-hint");
  if (swipeHint) swipeHint.hidden = summary;
  $("#range-label").textContent = label;
  $("#heading").textContent = state.view === "appointments" ? "Appointments"
    : state.view === "events" ? "Events"
    : state.view === "month"
    ? formatDate(range.monthStart, { month: "long", year: "numeric" })
    : state.view === "week"
    ? `${formatDate(range.start, { day: "numeric", month: "short" })} – ${formatDate(new Date(range.end - 1), { day: "numeric", month: "short" })}`
    : state.offset === 0 ? "Today" : formatDate(range.start, { weekday: "long", day: "numeric", month: "long" });
}

function pulseClass(element, className) {
  if (!element) return;
  element.classList.remove(className);
  void element.offsetWidth;
  element.classList.add(className);
}

state.navTransition = "mode";

function triggerCalendarTransition(kind = "mode") {
  state.navTransition = kind;
  pulseClass($("#heading"), "lcars-wipe-in");
  pulseClass($(".lcars-sub-rule"), "lcars-rule-strobe");
}

function applyEventsTransition(container) {
  if (!container) return;
  const kind = state.navTransition || "mode";
  container.classList.remove("lcars-enter", "lcars-dir-next", "lcars-dir-prev", "lcars-mode-wipe");
  void container.offsetWidth;
  const dirClass = kind === "next" ? "lcars-dir-next" : kind === "prev" ? "lcars-dir-prev" : "lcars-mode-wipe";
  container.classList.add("lcars-enter", dirClass);
  state.navTransition = "mode";
}

function renderLegend(events) {
  const calendars = [...new Map(events.map((item) => [item.calendar, item])).values()];
  $("#legend").innerHTML = calendars.map((item) => `<span class="legend-item"><span class="legend-dot" style="background:${item.colour}"></span>${item.calendar === "iCloud" ? "Tony" : escapeHtml(item.calendar)}</span>`).join("");
}

function renderEvents(events) {
  const container = $("#events");
  if (!events.length) {
    container.innerHTML = '<div class="empty">Nothing scheduled. A clear day.</div>';
    applyEventsTransition(container);
    return;
  }
  let previousDay = "";
  let itemIdx = 0;
  container.innerHTML = events.map((item) => {
    const start = new Date(item.start);
    const end = new Date(item.end);
    const location = item.location ? `<p class="event-meta">${escapeHtml(item.location)}</p>` : "";
    const dayKey = dateKey(start);
    const dayHeading = state.view === "week" && dayKey !== previousDay
      ? `<h3 class="event-day-heading" style="--item-i:${itemIdx++}">${formatDate(start, { weekday: "long", day: "numeric", month: "long" })}</h3>`
      : "";
    previousDay = dayKey;
    return `${dayHeading}<article class="event" style="--event-colour:${escapeHtml(item.colour)};--item-i:${itemIdx++}">
      <time class="event-time" datetime="${item.start}"><span class="event-start">${formatDate(start, { hour: "numeric", minute: "2-digit" })}</span><span class="event-end">${formatDate(end, { hour: "numeric", minute: "2-digit" })}</span></time>
      <span class="event-bar" aria-hidden="true"></span>
      <div><h3 class="event-title">${escapeHtml(item.title)}</h3>${location}</div>
    </article>`;
  }).join("");
  applyEventsTransition(container);
}

function eventSearchText(item) {
  return `${item.title || ""} ${item.location || ""} ${item.calendar || ""}`;
}

function renderUpcomingEvents(events, kind) {
  const container = $("#events");
  if (!events.length) {
    container.innerHTML = `<div class="empty">No ${kind === "appointments" ? "appointments" : "booked events"} in the next 30 days.</div>`;
    applyEventsTransition(container);
    return;
  }
  let previousDay = "";
  let itemIdx = 0;
  container.innerHTML = events.map((item) => {
    const start = new Date(item.start);
    const end = new Date(item.end);
    const location = item.location ? `<p class="event-meta">${escapeHtml(item.location)}</p>` : "";
    const dayKey = dateKey(start);
    const dayHeading = dayKey !== previousDay
      ? `<h3 class="event-day-heading" style="--item-i:${itemIdx++}">${formatDate(start, { weekday: "long", day: "numeric", month: "long" })}</h3>`
      : "";
    previousDay = dayKey;
    return `${dayHeading}<article class="event" style="--event-colour:${escapeHtml(item.colour)};--item-i:${itemIdx++}">
      <time class="event-time" datetime="${item.start}"><span class="event-start">${formatDate(start, { hour: "numeric", minute: "2-digit" })}</span><span class="event-end">${formatDate(end, { hour: "numeric", minute: "2-digit" })}</span></time>
      <span class="event-bar" aria-hidden="true"></span>
      <div><h3 class="event-title">${escapeHtml(item.title)}</h3>${location}</div>
    </article>`;
  }).join("");
  applyEventsTransition(container);
}

function dateKey(date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

function binReminderForDate(date) {
  const day = startOfDay(date);
  const mainCollectionAnchor = new Date(2026, 8, 23); // Waste collection
  const gardenCollectionAnchor = new Date(2026, 8, 26);
  const daysFromMainAnchor = Math.round((day - mainCollectionAnchor) / 86400000);
  const daysFromGardenAnchor = Math.round((day - gardenCollectionAnchor) / 86400000);
  const mainCollection = day.getDay() === 3;
  const gardenCollection = day.getDay() === 6 && daysFromGardenAnchor >= 0 && daysFromGardenAnchor % 14 === 0;

  if (mainCollection) {
    const bin = Math.abs(daysFromMainAnchor / 7) % 2 === 0 ? "Waste" : "Recycling";
    return { kind: "collection", text: `${bin} & Food Waste` };
  }
  if (day.getDay() === 2) {
    const tomorrow = new Date(day);
    tomorrow.setDate(tomorrow.getDate() + 1);
    const tomorrowOffset = Math.round((tomorrow - mainCollectionAnchor) / 86400000);
    const bin = Math.abs(tomorrowOffset / 7) % 2 === 0 ? "Waste" : "Recycling";
    return { kind: "put-out", text: `Tomorrow: ${bin} & Food Waste` };
  }
  if (gardenCollection) return { kind: "collection", text: "Garden Waste" };
  if (day.getDay() === 5) {
    const tomorrow = new Date(day);
    tomorrow.setDate(tomorrow.getDate() + 1);
    const tomorrowOffset = Math.round((tomorrow - gardenCollectionAnchor) / 86400000);
    if (tomorrowOffset >= 0 && tomorrowOffset % 14 === 0) return { kind: "put-out", text: "Tomorrow: Garden Waste" };
  }
  return null;
}

function renderBinReminders(range) {
  const container = $("#bin-reminders");
  if (state.view !== "agenda") {
    container.innerHTML = "";
    return;
  }
  const days = state.view === "week"
    ? Array.from({ length: 7 }, (_, index) => {
      const date = new Date(range.start);
      date.setDate(date.getDate() + index);
      return date;
    })
    : [range.start];
  const reminders = days.map((date) => ({ date, reminder: binReminderForDate(date) })).filter((item) => item.reminder);
  container.innerHTML = reminders.map(({ date, reminder }) => `<p class="bin-reminder bin-reminder-${reminder.kind}"><span>${state.view === "week" ? `${formatDate(date, { weekday: "short", day: "numeric", month: "short" })} · ` : ""}</span>${escapeHtml(reminder.text)}</p>`).join("");
}

function renderMonth(events, range) {
  const eventsByDay = new Map();
  for (const item of events) {
    const start = new Date(item.start);
    const end = new Date(item.end);
    const cursor = startOfDay(start);
    const last = startOfDay(end);
    while (cursor <= last) {
      const key = dateKey(cursor);
      const days = eventsByDay.get(key) || new Map();
      days.set(item.calendar, item.colour);
      eventsByDay.set(key, days);
      cursor.setDate(cursor.getDate() + 1);
    }
  }

  const todayKey = dateKey(new Date());
  const monthKey = `${range.monthStart.getFullYear()}-${range.monthStart.getMonth()}`;
  const days = [];
  for (let index = 0; index < 42; index += 1) {
    const day = new Date(range.start);
    day.setDate(day.getDate() + index);
    const key = dateKey(day);
    const coloursForDay = [...(eventsByDay.get(key)?.values() || [])];
    const muted = `${day.getFullYear()}-${day.getMonth()}` !== monthKey;
    const today = key === todayKey;
    const indicators = coloursForDay.map((colour) => `<span class="month-indicator" style="background:${escapeHtml(colour)}"></span>`).join("");
    const rowIdx = Math.floor(index / 7);
    const colIdx = index % 7;
    days.push(`<button class="month-day${muted ? " muted" : ""}${today ? " today" : ""}" style="--row-i:${rowIdx};--col-i:${colIdx}" data-date="${key}" aria-label="${formatDate(day, { weekday: "long", day: "numeric", month: "long" })}${coloursForDay.length ? `, ${coloursForDay.length} calendar${coloursForDay.length === 1 ? "" : "s"} with events` : ", no events"}"><span>${day.getDate()}</span><span class="month-indicators">${indicators}</span></button>`);
  }

  const container = $("#events");
  container.innerHTML = `<div class="month-grid"><div class="weekday-row">${["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((day) => `<span>${day}</span>`).join("")}</div><div class="month-days">${days.join("")}</div></div>`;
  applyEventsTransition(container);
  document.querySelectorAll(".month-day").forEach((button) => button.addEventListener("click", () => {
    const selected = new Date(`${button.dataset.date}T00:00:00`);
    const today = startOfDay(new Date());
    state.offset = Math.round((selected - today) / 86400000);
    state.view = "day";
    document.querySelectorAll(".view-button").forEach((item) => {
      const isDay = item.dataset.view === "day";
      item.classList.toggle("active", isDay);
      if (isDay) pulseClass(item, "lcars-btn-ack");
    });
    triggerCalendarTransition("mode");
    loadCalendar();
  }));
}

async function loadCalendar() {
  const range = rangeForState();
  renderHeading(range);
  pulseClass($("#range-label"), "lcars-ack");
  pulseClass($("#calendar-bar"), "lcars-sweep");
  pulseClass($("#rail-cal"), "lcars-pulse");
  $("#status").textContent = "Updating…";
  loadWeather();
  try {
    const query = new URLSearchParams({ from: range.start.toISOString(), to: range.end.toISOString() });
    const response = await fetch(`/api/calendar?${query}`);
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const data = await response.json();
    state.events = data.events;
    const displayEvents = state.view === "appointments"
      ? state.events.filter((item) => appointmentPattern.test(eventSearchText(item)))
      : state.view === "events"
        ? state.events.filter((item) => !appointmentPattern.test(eventSearchText(item)) && eventPattern.test(eventSearchText(item)))
        : state.events;
    renderLegend(displayEvents);
    if (state.view === "month") renderMonth(displayEvents, range);
    else if (state.view === "appointments" || state.view === "events") renderUpcomingEvents(displayEvents, state.view);
    else renderEvents(displayEvents);
    renderBinReminders(range);
    const stale = data.statuses?.some((item) => item.status !== "ok");
    $("#status").textContent = `${stale ? "CACHED · " : ""}UPDATED ${formatDate(new Date(), { hour: "2-digit", minute: "2-digit" })}`;
    const footerStatus = $("#footer-status");
    if (footerStatus) footerStatus.textContent = stale ? "SYS CACHED" : "SYS ONLINE";
  } catch (error) {
    $("#status").textContent = "Unable to update calendar";
    const footerStatus = $("#footer-status");
    if (footerStatus) footerStatus.textContent = "LINK ERROR";
  }
}

function rainBand(percent) {
  const value = Number(percent);
  if (!Number.isFinite(value) || value < 20) return 0;
  if (value < 40) return 1;
  if (value < 60) return 2;
  if (value < 80) return 3;
  return 4;
}

function windBand(mph) {
  const value = Number(mph);
  if (!Number.isFinite(value) || value < 8) return 0;
  if (value < 15) return 1;
  if (value < 23) return 2;
  if (value < 32) return 3;
  return 4;
}

let latestWeather = null;

async function loadWeather() {
  try {
    const selectedDate = weatherDateForState();
    const today = dateKey(new Date());
    const response = await fetch(`/api/weather?date=${selectedDate}`);
    const data = await response.json();
    if (data.configured && data.available) latestWeather = data;
    if (!data.configured) {
      $("#weather").innerHTML = '<p class="panel-placeholder">Weather location not configured.</p>';
      return;
    }
    if (!data.available) {
      $("#weather-period").textContent = "· NO FORECAST AVAILABLE";
      const iconEl = $("#weather-icon");
      if (iconEl) iconEl.innerHTML = "";
      $("#weather").innerHTML = "";
      return;
    }
    if (selectedDate === today) {
      $("#weather-period").textContent = "· NOW";
    } else {
      const forecastDate = formatDate(new Date(`${selectedDate}T00:00:00`), { weekday: "short", day: "numeric", month: "short" }).toUpperCase();
      $("#weather-period").innerHTML = `· FORECAST FOR <strong class="forecast-date">${forecastDate}</strong>`;
    }
    const hourly = data.hours.map((item, tileIdx) => {
      const rainPct = Math.round(item.precipitationProbability || 0);
      const windMph = Math.round(item.windSpeed || 0);
      return `<div class="weather-hour" style="--tile-i:${tileIdx}"><span>${formatDate(new Date(item.time), { hour: "2-digit", minute: "2-digit", hour12: false })}</span>${weatherIcon(item.condition, true)}<strong>${Math.round(item.temperature)}°</strong><div class="weather-bars"><div class="rain-bar rain-band-${rainBand(rainPct)}" title="Rain ${rainPct}%" aria-label="Rain ${rainPct}%"></div><div class="wind-bar wind-band-${windBand(windMph)}" title="Wind ${windMph} mph" aria-label="Wind ${windMph} mph"></div></div></div>`;
    }).join("");
    const sunrise = formatDate(new Date(data.sunrise), { hour: "2-digit", minute: "2-digit", hour12: false });
    const sunset = formatDate(new Date(data.sunset), { hour: "2-digit", minute: "2-digit", hour12: false });
    const iconEl = $("#weather-icon");
    if (iconEl) iconEl.innerHTML = weatherIcon(data.condition);
    const warning = data.warnings?.[0];
    const warningText = typeof warning === "string" ? warning : warning?.text || "Weather warning";
    const warningColour = typeof warning === "object" && warning?.colour ? warning.colour : "#c65b3d";
    const temperature = warning
      ? `<button class="temperature warning-temperature" style="--warning-colour:${escapeHtml(warningColour)}" type="button" aria-label="Show weather warning">${Math.round(data.maxTemperature)}°</button>`
      : `<strong class="temperature">${Math.round(data.maxTemperature)}°</strong>`;
    const weatherEl = $("#weather");
    weatherEl.innerHTML = `<div class="current-weather">${temperature}<div class="current-weather-icon" aria-hidden="true">${weatherIcon(data.condition)}</div><div class="current-weather-meta"><span class="condition-name">${escapeHtml(data.condition)}</span><small>Low ${Math.round(data.minTemperature)}° · Wind ${Math.round(data.windSpeed)} mph</small></div><div class="weather-stats"><span>Sunrise <strong>${sunrise}</strong></span><span>Sunset <strong>${sunset}</strong></span></div></div><div class="weather-hours">${hourly}</div>`;
    pulseClass($("#weather-period"), "lcars-ack");
    pulseClass($("#weather-bar"), "lcars-sweep");
    pulseClass($("#rail-met"), "lcars-pulse");
    pulseClass(weatherEl, "lcars-enter");
    if (warning) {
      $(".warning-temperature").addEventListener("click", (event) => {
        event.stopPropagation();
        const viewer = document.createElement("div");
        viewer.className = "warning-viewer";
        viewer.innerHTML = `<div class="warning-box" style="--warning-colour:${escapeHtml(warningColour)}"><h3>Weather warning</h3><p>${escapeHtml(warningText)}</p></div>`;
        viewer.addEventListener("click", () => viewer.remove());
        document.body.append(viewer);
      });
    }
  } catch {
    $("#weather-period").textContent = "· NO FORECAST AVAILABLE";
    const iconEl = $("#weather-icon");
    if (iconEl) iconEl.innerHTML = "";
    $("#weather").innerHTML = '<p class="panel-placeholder">Weather temporarily unavailable.</p>';
  }
}

const WALK_TO_STATION_MINS = 10;

const transportState = {
  initialized: false,
  prevOrder: [],
  prevMap: new Map(),
};

function formatTransitClock(value) {
  if (!value) return "—";
  if (/^\d{1,2}:\d{2}$/.test(value)) return value;
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? String(value) : formatDate(d, { hour: "2-digit", minute: "2-digit", hour12: false });
}

function minutesFromNow(hhmm) {
  const match = /^(\d{1,2}):(\d{2})$/.exec(String(hhmm || "").trim());
  if (!match) return null;
  const now = new Date();
  const nowMins = now.getHours() * 60 + now.getMinutes();
  const targetMins = Number(match[1]) * 60 + Number(match[2]);
  let diff = targetMins - nowMins;
  if (diff < -720) diff += 1440;
  if (diff > 720) diff -= 1440;
  return diff;
}

function normalizeDestination(dest, mode) {
  const raw = String(dest || "").trim();
  if (/^st\.?\s*james\b/i.test(raw)) return "Coast";
  if (/^south\s+shields\b/i.test(raw)) return "Newcastle";
  return raw || (mode === "train" ? "Newcastle" : "");
}

function parseDeparture(item, mode) {
  const sched = formatTransitClock(item.scheduled_time);
  const rawExp = String(item.expected_time || "").trim();
  const statusRaw = String(item.status || "").toUpperCase();
  const isCancelled = statusRaw === "CANCELLED";
  const isOnTimeText = /^on\s*time$/i.test(rawExp);
  const isDue = /\b(due|arrived|approaching)\b/i.test(rawExp);
  const expTime = isDue ? "DUE" : isOnTimeText || !rawExp ? sched : formatTransitClock(rawExp);
  const isDelayed = !isDue && !isCancelled && (statusRaw === "DELAYED" || (expTime !== sched && expTime !== "—"));
  const showStrike = isDelayed && sched !== "—" && expTime !== "—";
  const minsAway = isDue
    ? 0
    : Number.isFinite(item.mins_away)
      ? Number(item.mins_away)
      : (minutesFromNow(expTime) ?? minutesFromNow(sched));
  const dest = normalizeDestination(item.destination, mode);
  const key = `${mode}:${item.service_id || `${dest}:${sched}`}`;
  return {
    key,
    mode,
    sched,
    expTime,
    isCancelled,
    isDue,
    isDelayed,
    showStrike,
    minsAway,
    dest,
  };
}

function departureSignature(d) {
  return `${d.dest}|${d.sched}|${d.expTime}|${d.isDelayed ? 1 : 0}|${d.isCancelled ? 1 : 0}`;
}

function renderDepartureRow(d, extraClass = "", timeFlashClass = "") {
  const timeCls = `${d.isDelayed ? " delayed" : d.isDue ? " due" : ""}${timeFlashClass ? ` ${timeFlashClass}` : ""}`;
  return `
    <div class="transit-row${extraClass ? ` ${extraClass}` : ""}" data-key="${escapeHtml(d.key)}">
      <span class="transit-bar ${d.mode}" aria-hidden="true"></span>
      <span class="transit-dest">${escapeHtml(d.dest)}</span>
      <div class="transit-times">
        ${d.showStrike ? `<span class="transit-sched struck">${escapeHtml(d.sched)}</span>` : ""}
        ${d.isCancelled ? '<span class="transit-cancelled">CANCELLED</span>' : `<span class="transit-time${timeCls}">${escapeHtml(d.expTime)}</span>`}
      </div>
    </div>
  `;
}

function renderTransport(data) {
  const container = $("#transport-body");
  if (!container) return;

  const transit = data?.transit;
  const metro = (transit?.metro_departures || []).map((item) => parseDeparture(item, "metro"));
  const trains = (transit?.train_departures || []).map((item) => parseDeparture(item, "train"));
  const alerts = Array.isArray(transit?.alerts) ? transit.alerts : [];

  const reachable = [...metro, ...trains]
    .filter((d) => !d.isDue && d.minsAway !== null && d.minsAway >= WALK_TO_STATION_MINS && d.minsAway <= WALK_TO_STATION_MINS + 60)
    .sort((a, b) => (a.minsAway ?? 999) - (b.minsAway ?? 999))
    .slice(0, 6);

  const nextOrder = reachable.map((d) => d.key);
  const nextMap = new Map(reachable.map((d) => [d.key, departureSignature(d)]));

  if (
    transportState.initialized &&
    nextOrder.length === transportState.prevOrder.length &&
    nextOrder.every((k, i) => k === transportState.prevOrder[i] && nextMap.get(k) === transportState.prevMap.get(k))
  ) {
    return;
  }

  const prevMap = transportState.prevMap;
  const isInitial = !transportState.initialized;

  const alertHtml = alerts.length
    ? `<div class="transport-alert">${escapeHtml(typeof alerts[0] === "string" ? alerts[0] : alerts[0]?.message || alerts[0]?.text || "Service alert")}</div>`
    : "";

  const legendHtml = `
    <div class="transport-legend" aria-label="Transport modes">
      <span class="legend-item"><span class="legend-dot" style="background:var(--lcars-gold)"></span>Metro</span>
      <span class="legend-item"><span class="legend-dot" style="background:var(--lcars-sky)"></span>Northern</span>
    </div>
  `;

  const commitRender = (oldRects) => {
    const listHtml = reachable.length
      ? `<div class="transit-list">${reachable
          .map((d) => {
            const isNew = !isInitial && !prevMap.has(d.key);
            const timeChanged = !isInitial && prevMap.has(d.key) && prevMap.get(d.key) !== nextMap.get(d.key);
            const rowCls = isNew ? "lcars-row-enter" : "";
            const flashCls = timeChanged ? (d.isDelayed ? "lcars-flash-delay" : "lcars-flash-ok") : "";
            return renderDepartureRow(d, rowCls, flashCls);
          })
          .join("")}</div>`
      : `<div class="transport-empty">${escapeHtml(data?.transitError || "No reachable services in the next hour.")}</div>`;

    container.innerHTML = `${alertHtml}${listHtml}${legendHtml}`;

    if (!isInitial && oldRects.size) {
      container.querySelectorAll(".transit-row[data-key]").forEach((row) => {
        const key = row.dataset.key;
        const oldTop = oldRects.get(key);
        if (oldTop === undefined) return;
        const newTop = row.getBoundingClientRect().top;
        const deltaY = oldTop - newTop;
        if (Math.abs(deltaY) < 1) return;
        row.style.transition = "none";
        row.style.transform = `translateY(${deltaY}px)`;
        void row.offsetHeight;
        row.style.transition = "transform 260ms cubic-bezier(0.2, 0.85, 0.3, 1)";
        row.style.transform = "translateY(0)";
      });
    }

    transportState.initialized = true;
    transportState.prevOrder = nextOrder;
    transportState.prevMap = nextMap;
  };

  if (!isInitial) {
    if (commuteState.active === "transport") {
      pulseClass($("#commute-bar"), "lcars-sweep");
      pulseClass($("#rail-trn"), "lcars-pulse");
    }

    const oldRects = new Map();
    const exitingRows = [];
    container.querySelectorAll(".transit-row[data-key]").forEach((row) => {
      const key = row.dataset.key;
      oldRects.set(key, row.getBoundingClientRect().top);
      if (!nextMap.has(key)) exitingRows.push(row);
    });
    if (exitingRows.length) {
      exitingRows.forEach((row) => row.classList.add("lcars-row-exit"));
      setTimeout(() => commitRender(oldRects), 190);
      return;
    }
    commitRender(oldRects);
    return;
  }

  commitRender(new Map());
}

async function loadTransport() {
  try {
    const response = await fetch("/api/commute");
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    renderTransport(await response.json());
  } catch {
    const container = $("#transport-body");
    if (container && !transportState.initialized) {
      container.innerHTML = '<p class="panel-placeholder">Transport data temporarily unavailable.</p>';
    }
  }
}

document.querySelectorAll(".view-button").forEach((button) => button.addEventListener("click", () => {
  document.querySelectorAll(".view-button").forEach((item) => item.classList.remove("active"));
  button.classList.add("active");
  pulseClass(button, "lcars-btn-ack");
  state.view = button.dataset.view;
  if (state.view === "agenda" || state.view === "appointments" || state.view === "events") state.offset = 0;
  triggerCalendarTransition("mode");
  loadCalendar();
}));
function shiftView(direction) {
  if (state.view === "appointments" || state.view === "events") return;
  if (state.view === "month") {
    const anchor = new Date();
    anchor.setDate(anchor.getDate() + state.offset);
    const shifted = new Date(anchor.getFullYear(), anchor.getMonth() + direction, 15);
    const today = startOfDay(new Date());
    state.offset = Math.round((startOfDay(shifted) - today) / 86400000);
  } else state.offset += direction * (state.view === "week" ? 7 : 1);
  triggerCalendarTransition(direction > 0 ? "next" : "prev");
  loadCalendar();
}

const calendarPanel = $("#calendar-panel");
if (calendarPanel) {
  let swipeStartX = null;
  let swipeStartY = null;

  calendarPanel.addEventListener("touchstart", (event) => {
    if (event.touches.length === 1) {
      swipeStartX = event.touches[0].clientX;
      swipeStartY = event.touches[0].clientY;
    }
  }, { passive: true });

  calendarPanel.addEventListener("touchend", (event) => {
    if (swipeStartX !== null && swipeStartY !== null && event.changedTouches.length === 1) {
      const dx = event.changedTouches[0].clientX - swipeStartX;
      const dy = event.changedTouches[0].clientY - swipeStartY;
      if (Math.abs(dx) >= 48 && Math.abs(dx) > Math.abs(dy) * 1.2) {
        shiftView(dx < 0 ? 1 : -1);
      }
    }
    swipeStartX = null;
    swipeStartY = null;
  }, { passive: true });

  calendarPanel.addEventListener("touchcancel", () => {
    swipeStartX = null;
    swipeStartY = null;
  }, { passive: true });

  // Pointer drag support for desktop/mouse/pen
  let pointerStartX = null;
  let pointerStartY = null;
  calendarPanel.addEventListener("pointerdown", (event) => {
    if (event.pointerType === "touch") return;
    if (event.target.closest("button, a")) return;
    pointerStartX = event.clientX;
    pointerStartY = event.clientY;
  });
  calendarPanel.addEventListener("pointerup", (event) => {
    if (event.pointerType === "touch" || pointerStartX === null || pointerStartY === null) return;
    const dx = event.clientX - pointerStartX;
    const dy = event.clientY - pointerStartY;
    if (Math.abs(dx) >= 60 && Math.abs(dx) > Math.abs(dy) * 1.3) {
      shiftView(dx < 0 ? 1 : -1);
    }
    pointerStartX = null;
    pointerStartY = null;
  });
  calendarPanel.addEventListener("pointercancel", () => {
    pointerStartX = null;
    pointerStartY = null;
  });
}

let zenCloseTimer = null;

function openZenModal() {
  const modal = $("#zen-modal");
  const iframe = $("#zen-iframe");
  if (!modal || !iframe) return;
  if (zenCloseTimer) {
    clearTimeout(zenCloseTimer);
    zenCloseTimer = null;
  }
  if (!iframe.src && iframe.dataset.src) {
    iframe.src = iframe.dataset.src;
  }
  modal.classList.remove("lcars-modal-closing");
  modal.hidden = false;
  pulseClass(modal.querySelector(".zen-lcars-frame"), "lcars-frame-poweron");
  $("#zen-modal-close")?.focus();
}

function closeZenModal() {
  const modal = $("#zen-modal");
  if (!modal || modal.hidden || modal.classList.contains("lcars-modal-closing")) return;
  modal.classList.add("lcars-modal-closing");
  zenCloseTimer = setTimeout(() => {
    modal.hidden = true;
    modal.classList.remove("lcars-modal-closing");
    zenCloseTimer = null;
  }, 155);
}

$("#zen-button")?.addEventListener("click", openZenModal);
$("#zen-modal-close")?.addEventListener("click", closeZenModal);
$("#zen-modal")?.addEventListener("click", (event) => {
  if (event.target === $("#zen-modal")) closeZenModal();
});

document.addEventListener("keydown", (event) => {
  const zenModal = $("#zen-modal");
  if (zenModal && !zenModal.hidden) {
    if (event.key === "Escape") closeZenModal();
    return;
  }
  if ($("#route-map-modal") || $("#shuttle-modal") || $("#weather-modal")) return;
  if (event.key === "ArrowLeft") shiftView(-1);
  if (event.key === "ArrowRight") shiftView(1);
});

$("#clock").addEventListener("click", () => window.location.reload());
$("#clock").addEventListener("keydown", (event) => {
  if (event.key === "Enter" || event.key === " ") window.location.reload();
});

let activeRouteMap = null;

function closeRouteMap(immediate = false) {
  const existing = $("#route-map-modal");
  if (!existing) {
    if (activeRouteMap) {
      activeRouteMap.remove();
      activeRouteMap = null;
    }
    return;
  }
  if (immediate) {
    if (activeRouteMap) {
      activeRouteMap.remove();
      activeRouteMap = null;
    }
    existing.remove();
    return;
  }
  if (existing.classList.contains("lcars-modal-closing")) return;
  existing.classList.add("lcars-modal-closing");
  setTimeout(() => {
    if (activeRouteMap) {
      activeRouteMap.remove();
      activeRouteMap = null;
    }
    existing.remove();
  }, 155);
}

function delayStyleForSection(section) {
  const cat = String(section.category || "").toUpperCase();
  const mag = Number(section.magnitude || 1);
  if (cat === "ROAD_CLOSED" || mag >= 3) {
    return { color: "#ff3b3b", label: cat === "ROAD_CLOSED" ? "CLOSED" : "MAJOR DELAY", cls: "major" };
  }
  if (mag === 2) {
    return { color: "#ff6b1a", label: "MODERATE", cls: "moderate" };
  }
  return { color: "#ffaa44", label: cat === "ROAD_WORK" ? "ROADWORKS" : "SLOW TRAFFIC", cls: "minor" };
}

async function openDrivingMap(routeId, routeName) {
  closeRouteMap(true);
  const modal = document.createElement("div");
  modal.id = "route-map-modal";
  modal.className = "route-map-modal";
  modal.setAttribute("role", "dialog");
  modal.setAttribute("aria-modal", "true");
  modal.setAttribute("aria-label", `Route map to ${routeName}`);
  modal.innerHTML = `
    <div class="route-map-header">
      <span class="panel-lozenge left seg-coral" aria-hidden="true"></span>
      <h2 class="route-map-title">${escapeHtml(routeName)}</h2>
      <span class="panel-lozenge right seg-coral" aria-hidden="true"></span>
      <div class="route-map-stats" id="route-map-stats">
        <span class="period-pill seg-peach-text">LOADING ROUTE…</span>
      </div>
      <button type="button" class="route-map-close" id="route-map-close">CLOSE</button>
    </div>
    <div class="route-map-canvas-wrap">
      <div id="route-map-canvas" class="route-map-canvas"></div>
    </div>
    <div class="route-map-footer">
      <div class="route-map-legend">
        <span><span class="legend-dot" style="background:#66ccff"></span>Route</span>
        <span><span class="legend-dot" style="background:#ffaa44"></span>Minor Delay</span>
        <span><span class="legend-dot" style="background:#ff6b1a"></span>Moderate</span>
        <span><span class="legend-dot" style="background:#ff3b3b"></span>Major / Closed</span>
      </div>
      <span class="route-map-summary" id="route-map-summary">Live TomTom Traffic Overlay</span>
    </div>
  `;
  document.body.append(modal);

  $("#route-map-close").addEventListener("click", closeRouteMap);

  try {
    const response = await fetch(`/api/driving/route?id=${encodeURIComponent(routeId)}`);
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const data = await response.json();

    const statsEl = $("#route-map-stats");
    if (statsEl) {
      const delayed = Boolean(data.delayed);
      const delayPill = delayed
        ? `<span class="period-pill route-delay-pill delayed-flash">+${data.delayMinutes}M DELAY</span>`
        : data.delayMinutes > 0
          ? `<span class="period-pill seg-amber-text">+${data.delayMinutes}M</span>`
          : `<span class="period-pill seg-sky-text">ON TIME</span>`;
      statsEl.innerHTML = `
        <span class="period-pill seg-peach-text">${data.minutes} MIN</span>
        <span class="period-pill seg-sky-text">NORMAL ${data.expectedMinutes}M</span>
        <span class="period-pill seg-lilac-text">${data.distanceMiles} MI</span>
        ${delayPill}
      `;
    }

    const summaryEl = $("#route-map-summary");
    const sections = Array.isArray(data.trafficSections) ? data.trafficSections : [];
    if (summaryEl) {
      if (sections.length) {
        const totalDelayMin = Math.max(1, Math.round(sections.reduce((acc, s) => acc + (s.delaySeconds || 0), 0) / 60));
        summaryEl.textContent = `${sections.length} traffic delay section${sections.length === 1 ? "" : "s"} (~${totalDelayMin}m total) · ${data.source}`;
      } else {
        summaryEl.textContent = `No active delay sections on route · ${data.source}`;
      }
    }

    const L = window.L;
    if (!L) throw new Error("Map library failed to load");

    const map = L.map("route-map-canvas", {
      zoomControl: true,
      attributionControl: false,
    });
    activeRouteMap = map;

    L.tileLayer(data.liveTraffic ? "/api/map-tile/{z}/{x}/{y}.png" : "https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 19,
    }).addTo(map);

    if (data.liveTraffic) {
      L.tileLayer("/api/traffic-tile/{z}/{x}/{y}.png", {
        maxZoom: 18,
        opacity: 0.72,
      }).addTo(map);
    }

    const points = Array.isArray(data.points) ? data.points : [];
    if (points.length) {
      // Soft outer glow + crisp LCARS sky route line
      L.polyline(points, { color: "#66ccff", weight: 10, opacity: 0.22, lineJoin: "round" }).addTo(map);
      const mainLine = L.polyline(points, { color: "#66ccff", weight: 5, opacity: 0.92, lineJoin: "round" }).addTo(map);

      // Highlight each live traffic delay section along the route
      for (const section of sections) {
        const start = Math.max(0, Number(section.startIndex) || 0);
        const end = Math.min(points.length - 1, Number(section.endIndex) || start);
        if (end <= start) continue;
        const segPts = points.slice(start, end + 1);
        const style = delayStyleForSection(section);
        L.polyline(segPts, { color: style.color, weight: 12, opacity: 0.35, lineJoin: "round" }).addTo(map);
        L.polyline(segPts, { color: style.color, weight: 7, opacity: 1, lineJoin: "round" }).addTo(map);

        const midPt = segPts[Math.floor(segPts.length / 2)];
        const mins = Math.max(1, Math.round((section.delaySeconds || 0) / 60));
        const speedTxt = Number.isFinite(section.speedMph) ? ` · ${section.speedMph} mph` : "";
        const icon = L.divIcon({
          className: `lcars-delay-pin ${style.cls}`,
          html: `<span>${escapeHtml(style.label)} +${mins}m${escapeHtml(speedTxt)}</span>`,
          iconSize: null,
        });
        L.marker(midPt, { icon }).addTo(map);
      }

      // Origin & Destination markers
      const homeIcon = L.divIcon({
        className: "lcars-map-pin home",
        html: "<span>HOME</span>",
        iconSize: null,
      });
      const destIcon = L.divIcon({
        className: "lcars-map-pin dest",
        html: `<span>${escapeHtml(data.name)}</span>`,
        iconSize: null,
      });
      L.marker(points[0], { icon: homeIcon }).addTo(map);
      L.marker(points[points.length - 1], { icon: destIcon }).addTo(map);

      map.fitBounds(mainLine.getBounds(), { padding: [52, 52] });
    } else if (data.origin && data.destination) {
      map.fitBounds(
        [
          [data.origin.lat, data.origin.lon],
          [data.destination.lat, data.destination.lon],
        ],
        { padding: [52, 52] }
      );
    }
  } catch (err) {
    const canvas = $("#route-map-canvas");
    if (canvas) {
      canvas.innerHTML = `<div class="driving-empty">Unable to load route map (${escapeHtml(err.message)}).</div>`;
    }
  }
}

document.addEventListener("keydown", (event) => {
  if (event.key === "Escape") closeRouteMap();
});

const COMMUTE_ROTATE_MS = 30000;
const commuteState = {
  active: "transport",
  drivingLabel: "FROM HOME",
  timer: null,
};

function setCommuteSlide(mode, animate = true) {
  commuteState.active = mode;
  const isTransport = mode === "transport";
  const transportEl = $("#transport-body");
  const drivingEl = $("#driving-body");
  if (transportEl) transportEl.hidden = !isTransport;
  if (drivingEl) drivingEl.hidden = isTransport;

  const heading = $("#commute-heading");
  const pill = $("#commute-pill");
  const capLeft = $("#commute-cap-left");
  const bar = $("#commute-bar");
  const fill = $("#commute-cycle-fill");

  if (heading) heading.textContent = isTransport ? "TRANSPORT" : "DRIVING";
  if (pill) {
    pill.textContent = isTransport ? "NORTHUMBERLAND PARK" : commuteState.drivingLabel;
    pill.className = `period-pill ${isTransport ? "seg-lilac-text" : "seg-coral-text"}`;
  }
  if (capLeft) capLeft.className = `panel-lozenge left ${isTransport ? "seg-lilac" : "seg-coral"}`;
  if (bar) bar.className = `panel-lozenge right ${isTransport ? "seg-lilac" : "seg-coral"}`;

  if (fill) {
    fill.classList.remove("running");
    fill.style.background = isTransport ? "var(--lcars-lilac)" : "var(--lcars-coral)";
    void fill.offsetWidth;
    fill.classList.add("running");
  }

  if (animate) {
    pulseClass(pill, "lcars-ack");
    pulseClass(bar, "lcars-sweep");
    pulseClass($("#rail-trn"), "lcars-pulse");
    pulseClass(isTransport ? transportEl : drivingEl, "lcars-enter");
  }
}

function scheduleCommuteRotation() {
  if (commuteState.timer) clearInterval(commuteState.timer);
  commuteState.timer = setInterval(() => {
    if ($("#route-map-modal")) return;
    setCommuteSlide(commuteState.active === "transport" ? "driving" : "transport", true);
  }, COMMUTE_ROTATE_MS);
}

const commuteToggle = $("#commute-toggle");
if (commuteToggle) {
  const toggleSlide = () => {
    setCommuteSlide(commuteState.active === "transport" ? "driving" : "transport", true);
    scheduleCommuteRotation();
  };
  commuteToggle.addEventListener("click", toggleSlide);
  commuteToggle.addEventListener("keydown", (event) => {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      toggleSlide();
    }
  });
}

async function loadDriving() {
  const container = $("#driving-body");
  if (!container) return;
  try {
    const response = await fetch("/api/driving");
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const data = await response.json();
    commuteState.drivingLabel = data.liveTraffic ? "LIVE TRAFFIC" : "TYPICAL";
    if (commuteState.active === "driving") {
      const pill = $("#commute-pill");
      if (pill) pill.textContent = commuteState.drivingLabel;
    }
    const routes = Array.isArray(data.routes) ? data.routes : [];
    if (!routes.length) {
      container.innerHTML = '<div class="driving-empty">Driving times unavailable.</div>';
      return;
    }
    const rowsHtml = routes.map((route, idx) => {
      const delayed = Boolean(route.delayed || (Number.isFinite(route.delayMinutes) && route.delayMinutes >= 5));
      const delayBadge = delayed && Number.isFinite(route.delayMinutes)
        ? `<span class="driving-delay-badge">+${route.delayMinutes}m</span>`
        : "";
      const timeText = Number.isFinite(route.minutes) ? `${route.minutes} min` : "—";
      const subParts = [];
      if (route.routeHint) subParts.push(route.routeHint);
      if (Number.isFinite(route.distanceMiles)) subParts.push(`${route.distanceMiles} mi`);
      if (Number.isFinite(route.expectedMinutes) && delayed) subParts.push(`Normal ${route.expectedMinutes}m`);
      return `
        <button type="button" class="driving-row${delayed ? " delayed-flash" : ""}" style="--row-i:${idx}" data-route="${escapeHtml(route.id || route.name)}" data-name="${escapeHtml(route.name)}" aria-label="View route map to ${escapeHtml(route.name)}">
          <span class="driving-bar${delayed ? " delayed" : ""}" aria-hidden="true"></span>
          <div class="driving-info">
            <span class="driving-dest">${escapeHtml(route.name)}</span>
            <small class="driving-meta">${escapeHtml(subParts.join(" · "))}</small>
          </div>
          <div class="driving-times">
            ${delayBadge}
            <span class="driving-duration${delayed ? " delayed" : ""}">${escapeHtml(timeText)}</span>
          </div>
        </button>
      `;
    }).join("");
    const footNote = data.liveTraffic
      ? `<div class="driving-legend"><span><span class="legend-dot" style="background:var(--lcars-gold)"></span>Normal</span><span><span class="legend-dot" style="background:#ff3b3b"></span>+5m Delay</span><span style="margin-left:auto;color:var(--lcars-sky)">Tap for map</span></div>`
      : `<div class="driving-legend"><span><span class="legend-dot" style="background:var(--lcars-gold)"></span>Baseline · Tap route for map</span></div>`;
    container.innerHTML = `<div class="driving-list">${rowsHtml}</div>${footNote}`;
    if (commuteState.active === "driving") {
      pulseClass($("#commute-pill"), "lcars-ack");
      pulseClass($("#commute-bar"), "lcars-sweep");
      pulseClass(container, "lcars-enter");
    }
    container.querySelectorAll(".driving-row").forEach((btn) => {
      btn.addEventListener("click", () => openDrivingMap(btn.dataset.route, btn.dataset.name));
    });
  } catch {
    container.innerHTML = '<div class="driving-empty">Driving times temporarily unavailable.</div>';
  }
}

const HOME_CONTROL_SCRIPTS = [
  { id: "script.extension_evening", label: "EXTENSION", accent: "var(--lcars-amber)" },
  { id: "script.living_room_calm", label: "LIVING ROOM", accent: "var(--lcars-lilac)" },
  { id: "script.cabinets_dim", label: "KITCHEN", accent: "var(--lcars-sky)" },
];

const EXTRA_HOME_ROOM_IDS = new Set(["office", "study"]);

const homeControlsState = {
  rooms: [],
  boilerHeating: false,
  activeScenes: new Set(),
  showExtraRooms: false,
  initialized: false,
  draggingRoom: null,
  lastCommitAt: 0,
};

const HC_TEMP_MIN = 12;
const HC_TEMP_MAX = 28;

function tempToPercent(temp) {
  if (!Number.isFinite(temp)) return 0;
  return Math.max(0, Math.min(100, ((temp - HC_TEMP_MIN) / (HC_TEMP_MAX - HC_TEMP_MIN)) * 100));
}

function renderHomeControls(animate = false) {
  const container = $("#home-controls-body");
  if (!container) return;
  const heading = $("#home-controls-heading");
  if (heading) {
    heading.classList.remove("is-boiler-heating");
  }
  const pill = $("#home-controls-pill");
  if (pill) {
    pill.classList.toggle("is-boiler-active", Boolean(homeControlsState.boilerHeating));
    pill.classList.toggle("is-expanded", Boolean(homeControlsState.showExtraRooms));
    pill.setAttribute("role", "button");
    pill.setAttribute("tabindex", "0");
    pill.setAttribute("aria-pressed", String(Boolean(homeControlsState.showExtraRooms)));
    pill.title = "Tap to show/hide Office & Study";
    if (!pill.dataset.bound) {
      pill.dataset.bound = "1";
      const toggleExtra = () => {
        homeControlsState.showExtraRooms = !homeControlsState.showExtraRooms;
        pulseClass(pill, "lcars-ack");
        renderHomeControls(false);
      };
      pill.addEventListener("click", toggleExtra);
      pill.addEventListener("keydown", (event) => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          toggleExtra();
        }
      });
    }
  }
  const visibleRooms = homeControlsState.showExtraRooms
    ? homeControlsState.rooms
    : homeControlsState.rooms.filter((r) => !EXTRA_HOME_ROOM_IDS.has(r.id));
  const roomsHtml = visibleRooms.map((room, idx) => {
    const curTxt = Number.isFinite(room.currentTemp) ? `${room.currentTemp.toFixed(1)}°` : "—";
    const targetVal = Number.isFinite(room.targetTemp)
      ? Math.max(HC_TEMP_MIN, Math.min(HC_TEMP_MAX, room.targetTemp))
      : 18;
    const targetTxt = Number.isFinite(room.targetTemp) ? `${room.targetTemp.toFixed(1)}°` : "—";
    const fillPct = tempToPercent(targetVal);
    const curPct = tempToPercent(room.currentTemp);
    const showCurPip = Number.isFinite(room.currentTemp);
    return `
      <div class="hc-room${room.heating ? " is-heating" : ""}" style="--hc-i:${idx}" data-room="${escapeHtml(room.id)}">
        <div class="hc-room-head">
          <span class="hc-room-name">${escapeHtml(room.label)}</span>
          <small class="hc-room-cur">${escapeHtml(curTxt)}</small>
        </div>
        <div class="hc-slider-wrap" data-room="${escapeHtml(room.id)}" role="slider" tabindex="0" aria-label="${escapeHtml(room.label)} target temperature" aria-valuemin="${HC_TEMP_MIN}" aria-valuemax="${HC_TEMP_MAX}" aria-valuenow="${targetVal}">
          <div class="hc-slider-track" aria-hidden="true">
            <div class="hc-slider-bg"></div>
            <div class="hc-slider-fill" style="height:${fillPct}%"></div>
            ${showCurPip ? `<span class="hc-slider-cur-pip" style="bottom:${curPct}%"></span>` : ""}
            <span class="hc-slider-thumb" style="bottom:clamp(13px, ${fillPct}%, calc(100% - 13px))">${escapeHtml(targetTxt)}</span>
          </div>
        </div>
      </div>
    `;
  }).join("");

  const scenesHtml = HOME_CONTROL_SCRIPTS.map((s) => {
    const isActive = homeControlsState.activeScenes.has(s.id);
    return `
      <button type="button" class="hc-scene-btn${isActive ? " is-active" : ""}" style="--scene-accent:${s.accent}" data-script="${escapeHtml(s.id)}" aria-pressed="${isActive}">
        ${escapeHtml(s.label)}
      </button>
    `;
  }).join("");

  const hasExtra = homeControlsState.showExtraRooms && visibleRooms.length > 3;
  container.innerHTML = `
    <div class="hc-rooms${hasExtra ? " has-extra" : ""}">${roomsHtml}</div>
    <div class="hc-lcars-divider" aria-hidden="true">
      <span class="hc-div-cap seg-amber"></span>
      <span class="hc-div-seg seg-peach"></span>
      <span class="hc-div-label">LIGHTING</span>
      <span class="hc-div-bar seg-lilac"></span>
      <span class="hc-div-cap end seg-sky"></span>
    </div>
    <div class="hc-scenes">${scenesHtml}</div>
  `;

  if (animate) {
    pulseClass($("#home-controls-pill"), "lcars-ack");
    pulseClass($("#home-controls-bar"), "lcars-sweep");
    pulseClass($("#rail-sys"), "lcars-pulse");
    pulseClass(container, "lcars-enter");
  }

  container.querySelectorAll(".hc-slider-wrap").forEach((slider) => {
    const roomId = slider.dataset.room;

    const updateVisuals = (val) => {
      const room = homeControlsState.rooms.find((r) => r.id === roomId);
      if (!room) return;
      room.targetTemp = val;
      room.heating = Number.isFinite(room.currentTemp) ? val > room.currentTemp : room.heating;
      slider.setAttribute("aria-valuenow", String(val));
      const row = slider.closest(".hc-room");
      if (row) {
        row.classList.toggle("is-heating", Boolean(room.heating));
        const pct = tempToPercent(val);
        const fill = row.querySelector(".hc-slider-fill");
        const thumb = row.querySelector(".hc-slider-thumb");
        if (fill) fill.style.height = `${pct}%`;
        if (thumb) {
          thumb.style.bottom = `clamp(13px, ${pct}%, calc(100% - 13px))`;
          thumb.textContent = `${val.toFixed(1)}°`;
        }
      }
    };

    const tempFromClientY = (clientY) => {
      const track = slider.querySelector(".hc-slider-track") || slider;
      const rect = track.getBoundingClientRect();
      if (!rect.height) return 18;
      const ratio = Math.max(0, Math.min(1, (rect.bottom - clientY) / rect.height));
      const raw = HC_TEMP_MIN + ratio * (HC_TEMP_MAX - HC_TEMP_MIN);
      return Math.round(raw * 2) / 2;
    };

    const commitTemp = async (next) => {
      homeControlsState.lastCommitAt = Date.now();
      pulseClass($("#home-controls-pill"), "lcars-ack");
      try {
        const res = await fetch("/api/home-controls/temperature", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ room: roomId, temperature: next }),
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        setTimeout(() => loadHomeControls(false), 1800);
      } catch {
        loadHomeControls(false);
      }
    };

    let activePointerId = null;

    slider.addEventListener("pointerdown", (event) => {
      activePointerId = event.pointerId;
      homeControlsState.draggingRoom = roomId;
      slider.setPointerCapture(event.pointerId);
      const next = tempFromClientY(event.clientY);
      updateVisuals(next);
    });

    slider.addEventListener("pointermove", (event) => {
      if (activePointerId !== event.pointerId) return;
      const next = tempFromClientY(event.clientY);
      updateVisuals(next);
    });

    const finishDrag = (event) => {
      if (activePointerId !== event.pointerId) return;
      const next = tempFromClientY(event.clientY);
      updateVisuals(next);
      activePointerId = null;
      homeControlsState.draggingRoom = null;
      commitTemp(next);
    };

    slider.addEventListener("pointerup", finishDrag);
    slider.addEventListener("pointercancel", () => {
      activePointerId = null;
      homeControlsState.draggingRoom = null;
    });

    slider.addEventListener("keydown", (event) => {
      if (!["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(event.key)) return;
      event.preventDefault();
      event.stopPropagation();
      const room = homeControlsState.rooms.find((r) => r.id === roomId);
      const cur = Number.isFinite(room?.targetTemp) ? room.targetTemp : 18;
      const delta = event.key === "ArrowUp" || event.key === "ArrowRight" ? 0.5 : -0.5;
      const next = Math.max(HC_TEMP_MIN, Math.min(HC_TEMP_MAX, cur + delta));
      updateVisuals(next);
      commitTemp(next);
    });
  });

  container.querySelectorAll(".hc-scene-btn").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const scriptId = btn.dataset.script;
      const wasActive = homeControlsState.activeScenes.has(scriptId);
      const action = wasActive ? "off" : "on";
      if (wasActive) {
        homeControlsState.activeScenes.delete(scriptId);
        btn.classList.remove("is-active");
        btn.setAttribute("aria-pressed", "false");
      } else {
        homeControlsState.activeScenes.add(scriptId);
        btn.classList.add("is-active");
        btn.setAttribute("aria-pressed", "true");
      }
      btn.classList.add("is-firing");
      pulseClass($("#home-controls-pill"), "lcars-ack");
      pulseClass($("#home-controls-bar"), "lcars-sweep");
      try {
        const res = await fetch("/api/home-controls/script", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ script: scriptId, action }),
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        setTimeout(() => loadHomeControls(false), 2500);
      } catch {
        if (wasActive) {
          homeControlsState.activeScenes.add(scriptId);
          btn.classList.add("is-active");
          btn.setAttribute("aria-pressed", "true");
        } else {
          homeControlsState.activeScenes.delete(scriptId);
          btn.classList.remove("is-active");
          btn.setAttribute("aria-pressed", "false");
        }
      } finally {
        setTimeout(() => btn.classList.remove("is-firing"), 650);
      }
    });
  });
}

async function loadHomeControls(animateOnFirst = true) {
  const container = $("#home-controls-body");
  if (!container) return;
  if (homeControlsState.draggingRoom || Date.now() - homeControlsState.lastCommitAt < 3000) return;
  try {
    const response = await fetch("/api/home-controls");
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const data = await response.json();
    if (!data.configured || !Array.isArray(data.rooms) || !data.rooms.length) {
      container.innerHTML = `<div class="ev-empty">${escapeHtml(data.error || "Home controls unavailable.")}</div>`;
      return;
    }
    homeControlsState.rooms = data.rooms;
    homeControlsState.boilerHeating = Boolean(data.boilerHeating);
    homeControlsState.activeScenes = new Set(Array.isArray(data.activeScenes) ? data.activeScenes : []);
    const shouldAnimate = !homeControlsState.initialized && animateOnFirst;
    homeControlsState.initialized = true;
    renderHomeControls(shouldAnimate);
  } catch {
    if (!homeControlsState.initialized) {
      container.innerHTML = '<div class="ev-empty">Home controls unavailable.</div>';
    }
  }
}

let latestVehicles = [];

function formatShuttleSync(iso) {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleString("en-GB", {
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  }).toUpperCase();
}

function buildTngShuttleSvg(ev) {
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
  const warpGlow = ev.charging ? "#66d9ff" : ev.plugged ? "#99ccff" : "#3b82b8";
  const bussardGlow = ev.charging ? "#ff6b35" : "#d94e28";
  return `
    <svg class="shuttle-svg${ev.charging ? " is-charging" : ""}" viewBox="0 0 820 290" role="img" aria-label="Starfleet Type-6 Shuttlecraft ${nameUpper}">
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

      <!-- TNG NCC-1701-D Main Shuttlebay Interior (Warm Tan/Beige Bulkheads & Charcoal Deck) -->
      <rect width="820" height="214" rx="10" fill="url(#bayWallGrad)" />
      <!-- Ribbed Bulkhead Structural Pillars (Charcoal Framing) -->
      <path d="M 0 0 L 820 0 L 820 214 L 0 214 Z" fill="none" stroke="#2c2b2e" stroke-width="2" />
      <path d="M 38 0 L 66 214 M 112 0 L 130 214 M 708 0 L 690 214 M 782 0 L 754 214" stroke="#2c2a29" stroke-width="7" />
      <!-- Aft Shuttlebay Forcefield Door -->
      <path d="M 185 30 L 635 30 L 668 214 L 152 214 Z" fill="#121317" stroke="#2d2d32" stroke-width="3.5" />
      <path d="M 192 36 L 628 36 L 658 214 L 162 214 Z" fill="url(#bayDoorGlow)" />
      <!-- Bay Door Horizontal Forcefield Ribs -->
      <line x1="186" y1="72" x2="634" y2="72" stroke="rgba(153,204,255,0.14)" stroke-width="1.5" />
      <line x1="178" y1="118" x2="642" y2="118" stroke="rgba(153,204,255,0.12)" stroke-width="1.5" />
      <line x1="170" y1="166" x2="650" y2="166" stroke="rgba(153,204,255,0.1)" stroke-width="1.5" />
      <!-- Overhead Bay Ceiling Light Strips & Cones -->
      <polygon points="220,16 320,16 355,214 185,214" fill="url(#bayLightCone)" />
      <polygon points="500,16 600,16 635,214 465,214" fill="url(#bayLightCone)" />
      <rect x="216" y="10" width="108" height="6" rx="3" fill="#fff0d1" opacity="0.92" />
      <rect x="496" y="10" width="108" height="6" rx="3" fill="#fff0d1" opacity="0.92" />
      <!-- Bay Wall LCARS Status Panels -->
      <rect x="16" y="72" width="14" height="58" rx="4" fill="#e6a832" opacity="0.82" />
      <rect x="16" y="138" width="14" height="28" rx="4" fill="#6b9ac4" opacity="0.78" />
      <rect x="790" y="72" width="14" height="58" rx="4" fill="#c97b63" opacity="0.82" />
      <rect x="790" y="138" width="14" height="28" rx="4" fill="#e6a832" opacity="0.78" />

      <!-- Shuttlebay Deck Floor (Dark Charcoal & Mustard-Yellow Markings) -->
      <rect x="0" y="214" width="820" height="76" rx="6" fill="url(#bayDeckGrad)" />
      <line x1="0" y1="214" x2="820" y2="214" stroke="#4a4640" stroke-width="2" />
      <!-- Deck Perspective Plating & Mustard-Yellow Landing Pad Lines -->
      <line x1="152" y1="214" x2="54" y2="290" stroke="rgba(255,255,255,0.08)" stroke-width="1.5" />
      <line x1="668" y1="214" x2="766" y2="290" stroke="rgba(255,255,255,0.08)" stroke-width="1.5" />
      <path d="M 150 250 L 670 250" stroke="#e6b830" stroke-width="3" stroke-dasharray="28 12" opacity="0.85" />
      <path d="M 110 274 L 710 274" stroke="rgba(230,184,48,0.45)" stroke-width="2" />
      <text x="64" y="268" fill="#e6b830" font-family="Antonio, 'DIN Condensed', sans-serif" font-size="14" font-weight="800" letter-spacing="2" opacity="0.92">BAY 02</text>

      <!-- Shuttle Deck Shadow -->
      <ellipse cx="400" cy="244" rx="225" ry="12" fill="rgba(0,0,0,0.68)" />

      <!-- Landing Skids -->
      <path d="M 225 224 L 245 242 L 320 242 L 330 226" fill="none" stroke="#6c778c" stroke-width="4.5" stroke-linejoin="round" />
      <path d="M 480 224 L 492 242 L 568 242 L 580 226" fill="none" stroke="#6c778c" stroke-width="4.5" stroke-linejoin="round" />

      <!-- Aft Impulse Vent & Rear Cowling -->
      <path d="M 556 122 L 626 132 L 634 196 L 560 218 Z" fill="${livery.belly0}" stroke="${livery.stroke}" stroke-width="1.8" />
      <rect x="614" y="144" width="14" height="38" rx="3" fill="#ff7b3b" opacity="0.88" />

      <!-- Lower Hull Belly -->
      <path d="M 106 176 L 154 218 L 574 224 L 610 198 L 570 174 Z" fill="url(#hullBellyGrad)" stroke="${livery.stroke}" stroke-width="1.8" />

      <!-- Main Type-6 Fuselage -->
      <path d="M 96 154 L 166 94 L 268 78 L 538 78 L 586 112 L 598 176 L 562 204 L 146 200 L 96 172 Z" fill="url(#hullTopGrad)" stroke="${livery.stroke}" stroke-width="2" stroke-linejoin="round" />

      <!-- Forward Angled Cockpit Viewport -->
      <path d="M 122 146 L 176 102 L 254 92 L 244 146 Z" fill="url(#cockpitGrad)" stroke="${livery.stroke}" stroke-width="1.8" />
      <path d="M 136 140 L 180 107 L 204 103 L 164 140 Z" fill="rgba(153,204,255,0.32)" />
      <line x1="186" y1="99" x2="178" y2="146" stroke="#3c4b62" stroke-width="2" />

      <!-- Dorsal Ridge & Sensor Strip -->
      <path d="M 278 78 L 294 67 L 482 67 L 500 78 Z" fill="${livery.dorsal}" stroke="${livery.stroke}" stroke-width="1.6" />
      <rect x="330" y="69" width="76" height="5" rx="2" fill="#d9623b" opacity="0.9" />

      <!-- Starfleet Hull Pennant Stripe -->
      <path d="M 244 148 L 572 148 L 568 156 L 238 156 Z" fill="${livery.stripe1}" />
      <path d="M 240 158 L 566 158 L 564 162 L 236 162 Z" fill="${livery.stripe2}" />

      <!-- Hull Panel Lines -->
      <line x1="268" y1="78" x2="254" y2="198" stroke="${livery.panel}" stroke-width="1.5" />
      <line x1="484" y1="78" x2="484" y2="202" stroke="${livery.panel}" stroke-width="1.5" />
      <rect x="284" y="166" width="52" height="24" rx="4" fill="rgba(0,0,0,0.22)" stroke="${livery.panel}" stroke-width="1.2" />

      <!-- Shuttle Name & Starfleet Registry on Hull Side -->
      <text x="368" y="101" text-anchor="middle" fill="${livery.textReg}" font-family="Antonio, 'DIN Condensed', sans-serif" font-size="11.5" font-weight="700" letter-spacing="2.8">USS ENTERPRISE · ${regUpper}</text>
      <text x="368" y="138" text-anchor="middle" fill="${livery.textMain}" font-family="Antonio, 'DIN Condensed', sans-serif" font-size="38" font-weight="800" letter-spacing="6">${nameUpper}</text>

      <!-- Nacelle Support Pylon -->
      <path d="M 468 176 L 520 176 L 548 214 L 492 214 Z" fill="${livery.pylon}" stroke="${livery.stroke}" stroke-width="1.8" />

      <!-- Port Warp Nacelle -->
      <path d="M 322 192 L 664 192 Q 692 192 702 210 Q 692 228 664 228 L 322 228 Z" fill="url(#nacelleBodyGrad)" stroke="${livery.stroke}" stroke-width="2" />
      <!-- Bussard Collector -->
      <path d="M 322 192 Q 290 192 284 210 Q 290 228 322 228 Z" fill="url(#bussardGrad)" stroke="${livery.stroke}" stroke-width="1.8" />
      <ellipse cx="304" cy="206" rx="9" ry="4" fill="rgba(255,230,190,0.45)" />
      <!-- Glowing Warp Plasma Grille -->
      <rect x="358" y="201" width="290" height="11" rx="5.5" fill="url(#warpGlowGrad)" stroke="#141c29" stroke-width="1.5" class="shuttle-warp-grille" />
      <line x1="420" y1="201" x2="420" y2="212" stroke="rgba(10,16,28,0.5)" stroke-width="2" />
      <line x1="485" y1="201" x2="485" y2="212" stroke="rgba(10,16,28,0.5)" stroke-width="2" />
      <line x1="550" y1="201" x2="550" y2="212" stroke="rgba(10,16,28,0.5)" stroke-width="2" />
    </svg>
  `;
}


let weatherModalKeyHandler = null;
let weatherRadarMap = null;
let weatherRadarLayer = null;
let weatherRadarTimer = null;

function stopWeatherRadarLoop() {
  if (weatherRadarTimer) {
    clearInterval(weatherRadarTimer);
    weatherRadarTimer = null;
  }
}

function destroyWeatherRadarMap() {
  stopWeatherRadarLoop();
  if (weatherRadarMap) {
    weatherRadarMap.remove();
    weatherRadarMap = null;
  }
  weatherRadarLayer = null;
}

function closeWeatherModal(immediate = false) {
  const modal = $("#weather-modal");
  if (weatherModalKeyHandler) {
    document.removeEventListener("keydown", weatherModalKeyHandler);
    weatherModalKeyHandler = null;
  }
  if (!modal) {
    destroyWeatherRadarMap();
    return;
  }
  if (immediate) {
    destroyWeatherRadarMap();
    modal.remove();
    return;
  }
  if (modal.classList.contains("lcars-modal-closing")) return;
  stopWeatherRadarLoop();
  modal.classList.add("lcars-modal-closing");
  setTimeout(() => {
    destroyWeatherRadarMap();
    modal.remove();
  }, 155);
}

function uvBandLabel(uv) {
  const val = Number(uv);
  if (!Number.isFinite(val)) return "NOMINAL";
  if (val < 3) return "LOW";
  if (val < 6) return "MODERATE";
  if (val < 8) return "HIGH";
  if (val < 11) return "VERY HIGH";
  return "EXTREME";
}

function formatDaylight(sunriseIso, sunsetIso) {
  const ms = Date.parse(sunsetIso) - Date.parse(sunriseIso);
  if (!Number.isFinite(ms) || ms <= 0) return "—";
  const totalMin = Math.round(ms / 60000);
  const h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  return `${h}H ${String(m).padStart(2, "0")}M`;
}

function isNightHour(isoTime, sunriseIso, sunsetIso) {
  const hourNum = Number(String(isoTime || "").slice(11, 13));
  const riseHour = sunriseIso ? Number(String(sunriseIso).slice(11, 13)) + Number(String(sunriseIso).slice(14, 16)) / 60 : 7.5;
  const setHour = sunsetIso ? Number(String(sunsetIso).slice(11, 13)) + Number(String(sunsetIso).slice(14, 16)) / 60 : 16.5;
  if (!Number.isFinite(hourNum)) return false;
  return hourNum < riseHour || hourNum >= setHour;
}

function weatherIconHref(condition, isNight = false) {
  const name = String(condition || "").toLowerCase();
  const slug = name.includes("partly") ? (isNight ? "partly-cloudy-night" : "partly-cloudy-day")
    : name.includes("thunder") ? "thunderstorms"
    : name.includes("snow") ? "snow"
    : name.includes("drizzle") ? "drizzle"
    : name.includes("rain") || name.includes("showers") ? "rain"
    : name.includes("fog") ? "fog"
    : name.includes("cloud") ? "cloudy"
    : isNight ? "clear-night" : "clear-day";
  return `/weather-icons/${slug}.svg`;
}

function smoothSvgPath(points) {
  if (points.length < 2) return "";
  let d = `M ${points[0][0].toFixed(1)},${points[0][1].toFixed(1)}`;
  for (let i = 0; i < points.length - 1; i++) {
    const p0 = points[Math.max(0, i - 1)];
    const p1 = points[i];
    const p2 = points[i + 1];
    const p3 = points[Math.min(points.length - 1, i + 2)];
    const cp1x = p1[0] + (p2[0] - p0[0]) / 6;
    const cp1y = p1[1] + (p2[1] - p0[1]) / 6;
    const cp2x = p2[0] - (p3[0] - p1[0]) / 6;
    const cp2y = p2[1] - (p3[1] - p1[1]) / 6;
    d += ` C ${cp1x.toFixed(1)},${cp1y.toFixed(1)} ${cp2x.toFixed(1)},${cp2y.toFixed(1)} ${p2[0].toFixed(1)},${p2[1].toFixed(1)}`;
  }
  return d;
}

function build24HourSvgGraph(hoursFull, customW = 0, customH = 0, meta = {}) {
  if (!Array.isArray(hoursFull) || hoursFull.length < 2) {
    return '<div class="shuttle-scan-empty">INSUFFICIENT FORECAST DATA</div>';
  }
  const W = customW >= 260 ? Math.round(customW) : 760;
  const H = customH >= 150 ? Math.round(customH) : 280;
  const padL = 68;
  const padR = 22;
  const padTop = 38;
  const barsStripH = 26;
  const bandGap = 10;
  const padBot = 24;
  const tempH = Math.max(74, H - padTop - barsStripH - bandGap - padBot);
  const tempBottomY = padTop + tempH;
  const rainRowY = tempBottomY + bandGap;
  const windRowY = rainRowY + 13;
  const rainBottomY = windRowY + 9;
  const plotW = W - padL - padR;

  const temps = hoursFull.map((h) => Number(h.temperature) || 0);
  const feels = hoursFull.map((h, i) => (Number.isFinite(Number(h.feelsLike)) ? Number(h.feelsLike) : temps[i]));
  const allVals = [...temps, ...feels];
  const rawMin = Math.min(...allVals);
  const rawMax = Math.max(...allVals);
  const yMin = Math.floor(rawMin - 1.5);
  const yMax = Math.ceil(rawMax + 1.5);
  const ySpan = Math.max(4, yMax - yMin);

  const n = hoursFull.length;
  const xAt = (i) => padL + (i / (n - 1)) * plotW;
  const yAt = (v) => padTop + (1 - (v - yMin) / ySpan) * tempH;

  let maxIdx = 0;
  let minIdx = 0;
  for (let i = 1; i < n; i++) {
    if (temps[i] > temps[maxIdx]) maxIdx = i;
    if (temps[i] < temps[minIdx]) minIdx = i;
  }

  // Intuitive Day vs Night background:
  // Night hours = darkened deep space; Daylight hours (sunrise..sunset) = warm sunlit glow + sunrise/sunset markers!
  let dayNightBands = "";
  let prevNight = null;
  for (let i = 0; i < n - 1; i++) {
    const night = isNightHour(hoursFull[i].time, meta.sunrise, meta.sunset);
    const x1 = xAt(i);
    const x2 = xAt(i + 1);
    const fill = night ? "rgba(0,0,0,0.38)" : "url(#wxDaylightGlow)";
    dayNightBands += `<rect x="${x1.toFixed(1)}" y="${padTop}" width="${(x2 - x1 + 0.6).toFixed(1)}" height="${tempH}" fill="${fill}" />`;
    if (prevNight !== null && prevNight !== night) {
      const symbol = night ? "☾" : "☀";
      const col = night ? "rgba(153,204,255,0.42)" : "rgba(255,185,80,0.5)";
      dayNightBands += `
        <line x1="${x1.toFixed(1)}" y1="${padTop}" x2="${x1.toFixed(1)}" y2="${tempBottomY}" stroke="${col}" stroke-dasharray="2 3" stroke-width="1" />
        <text x="${(x1 + 5).toFixed(1)}" y="${padTop + 12}" class="wx-svg-solar" fill="${col}">${symbol}</text>`;
    }
    prevNight = night;
  }

  // Ice / Frost Risk Zone (<= 2°C frost, <= 0°C freeze) with clean Y-axis labels
  let iceOverlay = "";
  const reservedAxisYs = [];
  if (yMin < 2.2) {
    const frostTopVal = Math.min(yMax, 2);
    const frostY = Math.max(padTop, yAt(frostTopVal));
    const frostH = Math.max(0, tempBottomY - frostY);
    if (frostH > 2) {
      iceOverlay += `<rect x="${padL}" y="${frostY.toFixed(1)}" width="${plotW}" height="${frostH.toFixed(1)}" fill="url(#wxIcePattern)" />`;
      if (yMax >= 2) {
        reservedAxisYs.push(frostY);
        iceOverlay += `
          <line x1="${padL}" y1="${frostY.toFixed(1)}" x2="${W - padR}" y2="${frostY.toFixed(1)}" stroke="rgba(102,224,255,0.42)" stroke-dasharray="6 4" stroke-width="1" />
          <text x="${padL - 8}" y="${(frostY + 4).toFixed(1)}" text-anchor="end" class="wx-svg-ice-lbl">2° FROST</text>`;
      }
    }
    if (yMin <= 0 && yMax >= 0) {
      const zeroY = yAt(0);
      reservedAxisYs.push(zeroY);
      iceOverlay += `
        <line x1="${padL}" y1="${zeroY.toFixed(1)}" x2="${W - padR}" y2="${zeroY.toFixed(1)}" stroke="#66e0ff" stroke-dasharray="3 3" stroke-width="1.3" />
        <text x="${padL - 8}" y="${(zeroY + 4).toFixed(1)}" text-anchor="end" class="wx-svg-ice-lbl">0° FREEZE</text>`;
    }
  }

  // Per-hour ice risk markers where air temp <= 2°C (or feels <= 0°C with moisture)
  const iceMarkers = hoursFull.map((h, i) => {
    const t = Number(h.temperature);
    const hum = Number(h.humidity ?? 80);
    const pop = Number(h.precipitationProbability || 0);
    const icy = t <= 0.5 || (t <= 2.0 && (hum >= 75 || pop >= 15));
    if (!icy) return "";
    const cx = xAt(i).toFixed(1);
    return `<text x="${cx}" y="${(tempBottomY - 4).toFixed(1)}" text-anchor="middle" class="wx-svg-flake">❄</text>`;
  }).join("");

  // Midnight day-change vertical marker
  let midnightMarker = "";
  for (let i = 1; i < n - 1; i++) {
    if (String(hoursFull[i].time).slice(11, 16) === "00:00") {
      const mx = xAt(i).toFixed(1);
      const nextDayLabel = formatDate(new Date(hoursFull[i].time), { weekday: "short" }).toUpperCase();
      midnightMarker = `
        <line x1="${mx}" y1="${padTop - 4}" x2="${mx}" y2="${rainBottomY}" stroke="rgba(204,153,204,0.45)" stroke-dasharray="4 3" stroke-width="1.2" />
        <rect x="${(Number(mx) - 24).toFixed(1)}" y="${padTop + 3}" width="48" height="15" rx="7" fill="#1b1626" stroke="rgba(204,153,204,0.55)" stroke-width="0.9" />
        <text x="${mx}" y="${padTop + 14}" text-anchor="middle" class="wx-svg-mid">${escapeHtml(nextDayLabel)} 00:00</text>`;
      break;
    }
  }

  // Temperature horizontal grid lines (min, mid, max), skipping any tick that collides with 0° FREEZE or 2° FROST
  const midVal = Math.round((yMin + yMax) / 2);
  const gridTicks = [yMin, midVal, yMax];
  const gridLines = gridTicks.map((val) => {
    const yNum = yAt(val);
    if (reservedAxisYs.some((ry) => Math.abs(ry - yNum) < 16)) return "";
    const y = yNum.toFixed(1);
    return `
      <line x1="${padL}" y1="${y}" x2="${W - padR}" y2="${y}" stroke="rgba(153,204,255,0.12)" stroke-dasharray="3 4" stroke-width="1" />
      <text x="${padL - 8}" y="${(yNum + 4).toFixed(1)}" text-anchor="end" class="wx-svg-axis">${val}°C</text>`;
  }).join("");

  // Smooth curves for Temperature (solid amber) & Feels-Like (dashed lilac-peach)
  const tempPts = temps.map((v, i) => [xAt(i), yAt(v)]);
  const feelsPts = feels.map((v, i) => [xAt(i), yAt(v)]);
  const tempLine = smoothSvgPath(tempPts);
  const feelsLine = smoothSvgPath(feelsPts);
  const areaPath = `${tempLine} L ${xAt(n - 1).toFixed(1)},${tempBottomY.toFixed(1)} L ${xAt(0).toFixed(1)},${tempBottomY.toFixed(1)} Z`;

  // Exact 5-step Rain & Wind colour band bars matching the main Weather Card
  const RAIN_COLOURS = ["#1c2233", "#264d73", "#3779bd", "#59aaf2", "#99ddff"];
  const WIND_COLOURS = ["#26201c", "#663d14", "#b36319", "#ff9933", "#ffcc66"];
  const slotStep = plotW / (n - 1);
  const segW = Math.max(8, Math.floor(slotStep * 0.78));
  const rainWindBars = hoursFull.map((h, i) => {
    const rainIdx = rainBand(Math.round(h.precipitationProbability || 0));
    const windIdx = windBand(Math.round(h.windSpeed || 0));
    const bx = (xAt(i) - segW / 2).toFixed(1);
    const rCol = RAIN_COLOURS[rainIdx];
    const wCol = WIND_COLOURS[windIdx];
    return `
      <rect x="${bx}" y="${rainRowY.toFixed(1)}" width="${segW}" height="8" rx="4" fill="${rCol}" />
      <rect x="${bx}" y="${windRowY.toFixed(1)}" width="${segW}" height="8" rx="4" fill="${wCol}" />`;
  }).join("");

  const step = 3;
  const markers = hoursFull.map((h, i) => {
    const cx = xAt(i);
    const cy = yAt(temps[i]);
    const isTick = i % step === 0;
    const isHigh = i === maxIdx;
    const isLow = i === minIdx && minIdx !== maxIdx;
    const night = isNightHour(h.time, meta.sunrise, meta.sunset);
    const tLabel = i === 0 && meta.isToday
      ? "NOW"
      : formatDate(new Date(h.time), { hour: "2-digit", minute: "2-digit", hour12: false });

    const iconSvg = isTick
      ? `<image href="${weatherIconHref(h.condition, night)}" x="${(cx - 11).toFixed(1)}" y="6" width="22" height="22" />`
      : "";
    const timeSvg = isTick
      ? `<line x1="${cx.toFixed(1)}" y1="${padTop}" x2="${cx.toFixed(1)}" y2="${tempBottomY}" stroke="rgba(255,153,51,0.06)" stroke-width="1" />
         <text x="${cx.toFixed(1)}" y="${H - 7}" text-anchor="middle" class="wx-svg-time${i === 0 && meta.isToday ? " now" : ""}">${tLabel}</text>`
      : "";

    let callout = "";
    if (isHigh) {
      const tx = Math.min(W - padR - 26, Math.max(padL + 26, cx));
      callout = `<text x="${tx.toFixed(1)}" y="${(cy - 10).toFixed(1)}" text-anchor="middle" class="wx-svg-val hi">HIGH ${Math.round(temps[i])}°</text>`;
    } else if (isLow) {
      const tx = Math.min(W - padR - 24, Math.max(padL + 24, cx));
      const lowY = cy + 17 < tempBottomY - 10 ? cy + 17 : cy - 10;
      callout = `<text x="${tx.toFixed(1)}" y="${lowY.toFixed(1)}" text-anchor="middle" class="wx-svg-val lo">LOW ${Math.round(temps[i])}°</text>`;
    } else if (isTick && Math.abs(i - maxIdx) >= 2 && Math.abs(i - minIdx) >= 2) {
      callout = `<text x="${cx.toFixed(1)}" y="${(cy - 9).toFixed(1)}" text-anchor="middle" class="wx-svg-val">${Math.round(temps[i])}°</text>`;
    }

    const dotR = isHigh || isLow ? "4.5" : isTick ? "3" : "0";
    const dotFill = temps[i] <= 2 ? "#66e0ff" : isHigh ? "#ffcc99" : "#ff9933";
    const dotSvg = dotR !== "0"
      ? `<circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="${dotR}" fill="${dotFill}" stroke="#000" stroke-width="1.3" />`
      : "";
    return `${iconSvg}${timeSvg}${dotSvg}${callout}`;
  }).join("");

  return `
    <svg class="wx-temp-svg" viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid meet" role="img" aria-label="24-hour temperature, feels-like, ice risk, and rain chance chart">
      <defs>
        <linearGradient id="wxTempFill" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#ff9933" stop-opacity="0.34" />
          <stop offset="85%" stop-color="#ff9933" stop-opacity="0.04" />
          <stop offset="100%" stop-color="#ff9933" stop-opacity="0.0" />
        </linearGradient>
        <linearGradient id="wxDaylightGlow" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#ffcc80" stop-opacity="0.14" />
          <stop offset="100%" stop-color="#ffcc80" stop-opacity="0.03" />
        </linearGradient>
        <linearGradient id="wxIcePattern" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#66e0ff" stop-opacity="0.07" />
          <stop offset="100%" stop-color="#66e0ff" stop-opacity="0.20" />
        </linearGradient>
      </defs>
      ${dayNightBands}
      ${iceOverlay}
      ${gridLines}
      <path d="${areaPath}" fill="url(#wxTempFill)" />
      <path d="${feelsLine}" fill="none" stroke="#e0b3ff" stroke-opacity="0.82" stroke-width="2" stroke-dasharray="6 4" stroke-linecap="round" />
      <path d="${tempLine}" fill="none" stroke="#ff9933" stroke-width="3" stroke-linecap="round" />
      ${iceMarkers}
      <text x="${padL - 12}" y="${(rainRowY + 7).toFixed(1)}" text-anchor="end" class="wx-svg-rain-axis">RAIN</text>
      <text x="${padL - 12}" y="${(windRowY + 7).toFixed(1)}" text-anchor="end" class="wx-svg-wind-axis">WIND</text>
      ${rainWindBars}
      ${midnightMarker}
      ${markers}
    </svg>`;
}

function buildHumidityGaugeSvg(humidityVal, cloudVal) {
  const hum = Math.max(0, Math.min(100, Number(humidityVal) || 0));
  const cld = Math.max(0, Math.min(100, Number(cloudVal) || 0));
  // 270-degree arc (r=19 -> circ=119.38 -> 270deg=89.5; inner r=13 -> circ=81.68 -> 270deg=61.3)
  const outerArc = 89.5;
  const innerArc = 61.3;
  const humDash = ((hum / 100) * outerArc).toFixed(1);
  const cldDash = ((cld / 100) * innerArc).toFixed(1);
  return `
    <svg class="wx-gauge-svg" viewBox="0 0 48 48" aria-hidden="true">
      <circle cx="24" cy="24" r="19" fill="none" stroke="rgba(153,204,255,0.14)" stroke-width="4.2" stroke-dasharray="${outerArc} 120" stroke-linecap="round" transform="rotate(135 24 24)" />
      <circle cx="24" cy="24" r="19" fill="none" stroke="#99ccff" stroke-width="4.2" stroke-dasharray="${humDash} 120" stroke-linecap="round" transform="rotate(135 24 24)" />
      <circle cx="24" cy="24" r="13" fill="none" stroke="rgba(204,153,204,0.14)" stroke-width="3.4" stroke-dasharray="${innerArc} 90" stroke-linecap="round" transform="rotate(135 24 24)" />
      <circle cx="24" cy="24" r="13" fill="none" stroke="#cc99cc" stroke-width="3.4" stroke-dasharray="${cldDash} 90" stroke-linecap="round" transform="rotate(135 24 24)" />
      <circle cx="24" cy="24" r="3" fill="#99ccff" />
    </svg>`;
}

function buildBarometerDialSvg(pressureVal, pTrend) {
  // Semi-circle 980..1045 hPa mapped to -90deg..+90deg
  const p = Number.isFinite(pressureVal) ? Math.max(980, Math.min(1045, pressureVal)) : 1013;
  const frac = (p - 980) / 65;
  const angleDeg = -90 + frac * 180;
  const trendCol = pTrend === "rising" ? "#99ccff" : pTrend === "falling" ? "#cc6666" : "#ffcc99";
  const trendGlyph = pTrend === "rising" ? "▲" : pTrend === "falling" ? "▼" : "▸";
  return `
    <svg class="wx-gauge-svg wx-baro-svg" viewBox="0 0 54 44" aria-hidden="true">
      <path d="M 6 36 A 21 21 0 0 1 17 17.5" fill="none" stroke="#cc6666" stroke-width="4" stroke-linecap="butt" opacity="0.75" />
      <path d="M 18.5 16.5 A 21 21 0 0 1 35.5 16.5" fill="none" stroke="#ffcc99" stroke-width="4" stroke-linecap="butt" opacity="0.75" />
      <path d="M 37 17.5 A 21 21 0 0 1 48 36" fill="none" stroke="#99ccff" stroke-width="4" stroke-linecap="butt" opacity="0.85" />
      <g transform="translate(27 36) rotate(${angleDeg.toFixed(1)})">
        <line x1="0" y1="0" x2="0" y2="-18" stroke="#ffffff" stroke-width="2.2" stroke-linecap="round" />
        <circle cx="0" cy="-18" r="2.2" fill="${trendCol}" />
      </g>
      <circle cx="27" cy="36" r="3.6" fill="${trendCol}" />
      <text x="27" y="10" text-anchor="middle" fill="${trendCol}" font-size="9" font-weight="900" font-family="var(--font-display)">${trendGlyph}</text>
    </svg>`;
}

function buildCompassRoseSvg(windBlowsToDeg) {
  const hasDir = windBlowsToDeg !== null && Number.isFinite(windBlowsToDeg);
  const rot = hasDir ? windBlowsToDeg : 0;
  return `
    <svg class="wx-gauge-svg" viewBox="0 0 50 50" aria-hidden="true">
      <circle cx="25" cy="25" r="20" fill="rgba(255,153,51,0.06)" stroke="rgba(255,153,51,0.38)" stroke-width="1.5" />
      <circle cx="25" cy="25" r="12" fill="none" stroke="rgba(255,204,153,0.16)" stroke-dasharray="2 2" stroke-width="1" />
      <text x="25" y="9" text-anchor="middle" fill="#ffcc99" font-size="7.5" font-weight="900" font-family="var(--font-display)">N</text>
      <line x1="45" y1="25" x2="41.5" y2="25" stroke="rgba(255,204,153,0.45)" stroke-width="1.3" />
      <line x1="25" y1="45" x2="25" y2="41.5" stroke="rgba(255,204,153,0.45)" stroke-width="1.3" />
      <line x1="5" y1="25" x2="8.5" y2="25" stroke="rgba(255,204,153,0.45)" stroke-width="1.3" />
      ${hasDir ? `
      <g transform="translate(25 25) rotate(${rot})">
        <line x1="0" y1="12" x2="0" y2="-11" stroke="#ff9933" stroke-width="2.4" stroke-linecap="round" />
        <polygon points="0,-16 -5,-6 0,-8.5 5,-6" fill="#ffaa44" />
        <circle cx="0" cy="12" r="2.2" fill="#ffcc99" />
      </g>` : `<circle cx="25" cy="25" r="3" fill="#ff9933" />`}
    </svg>`;
}

function buildPrecipMiniSvg(hoursFull) {
  const RAIN_COLOURS = ["#1c2233", "#264d73", "#3779bd", "#59aaf2", "#99ddff"];
  const sample = [];
  const step = Math.max(1, Math.floor((hoursFull.length || 12) / 12));
  for (let i = 0; i < hoursFull.length && sample.length < 12; i += step) {
    sample.push(hoursFull[i]);
  }
  while (sample.length < 12) sample.push({ precipitationProbability: 0 });
  const bars = sample.map((h, idx) => {
    const pop = Math.max(0, Math.min(100, Math.round(h.precipitationProbability || 0)));
    const band = rainBand(pop);
    const col = RAIN_COLOURS[band];
    const bh = Math.max(5, Math.round(5 + (pop / 100) * 17));
    const x = idx * 12 + 2;
    const y = 24 - bh;
    return `<rect x="${x}" y="${y}" width="8.5" height="${bh}" rx="2.5" fill="${col}" />`;
  }).join("");
  return `<svg class="wx-wide-gauge" viewBox="0 0 146 25" preserveAspectRatio="none" aria-hidden="true">${bars}</svg>`;
}

function buildUvSpectrumSvg(uvVal) {
  const uv = Number.isFinite(Number(uvVal)) ? Math.max(0, Math.min(11, Number(uvVal))) : 0;
  const cols = ["#3779bd", "#59aaf2", "#7fd4c2", "#ffdd66", "#ffbb44", "#ff9933", "#ff7733", "#e05555", "#cc6666", "#cc99cc"];
  const segs = cols.map((c, idx) => {
    const active = idx <= Math.floor((uv / 11) * 9.99);
    return `<rect x="${idx * 14.5 + 1}" y="9" width="12" height="8" rx="2.5" fill="${c}" opacity="${active ? "1" : "0.24"}" />`;
  }).join("");
  const ptrX = Math.max(6, Math.min(140, (uv / 11) * 140 + 4)).toFixed(1);
  return `
    <svg class="wx-wide-gauge" viewBox="0 0 146 24" preserveAspectRatio="none" aria-hidden="true">
      ${segs}
      <polygon points="${ptrX},8 ${(Number(ptrX) - 4.5).toFixed(1)},1 ${(Number(ptrX) + 4.5).toFixed(1)},1" fill="#ffffff" />
      <circle cx="${ptrX}" cy="20.5" r="2.2" fill="#ffcc99" />
    </svg>`;
}

function buildSolarArcSvg(sunriseIso, sunsetIso, isToday) {
  const riseMs = Date.parse(sunriseIso);
  const setMs = Date.parse(sunsetIso);
  const nowMs = Date.now();
  let frac = 0.5;
  let isDaylight = true;
  if (isToday && Number.isFinite(riseMs) && Number.isFinite(setMs) && setMs > riseMs) {
    if (nowMs < riseMs) {
      frac = 0;
      isDaylight = false;
    } else if (nowMs > setMs) {
      frac = 1;
      isDaylight = false;
    } else {
      frac = (nowMs - riseMs) / (setMs - riseMs);
      isDaylight = true;
    }
  }
  // Quadratic Bezier from (14, 24) via control (73, -4) to (132, 24)
  const t = Math.max(0, Math.min(1, frac));
  const sunX = (1 - t) * (1 - t) * 14 + 2 * (1 - t) * t * 73 + t * t * 132;
  const sunY = (1 - t) * (1 - t) * 24 + 2 * (1 - t) * t * -4 + t * t * 24;
  return `
    <svg class="wx-wide-gauge wx-solar-svg" viewBox="0 0 146 30" aria-hidden="true">
      <defs>
        <linearGradient id="wxSunArcGrad" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#ffaa44" stop-opacity="0.32" />
          <stop offset="100%" stop-color="#ffaa44" stop-opacity="0.0" />
        </linearGradient>
      </defs>
      <path d="M 14 24 Q 73 -4 132 24 Z" fill="url(#wxSunArcGrad)" />
      <line x1="4" y1="24" x2="142" y2="24" stroke="rgba(153,204,255,0.32)" stroke-dasharray="3 2" stroke-width="1.2" />
      <path d="M 14 24 Q 73 -4 132 24" fill="none" stroke="#ffaa44" stroke-width="2" stroke-linecap="round" />
      <circle cx="14" cy="24" r="2.2" fill="#ffcc99" />
      <circle cx="132" cy="24" r="2.2" fill="#cc99cc" />
      ${isDaylight
        ? `<circle cx="${sunX.toFixed(1)}" cy="${sunY.toFixed(1)}" r="6.5" fill="rgba(255,170,68,0.32)" />
           <circle cx="${sunX.toFixed(1)}" cy="${sunY.toFixed(1)}" r="3.8" fill="#ffcc66" stroke="#000" stroke-width="1" />`
        : `<circle cx="${sunX.toFixed(1)}" cy="24" r="3.4" fill="#99ccff" stroke="#000" stroke-width="1" />`}
    </svg>`;
}

function buildWeatherLeftHtml(data) {
  const todayStr = data.today || dateKey(new Date());
  const isToday = data.date === todayStr;
  const cur = data.current || {};
  const heroTemp = isToday && Number.isFinite(cur.temperature)
    ? `${Math.round(cur.temperature)}°`
    : `${Math.round(data.maxTemperature)}°`;
  const feelsVal = isToday && Number.isFinite(cur.feelsLike)
    ? Math.round(cur.feelsLike)
    : Number.isFinite(data.feelsLikeMax)
      ? Math.round(data.feelsLikeMax)
      : null;
  const heroCondition = isToday && cur.condition ? cur.condition : data.condition;

  const hoursFull = Array.isArray(data.hourlyFull) ? data.hourlyFull : data.hours || [];
  const avgHumidity = hoursFull.length
    ? Math.round(hoursFull.reduce((acc, h) => acc + (Number(h.humidity) || 0), 0) / hoursFull.length)
    : null;
  const humidityVal = isToday && Number.isFinite(cur.humidity) ? Math.round(cur.humidity) : avgHumidity;

  const pressVals = hoursFull.map((h) => Number(h.pressure)).filter(Number.isFinite);
  const avgPressure = pressVals.length
    ? Math.round(pressVals.reduce((a, b) => a + b, 0) / pressVals.length)
    : null;
  const cloudVals = hoursFull.map((h) => Number(h.cloudCover)).filter(Number.isFinite);
  const avgCloud = cloudVals.length
    ? Math.round(cloudVals.reduce((a, b) => a + b, 0) / cloudVals.length)
    : null;
  const pressureVal = isToday && Number.isFinite(cur.pressure) ? Math.round(cur.pressure) : avgPressure;
  const cloudVal = isToday && Number.isFinite(cur.cloudCover) ? Math.round(cur.cloudCover) : avgCloud;
  const pTrend = data.pressureTrend || "steady";
  const pTrendLabel = pTrend === "rising" ? "RISING" : pTrend === "falling" ? "FALLING" : "STEADY";
  const pZone = pressureVal === null ? "" : pressureVal >= 1023 ? " · HIGH" : pressureVal <= 1003 ? " · LOW" : " · NORM";
  const pressureText = pressureVal !== null ? `${pressureVal}` : "—";

  const windDirDeg = isToday && Number.isFinite(cur.windDirection) ? Number(cur.windDirection) : Number(data.windDirection);
  const windComp = (isToday ? cur.windCompass : data.windCompass) || "VAR";
  const windBlowsToDeg = Number.isFinite(windDirDeg) ? Math.round((windDirDeg + 180) % 360) : null;
  const windSpeedVal = isToday && Number.isFinite(cur.windSpeed) ? Math.round(cur.windSpeed) : Math.round(data.windSpeed || 0);
  const gustVal = isToday && Number.isFinite(cur.windGusts) ? cur.windGusts : data.windGustsMax;
  const windSub = Number.isFinite(gustVal) ? `GUST ${Math.round(gustVal)} MPH` : "STEADY";

  const rainProb = Math.round(data.precipitationProbabilityMax ?? 0);
  const rainSum = Number(data.precipitationSum ?? 0).toFixed(1);
  const uvMax = Number.isFinite(data.uvIndexMax) ? Number(data.uvIndexMax).toFixed(1) : "0.0";
  const sunrise = formatDate(new Date(data.sunrise), { hour: "2-digit", minute: "2-digit", hour12: false });
  const sunset = formatDate(new Date(data.sunset), { hour: "2-digit", minute: "2-digit", hour12: false });
  const daylight = formatDaylight(data.sunrise, data.sunset);

  const warning = data.warnings?.[0];
  const warningBanner = warning
    ? `<div class="wx-warning-banner"><span>ALERT</span><p>${escapeHtml(typeof warning === "string" ? warning : warning.text || "Weather warning")}</p></div>`
    : "";

  return `
    <section class="lcars-bracket bracket-sky wx-atmo-card">
      <div class="lcars-bracket-head">
        <span class="lcars-head-title">ATMOSPHERIC TELEMETRY</span>
        <div class="wx-head-actions">
          ${!isToday ? `<button type="button" class="wx-today-pill" id="wx-reset-today">RETURN TO LIVE</button>` : ""}
          <span class="lcars-head-pill seg-sky">${isToday ? "LIVE" : "FORECAST"}</span>
        </div>
      </div>
      ${warningBanner}
      <div class="wx-atmo-split">
        <div class="wx-hero-cluster">
          <div class="wx-hero-top">
            <div class="wx-hero-icon">${weatherIcon(heroCondition)}</div>
            <div class="wx-hero-temp">${heroTemp}</div>
          </div>
          <div class="wx-hero-sub">
            <strong>${escapeHtml(heroCondition.toUpperCase())}</strong>
            <span>HI ${Math.round(data.maxTemperature)}° · LO ${Math.round(data.minTemperature)}°${feelsVal !== null ? ` · FEELS ${feelsVal}°` : ""}</span>
          </div>
        </div>
        <div class="wx-sensor-grid">
          <div class="wx-sensor-cell wx-cell-dial">
            ${buildHumidityGaugeSvg(humidityVal, cloudVal)}
            <div class="wx-dial-meta">
              <span class="wx-sensor-label">HUMIDITY · SKY</span>
              <strong class="wx-sensor-val">${humidityVal !== null ? `${humidityVal}%` : "—"}</strong>
              <span class="wx-sensor-sub wx-sub-lilac">CLOUD ${cloudVal !== null ? `${cloudVal}%` : "—"}</span>
            </div>
          </div>
          <div class="wx-sensor-cell wx-cell-dial">
            ${buildBarometerDialSvg(pressureVal, pTrend)}
            <div class="wx-dial-meta">
              <span class="wx-sensor-label">BAROMETER</span>
              <strong class="wx-sensor-val">${escapeHtml(pressureText)} <small>HPA</small></strong>
              <span class="wx-sensor-sub">${escapeHtml(pTrendLabel + pZone)}</span>
            </div>
          </div>
          <div class="wx-sensor-cell wx-cell-dial">
            ${buildCompassRoseSvg(windBlowsToDeg)}
            <div class="wx-dial-meta">
              <span class="wx-sensor-label">WIND · ${escapeHtml(windComp)}</span>
              <strong class="wx-sensor-val">${windSpeedVal} <small>MPH</small></strong>
              <span class="wx-sensor-sub">${escapeHtml(windSub)}</span>
            </div>
          </div>
          <div class="wx-sensor-cell wx-cell-bar">
            <div class="wx-bar-head">
              <span class="wx-sensor-label">PRECIPITATION</span>
              <strong class="wx-bar-stat">${rainProb}% · <span>${rainSum}MM</span></strong>
            </div>
            ${buildPrecipMiniSvg(hoursFull)}
          </div>
          <div class="wx-sensor-cell wx-cell-bar">
            <div class="wx-bar-head">
              <span class="wx-sensor-label">SOLAR UV</span>
              <strong class="wx-bar-stat">UV ${uvMax} · <span>${uvBandLabel(data.uvIndexMax)}</span></strong>
            </div>
            ${buildUvSpectrumSvg(data.uvIndexMax)}
          </div>
          <div class="wx-sensor-cell wx-cell-bar">
            <div class="wx-bar-head">
              <span class="wx-sensor-label">SOLAR ARC</span>
              <strong class="wx-bar-stat">${sunrise}–${sunset} · <span>${daylight}</span></strong>
            </div>
            ${buildSolarArcSvg(data.sunrise, data.sunset, isToday)}
          </div>
        </div>
      </div>
    </section>

    <section class="lcars-bracket bracket-amber wx-chrono-card">
      <div class="lcars-bracket-head">
        <span class="lcars-head-title">${isToday ? "NEXT 24 HOURS · TEMPERATURE, RAIN & WIND" : "24-HOUR TEMPERATURE, RAIN & WIND"}</span>
        <div class="wx-chart-legend">
          ${hoursFull.some((h) => Number(h.temperature) <= 2) ? '<span class="wx-ice-badge">❄ ICE RISK</span>' : ""}
          <span class="wx-leg-item"><i class="wx-leg-swatch amber"></i>TEMP</span>
          <span class="wx-leg-item"><i class="wx-leg-dashed"></i>FEELS LIKE</span>
          <span class="wx-leg-item"><i class="wx-leg-pill rain"></i>RAIN</span>
          <span class="wx-leg-item"><i class="wx-leg-pill wind"></i>WIND</span>
        </div>
      </div>
      <div class="wx-chart-wrap">${build24HourSvgGraph(hoursFull, 0, 0, { sunrise: data.sunrise, sunset: data.sunset, isToday })}</div>
    </section>`;
}

function buildWeatherDailyRowsHtml(data) {
  const todayStr = data.today || dateKey(new Date());
  const daily = Array.isArray(data.dailyForecast) ? data.dailyForecast : [];
  const allMins = daily.map((d) => d.minTemperature).filter(Number.isFinite);
  const allMaxs = daily.map((d) => d.maxTemperature).filter(Number.isFinite);
  const globalMin = allMins.length ? Math.min(...allMins) : 0;
  const globalMax = allMaxs.length ? Math.max(...allMaxs) : 20;
  const tempSpan = Math.max(1, globalMax - globalMin);

  return daily.map((d, idx) => {
    const isRowToday = d.date === todayStr;
    const isSelected = d.date === data.date;
    const dayLabel = isRowToday
      ? "TODAY"
      : formatDate(new Date(`${d.date}T00:00:00`), { weekday: "short", day: "numeric" }).toUpperCase();
    const leftPct = Math.max(0, Math.min(100, ((d.minTemperature - globalMin) / tempSpan) * 100));
    const widthPct = Math.max(8, Math.min(100 - leftPct, ((d.maxTemperature - d.minTemperature) / tempSpan) * 100));
    const pop = Math.round(d.precipitationProbabilityMax || 0);
    return `
      <button type="button" class="wx-day-row${isSelected ? " active" : ""}" data-wx-date="${escapeHtml(d.date)}" style="--row-i:${idx}">
        <span class="wx-day-name">${escapeHtml(dayLabel)}</span>
        <span class="wx-day-cond">
          ${weatherIcon(d.condition, true)}
          <small class="wx-day-pop${pop >= 25 ? " wet" : ""}">${pop >= 10 ? `${pop}%` : ""}</small>
        </span>
        <span class="wx-day-min">${Math.round(d.minTemperature)}°</span>
        <span class="wx-temp-track" aria-hidden="true">
          <span class="wx-temp-fill" style="left:${leftPct.toFixed(1)}%;width:${widthPct.toFixed(1)}%"></span>
        </span>
        <span class="wx-day-max">${Math.round(d.maxTemperature)}°</span>
        <span class="wx-day-wind">${Math.round(d.windSpeedMax || 0)} MPH</span>
      </button>`;
  }).join("");
}

function activeDatePillText(data) {
  const todayStr = data.today || dateKey(new Date());
  return data.date === todayStr
    ? "TODAY · LIVE SENSOR FEED"
    : formatDate(new Date(`${data.date}T00:00:00`), { weekday: "long", day: "numeric", month: "short" }).toUpperCase();
}

function buildWeatherModalMarkup(data) {
  const todayStr = data.today || dateKey(new Date());
  const isToday = data.date === todayStr;
  const heroCondition = isToday && data.current?.condition ? data.current.condition : data.condition;

  return `
    <div class="shuttle-lcars-frame weather-lcars-frame">
      <div class="lcars-elbow-top wx-elbow-top" aria-hidden="true">
        <span class="rail-code">MET-06</span>
      </div>
      <header class="shuttle-lcars-header">
        <div class="route-map-header">
          <h2 class="route-map-title">LCARS METEOROLOGICAL ARRAY · WEST ALLOTMENT</h2>
          <div class="route-map-stats">
            <span class="period-pill seg-sky-text" id="wx-modal-date-pill">${escapeHtml(activeDatePillText(data))}</span>
            <span class="period-pill seg-peach-text" id="wx-modal-cond-pill">${escapeHtml(heroCondition.toUpperCase())}</span>
          </div>
          <span class="panel-lozenge right seg-sky" aria-hidden="true"></span>
          <button type="button" class="route-map-close" id="weather-modal-close">CLOSE</button>
        </div>
        <div class="lcars-sub-rule" aria-hidden="true">
          <span class="rule-seg seg-sky rule-main"></span>
          <span class="rule-seg seg-amber rule-mid"></span>
          <span class="rule-seg seg-lilac rule-side"></span>
          <span class="rule-seg seg-blue rule-cap"></span>
        </div>
      </header>

      <aside class="lcars-rail" aria-hidden="true">
        <div class="rail-block shuttle-rail-block seg-sky"><span>MET-06</span></div>
        <div class="rail-block shuttle-rail-block seg-amber"><span>ATM-01</span></div>
        <div class="rail-block shuttle-rail-block seg-peach"><span>CHR-24</span></div>
        <div class="rail-block shuttle-rail-block seg-blue"><span>RDR-09</span></div>
        <div class="rail-block shuttle-rail-block seg-lilac"><span>OUT-10</span></div>
      </aside>

      <div class="shuttle-body weather-modal-body" id="weather-modal-body">
        <div class="shuttle-left-col weather-modal-left" id="weather-modal-left">
          ${buildWeatherLeftHtml(data)}
        </div>

        <div class="shuttle-right-col weather-modal-right">
          <section class="lcars-bracket bracket-blue wx-radar-card">
            <div class="lcars-bracket-head">
              <span class="lcars-head-title">DOPPLER PRECIPITATION RADAR</span>
              <div class="wx-head-actions">
                <button type="button" class="wx-radar-play" id="wx-radar-play">▶ LOOP 2H</button>
                <span class="lcars-head-pill seg-blue" id="wx-radar-pill">LIVE</span>
              </div>
            </div>
            <div class="shuttle-scan-wrap wx-radar-wrap">
              <div id="wx-radar-map" class="shuttle-scan-map wx-radar-map"></div>
              <div class="shuttle-scan-coords" id="wx-radar-time">RADAR INITIALIZING…</div>
            </div>
          </section>

          <section class="lcars-bracket bracket-lilac wx-outlook-card">
            <div class="lcars-bracket-head">
              <span class="lcars-head-title">10-DAY PLANETARY OUTLOOK</span>
              <span class="lcars-head-pill seg-lilac">TAP DAY</span>
            </div>
            <div class="wx-daily-list" id="wx-daily-list">${buildWeatherDailyRowsHtml(data)}</div>
          </section>
        </div>
      </div>

      <div class="lcars-elbow-bottom" aria-hidden="true">
        <span class="rail-code">SOL-47</span>
      </div>
      <footer class="lcars-footer shuttle-footer" aria-hidden="true">
        <span class="foot-seg seg-blue"></span>
        <span class="foot-seg seg-sky"></span>
        <span class="foot-label">LCARS ATMOSPHERIC TELEMETRY</span>
        <span class="foot-seg seg-amber foot-mid"></span>
        <span class="foot-label foot-status">TYNESIDE DOPPLER SECTOR</span>
        <span class="foot-seg seg-amber foot-grow"></span>
        <span class="foot-cap seg-peach"></span>
      </footer>
    </div>
  `;
}

function initWeatherRadarMap(data) {
  destroyWeatherRadarMap();
  const mapEl = $("#wx-radar-map");
  if (!mapEl || !window.L) return;

  const lat = Number.isFinite(Number(data.latitude)) ? Number(data.latitude) : 55.0272;
  const lon = Number.isFinite(Number(data.longitude)) ? Number(data.longitude) : -1.5189;
  const frames = Array.isArray(data.radarFrames) ? data.radarFrames : [];

  weatherRadarMap = window.L.map(mapEl, {
    zoomControl: false,
    attributionControl: false,
  }).setView([lat, lon], 7);

  window.L.tileLayer("/api/map-tile/{z}/{x}/{y}.png", {
    maxZoom: 14,
    minZoom: 4,
  }).addTo(weatherRadarMap);

  const beaconIcon = window.L.divIcon({
    className: "shuttle-beacon-wrap",
    html: '<span class="shuttle-beacon-ring"></span><span class="shuttle-beacon-dot"></span><span class="shuttle-beacon-tag">HOME</span>',
    iconSize: [24, 24],
    iconAnchor: [12, 12],
  });
  window.L.marker([lat, lon], { icon: beaconIcon }).addTo(weatherRadarMap);

  const timeEl = $("#wx-radar-time");
  const pillEl = $("#wx-radar-pill");
  const playBtn = $("#wx-radar-play");

  let currentFrameIdx = frames.length - 1;

  const showFrame = (idx) => {
    if (!weatherRadarMap || !frames.length) {
      if (timeEl) timeEl.textContent = "RADAR STANDBY";
      return;
    }
    const frame = frames[idx];
    if (!frame) return;
    const nextLayer = window.L.tileLayer(`/api/radar-tile/${encodeURIComponent(frame.id)}/{z}/{x}/{y}.png`, {
      opacity: 0.78,
      maxNativeZoom: 7,
      maxZoom: 14,
      zIndex: 320,
    });
    nextLayer.addTo(weatherRadarMap);
    const prevLayer = weatherRadarLayer;
    weatherRadarLayer = nextLayer;
    if (prevLayer) {
      setTimeout(() => {
        if (weatherRadarMap && prevLayer !== weatherRadarLayer) {
          weatherRadarMap.removeLayer(prevLayer);
        }
      }, 180);
    }
    const stamp = formatDate(new Date(frame.time * 1000), { hour: "2-digit", minute: "2-digit", hour12: false });
    const isLatest = idx === frames.length - 1;
    if (timeEl) timeEl.textContent = `DOPPLER ${stamp}${isLatest ? " · LATEST" : ""}`;
    if (pillEl) pillEl.textContent = isLatest && !weatherRadarTimer ? "LIVE" : stamp;
  };

  if (frames.length) {
    showFrame(currentFrameIdx);
  } else if (timeEl) {
    timeEl.textContent = "RADAR CLEAR";
  }

  if (playBtn) {
    if (frames.length < 2) {
      playBtn.hidden = true;
    } else {
      playBtn.addEventListener("click", () => {
        if (weatherRadarTimer) {
          stopWeatherRadarLoop();
          currentFrameIdx = frames.length - 1;
          showFrame(currentFrameIdx);
          playBtn.textContent = "▶ LOOP 2H";
          playBtn.classList.remove("is-playing");
          if (pillEl) pillEl.textContent = "LIVE";
        } else {
          playBtn.textContent = "⏹ LIVE";
          playBtn.classList.add("is-playing");
          currentFrameIdx = 0;
          showFrame(currentFrameIdx);
          weatherRadarTimer = setInterval(() => {
            currentFrameIdx = (currentFrameIdx + 1) % frames.length;
            showFrame(currentFrameIdx);
          }, 650);
        }
      });
    }
  }

  setTimeout(() => weatherRadarMap?.invalidateSize(), 70);
}

function fitWeatherGraphToBox(modal, data) {
  const wrap = modal?.querySelector(".wx-chart-wrap");
  if (!wrap) return;
  const rect = wrap.getBoundingClientRect();
  if (rect.width >= 260 && rect.height >= 140) {
    const hoursFull = Array.isArray(data.hourlyFull) ? data.hourlyFull : data.hours || [];
    const todayStr = data.today || dateKey(new Date());
    wrap.innerHTML = build24HourSvgGraph(hoursFull, rect.width - 12, rect.height - 6, {
      sunrise: data.sunrise,
      sunset: data.sunset,
      isToday: data.date === todayStr,
    });
  }
}

function wireWeatherDynamicEvents(modal, data) {
  requestAnimationFrame(() => fitWeatherGraphToBox(modal, data));
  modal.querySelector("#wx-reset-today")?.addEventListener("click", () => openWeatherModal(dateKey(new Date()), true));
  modal.querySelectorAll(".wx-day-row").forEach((row) => {
    row.addEventListener("click", () => {
      pulseClass(row, "lcars-btn-ack");
      openWeatherModal(row.dataset.wxDate, true);
    });
  });
}

async function openWeatherModal(requestedDate = null, inPlace = false) {
  const targetDate = requestedDate || weatherDateForState();
  let data = latestWeather && latestWeather.date === targetDate && Array.isArray(latestWeather.dailyForecast) && Array.isArray(latestWeather.radarFrames)
    ? latestWeather
    : null;

  if (!data) {
    try {
      const res = await fetch(`/api/weather?date=${encodeURIComponent(targetDate)}`);
      const fetched = await res.json();
      if (fetched.configured && fetched.available) {
        data = fetched;
        if (targetDate === weatherDateForState()) latestWeather = fetched;
      }
    } catch {
      return;
    }
  }
  if (!data) return;

  let modal = $("#weather-modal");
  if (modal && inPlace) {
    const leftEl = modal.querySelector("#weather-modal-left");
    const listEl = modal.querySelector("#wx-daily-list");
    const datePill = modal.querySelector("#wx-modal-date-pill");
    const condPill = modal.querySelector("#wx-modal-cond-pill");
    const todayStr = data.today || dateKey(new Date());
    const heroCondition = data.date === todayStr && data.current?.condition ? data.current.condition : data.condition;
    if (leftEl) {
      leftEl.innerHTML = buildWeatherLeftHtml(data);
      pulseClass(leftEl, "lcars-wx-switch");
    }
    if (listEl) listEl.innerHTML = buildWeatherDailyRowsHtml(data);
    if (datePill) datePill.textContent = activeDatePillText(data);
    if (condPill) condPill.textContent = heroCondition.toUpperCase();
    wireWeatherDynamicEvents(modal, data);
    return;
  }

  closeWeatherModal(true);
  modal = document.createElement("div");
  modal.id = "weather-modal";
  modal.className = "shuttle-modal weather-modal";
  modal.setAttribute("role", "dialog");
  modal.setAttribute("aria-modal", "true");
  modal.setAttribute("aria-label", "Detailed weather forecast");
  modal.innerHTML = buildWeatherModalMarkup(data);
  document.body.appendChild(modal);

  modal.querySelector("#weather-modal-close")?.addEventListener("click", () => closeWeatherModal());
  wireWeatherDynamicEvents(modal, data);
  initWeatherRadarMap(data);

  weatherModalKeyHandler = (event) => {
    if (event.key === "Escape") closeWeatherModal();
  };
  document.addEventListener("keydown", weatherModalKeyHandler);
}

const weatherCardEl = $("#weather-card");
if (weatherCardEl) {
  weatherCardEl.addEventListener("click", () => openWeatherModal());
  weatherCardEl.addEventListener("keydown", (event) => {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      openWeatherModal();
    }
  });
}

let shuttleScanMap = null;

function closeShuttleModal(immediate = false) {
  const modal = $("#shuttle-modal");
  if (!modal) {
    if (shuttleScanMap) {
      shuttleScanMap.remove();
      shuttleScanMap = null;
    }
    return;
  }
  if (immediate) {
    if (shuttleScanMap) {
      shuttleScanMap.remove();
      shuttleScanMap = null;
    }
    modal.remove();
    return;
  }
  if (modal.classList.contains("lcars-modal-closing")) return;
  modal.classList.add("lcars-modal-closing");
  setTimeout(() => {
    if (shuttleScanMap) {
      shuttleScanMap.remove();
      shuttleScanMap = null;
    }
    modal.remove();
  }, 155);
}

function openShuttleModal(ev) {
  if (!ev) return;
  closeShuttleModal(true);
  const d = ev.details || {};
  const pct = Number.isFinite(ev.battery) ? Math.max(0, Math.min(100, ev.battery)) : 0;
  const litCount = Math.round(pct / 5);
  const cellsHtml = Array.from({ length: 20 }, (_, c) => {
    const isLit = c < litCount;
    const zone = c < 4 ? "z-coral" : c < 10 ? "z-amber" : c < 16 ? "z-peach" : "z-sky";
    const tip = ev.charging && c === Math.min(19, Math.max(0, litCount - 1)) ? " is-charging-tip" : "";
    return `<span class="ev-cell${isLit ? ` lit ${zone}` : ""}${tip}" style="--cell-i:${c}"></span>`;
  }).join("");

  const chargeBadge = ev.charging
    ? '<span class="ev-badge charging">CHARGING</span>'
    : '<span class="ev-badge unplugged">STANDBY</span>';
  const plugBadge = ev.plugged
    ? '<span class="ev-badge plugged">PLUGGED IN</span>'
    : '<span class="ev-badge unplugged">UNPLUGGED</span>';
  const lockBadge = ev.locked === false
    ? '<span class="ev-badge unlocked">UNLOCKED</span>'
    : ev.locked === true
      ? '<span class="ev-badge locked">LOCKED</span>'
      : '<span class="ev-badge unplugged">LOCK ?</span>';

  const openingsText = Array.isArray(d.openings) && d.openings.length
    ? d.openings.join(", ").toUpperCase()
    : "ALL SECURE";
  const auxPct = Number.isFinite(d.auxBattery) ? Math.max(0, Math.min(100, d.auxBattery)) : 0;
  const tyreCols = d.tiresPsi
    ? [
        { code: "FL", val: d.tiresPsi.fl },
        { code: "FR", val: d.tiresPsi.fr },
        { code: "RL", val: d.tiresPsi.rl },
        { code: "RR", val: d.tiresPsi.rr },
      ]
    : null;
  const tyreGaugeHtml = tyreCols
    ? `<div class="lcars-tyre-gauge" role="group" aria-label="Tyre pressures in PSI">
        <div class="lcars-gauge-ticks" aria-hidden="true">
          <span>40</span><span>35</span><span>30</span><span>25</span>
        </div>
        <div class="lcars-tyre-bars">
          ${tyreCols.map((t) => {
            const psi = Number.isFinite(t.val) ? t.val : 0;
            const barPct = Number.isFinite(t.val) ? Math.max(8, Math.min(100, ((psi - 20) / 25) * 100)) : 0;
            const tone = !Number.isFinite(t.val) ? "muted" : psi < 29 ? "alert" : psi < 31 ? "warn" : "ok";
            return `
              <div class="lcars-tyre-col ${tone}">
                <div class="lcars-tyre-well">
                  <div class="lcars-tyre-fill" style="height:${barPct}%"></div>
                </div>
                <span class="lcars-tyre-psi">${Number.isFinite(t.val) ? psi : "—"}</span>
                <span class="lcars-tyre-pos">${t.code}</span>
              </div>
            `;
          }).join("")}
        </div>
      </div>`
    : `<div class="lcars-tyre-nominal">
        <div class="lcars-tyre-nominal-bars" aria-hidden="true">
          <span class="seg-sky"></span><span class="seg-sky"></span><span class="seg-sky"></span><span class="seg-sky"></span>
        </div>
        <span class="lcars-tyre-status ${d.tireWarning ? "is-alert" : ""}">${d.tireWarning ? "LOW PRESSURE ALERT" : "ALL 4 TYRES NOMINAL"}</span>
      </div>`;

  const modal = document.createElement("div");
  modal.id = "shuttle-modal";
  modal.className = "shuttle-modal";
  modal.setAttribute("role", "dialog");
  modal.setAttribute("aria-modal", "true");
  modal.setAttribute("aria-label", `${ev.name} Shuttlecraft Telemetry`);
  modal.innerHTML = `
    <div class="shuttle-lcars-frame">
      <div class="lcars-elbow-top shuttle-elbow-top" aria-hidden="true">
        <span class="rail-code">BAY-06</span>
      </div>
      <header class="shuttle-lcars-header">
        <div class="route-map-header">
          <h2 class="route-map-title">LCARS SHUTTLE BAY · ${escapeHtml(ev.name.toUpperCase())}</h2>
          <div class="route-map-stats">
            <span class="period-pill seg-sky-text">${escapeHtml(ev.registry || "NCC-1701")}</span>
            <span class="period-pill seg-peach-text">${escapeHtml((ev.model || "IONIQ 5").toUpperCase())}</span>
          </div>
          <span class="panel-lozenge right seg-amber" aria-hidden="true"></span>
          <button type="button" class="route-map-close" id="shuttle-modal-close">CLOSE</button>
        </div>
        <div class="lcars-sub-rule shuttle-sub-rule" aria-hidden="true">
          <span class="sub-seg seg-amber" style="flex:0.8"></span>
          <span class="sub-seg seg-peach" style="flex:0.35"></span>
          <span class="sub-seg seg-blue" style="flex:1.4"></span>
          <span class="sub-seg seg-lilac" style="flex:0.45"></span>
        </div>
      </header>

      <aside class="lcars-rail shuttle-rail" aria-hidden="true">
        <span class="rail-seg seg-amber shuttle-rail-block"><span>PROPULSION</span></span>
        <span class="rail-seg seg-sky shuttle-rail-block"><span>BATTERY</span></span>
        <span class="rail-seg seg-peach shuttle-rail-block"><span>MISSION</span></span>
        <span class="rail-seg seg-lilac shuttle-rail-block"><span>HULL · TYRES</span></span>
        <span class="rail-seg seg-blue" style="flex:0.6"></span>
      </aside>

      <div class="shuttle-body">
        <div class="shuttle-left-col">
          <section class="lcars-bracket bracket-sky shuttle-hero-panel">
            <div class="lcars-bracket-head">
              <span class="lcars-head-title">TYPE-6 SHUTTLECRAFT SCHEMATIC</span>
              <span class="lcars-head-pill seg-sky">${escapeHtml(ev.registry || "NCC-1701")}</span>
            </div>
            <div class="shuttle-hero">
              ${buildTngShuttleSvg(ev)}
              <div class="shuttle-hero-status">
                ${chargeBadge}${plugBadge}${lockBadge}
              </div>
            </div>
          </section>

          <section class="lcars-bracket bracket-amber shuttle-propulsion-card">
            <div class="lcars-bracket-head">
              <span class="lcars-head-title">PROPULSION &amp; BATTERY POWER</span>
              <span class="lcars-head-pill seg-amber">${ev.charging ? "CHARGING" : "NOMINAL"}</span>
            </div>
            <div class="shuttle-propulsion-layout">
              <div class="lcars-twin-gauge" aria-label="Main ${pct}% and 12V Aux ${auxPct}%">
                <div class="lcars-twin-col">
                  <div class="lcars-twin-well">
                    <div class="lcars-twin-fill seg-sky" style="height:${pct}%"></div>
                  </div>
                  <span class="lcars-twin-lbl">MAIN</span>
                </div>
                <div class="lcars-twin-col">
                  <div class="lcars-twin-well">
                    <div class="lcars-twin-fill seg-lilac" style="height:${auxPct}%"></div>
                  </div>
                  <span class="lcars-twin-lbl">12V</span>
                </div>
              </div>
              <div class="shuttle-propulsion-data">
                <div class="shuttle-power-head">
                  <span class="shuttle-big-pct">${Number.isFinite(ev.battery) ? `${pct}%` : "—"}</span>
                  <span class="shuttle-big-range">${Number.isFinite(ev.range) ? `${ev.range} MI` : "— MI"}</span>
                </div>
                <div class="ev-cells shuttle-cells">${cellsHtml}</div>
                <div class="shuttle-power-metrics">
                  <div class="lcars-block-stat"><span class="lcars-block-k seg-sky">CHARGE RATE</span><strong class="lcars-block-v">${Number.isFinite(d.chargingPower) ? `${d.chargingPower} KW` : "0.0 KW"}</strong></div>
                  <div class="lcars-block-stat"><span class="lcars-block-k seg-amber">AC EST.</span><strong class="lcars-block-v">${Number.isFinite(d.estChargeMin) ? `${d.estChargeMin} MIN` : "—"}</strong></div>
                  <div class="lcars-block-stat"><span class="lcars-block-k seg-peach">FAST EST.</span><strong class="lcars-block-v">${Number.isFinite(d.estFastChargeMin) ? `${d.estFastChargeMin} MIN` : "—"}</strong></div>
                  <div class="lcars-block-stat"><span class="lcars-block-k seg-lilac">12V AUX</span><strong class="lcars-block-v">${Number.isFinite(d.auxBattery) ? `${d.auxBattery}%` : "—"}</strong></div>
                </div>
              </div>
            </div>
          </section>
        </div>

        <div class="shuttle-right-col">
          <section class="lcars-bracket bracket-blue shuttle-scan-card">
            <div class="lcars-bracket-head">
              <span class="lcars-head-title">LONG RANGE SCAN</span>
              <span class="lcars-head-pill seg-blue">${escapeHtml(ev.location?.zone || "SECTOR")}</span>
            </div>
            <div class="shuttle-scan-wrap">
              ${ev.location
                ? `<div id="shuttle-scan-map" class="shuttle-scan-map"></div>
                   <div class="shuttle-scan-coords">${ev.location.lat.toFixed(4)}° N · ${Math.abs(ev.location.lon).toFixed(4)}° ${ev.location.lon < 0 ? "W" : "E"}</div>`
                : `<div class="shuttle-scan-empty">SUBSPACE TELEMETRY UNAVAILABLE</div>`}
            </div>
          </section>

          <section class="lcars-bracket bracket-peach shuttle-mission-card">
            <div class="lcars-bracket-head">
              <span class="lcars-head-title">MISSION &amp; EFFICIENCY LOG</span>
              <span class="lcars-head-pill seg-peach">ACTIVE</span>
            </div>
            <div class="shuttle-lcars-rows">
              <div class="lcars-row-pair"><span class="lcars-row-key seg-amber">ODOMETER</span><strong class="lcars-row-val">${Number.isFinite(d.odometerMiles) ? `${d.odometerMiles.toLocaleString("en-GB")} MI` : "—"}</strong></div>
              <div class="lcars-row-pair"><span class="lcars-row-key seg-sky">EFFICIENCY</span><strong class="lcars-row-val">${Number.isFinite(d.avgEfficiency) ? `${d.avgEfficiency} MI/KWH` : "—"}</strong></div>
              <div class="lcars-row-pair"><span class="lcars-row-key seg-peach">TOTAL REGEN</span><strong class="lcars-row-val">${Number.isFinite(d.regenKwh) ? `${d.regenKwh} KWH` : "—"}</strong></div>
              <div class="lcars-row-pair"><span class="lcars-row-key seg-lilac">LAST SYNC</span><strong class="lcars-row-val">${escapeHtml(formatShuttleSync(d.lastUpdated))}</strong></div>
            </div>
          </section>

          <section class="lcars-bracket bracket-lilac shuttle-hull-card">
            <div class="lcars-bracket-head">
              <span class="lcars-head-title">HULL INTEGRITY &amp; TYRE PRESSURES</span>
              <span class="lcars-head-pill ${openingsText === "ALL SECURE" ? "seg-lilac" : "seg-coral"}">${openingsText === "ALL SECURE" ? "SECURE" : "ALERT"}</span>
            </div>
            <div class="shuttle-lcars-rows">
              <div class="lcars-row-pair"><span class="lcars-row-key seg-lilac">HATCHES</span><strong class="lcars-row-val${openingsText !== "ALL SECURE" ? " is-alert" : ""}">${escapeHtml(openingsText)}</strong></div>
              <div class="lcars-row-pair"><span class="lcars-row-key seg-blue">CHARGE PORT</span><strong class="lcars-row-val">${d.chargePortOpen === true ? "OPEN" : d.chargePortOpen === false ? "CLOSED" : "—"}</strong></div>
              <div class="lcars-row-pair"><span class="lcars-row-key seg-sky">CLIMATE</span><strong class="lcars-row-val">${d.climateOn || d.defrostOn ? "ACTIVE" : "STANDBY"}</strong></div>
            </div>
            <div class="lcars-tyre-section">
              <div class="lcars-tyre-title">TYRE PRESSURES (PSI)</div>
              ${tyreGaugeHtml}
            </div>
          </section>
        </div>
      </div>

      <div class="lcars-elbow-bottom shuttle-elbow-bottom" aria-hidden="true">
        <span class="rail-code">NCC-1701</span>
      </div>
      <footer class="lcars-footer shuttle-footer" aria-hidden="true">
        <span class="foot-seg seg-blue"></span>
        <span class="foot-seg seg-lilac"></span>
        <span class="foot-label">LCARS SHUTTLE TELEMETRY</span>
        <span class="foot-seg seg-amber foot-mid"></span>
        <span class="foot-label foot-status">${escapeHtml(ev.name.toUpperCase())} · ${escapeHtml(ev.registry || "")}</span>
        <span class="foot-seg seg-amber foot-grow"></span>
        <span class="foot-cap seg-peach"></span>
      </footer>
    </div>
  `;
  document.body.appendChild(modal);

  if (ev.location && window.L) {
    const mapEl = $("#shuttle-scan-map");
    if (mapEl) {
      shuttleScanMap = window.L.map(mapEl, {
        zoomControl: false,
        attributionControl: false,
      }).setView([ev.location.lat, ev.location.lon], 15);
      window.L.tileLayer("/api/map-tile/{z}/{x}/{y}.png", {
        maxZoom: 19,
      }).addTo(shuttleScanMap);
      const beaconIcon = window.L.divIcon({
        className: "shuttle-beacon-wrap",
        html: `<span class="shuttle-beacon-ring"></span><span class="shuttle-beacon-dot"></span><span class="shuttle-beacon-tag">${escapeHtml(ev.name.toUpperCase())}</span>`,
        iconSize: [24, 24],
        iconAnchor: [12, 12],
      });
      window.L.marker([ev.location.lat, ev.location.lon], { icon: beaconIcon }).addTo(shuttleScanMap);
      setTimeout(() => shuttleScanMap?.invalidateSize(), 60);
    }
  }

  $("#shuttle-modal-close")?.addEventListener("click", closeShuttleModal);
  const onKeyDown = (event) => {
    if (event.key === "Escape") {
      closeShuttleModal();
      document.removeEventListener("keydown", onKeyDown);
    }
  };
  document.addEventListener("keydown", onKeyDown);
}

async function loadVehicles() {
  const container = $("#ev-body");
  if (!container) return;
  try {
    const response = await fetch("/api/vehicles");
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const data = await response.json();
    const evs = Array.isArray(data.evs) ? data.evs : [];
    latestVehicles = evs;
    if (!evs.length) {
      container.innerHTML = `<div class="ev-empty">${escapeHtml(data.error || "Vehicle telemetry unavailable.")}</div>`;
      return;
    }
    const cardsHtml = evs.map((ev, evIdx) => {
      const pct = Number.isFinite(ev.battery) ? Math.max(0, Math.min(100, ev.battery)) : 0;
      const litCount = Math.round(pct / 5);
      const stubColor = "var(--lcars-blue)";
      const plugBadge = ev.plugged
        ? '<span class="ev-badge plugged">PLUGGED IN</span>'
        : '<span class="ev-badge unplugged">UNPLUGGED</span>';
      const lockBadge = ev.locked === false
        ? '<span class="ev-badge unlocked">UNLOCKED</span>'
        : ev.locked === true
          ? '<span class="ev-badge locked">LOCKED</span>'
          : '<span class="ev-badge unplugged">LOCK ?</span>';
      const chargeBadge = ev.charging ? '<span class="ev-badge charging">CHARGING</span>' : "";
      const rangeText = Number.isFinite(ev.range) ? `${ev.range} MI` : "— MI";
      const cellsHtml = Array.from({ length: 20 }, (_, c) => {
        const isLit = c < litCount;
        const zone = c < 4 ? "z-coral" : c < 10 ? "z-amber" : c < 16 ? "z-peach" : "z-sky";
        const tip = ev.charging && c === Math.min(19, Math.max(0, litCount - 1)) ? " is-charging-tip" : "";
        return `<span class="ev-cell${isLit ? ` lit ${zone}` : ""}${tip}" style="--cell-i:${c}"></span>`;
      }).join("");
      return `
        <div class="ev-card" style="--ev-accent:${stubColor};--ev-i:${evIdx}">
          <span class="ev-stub" aria-hidden="true"></span>
          <div class="ev-main">
            <div class="ev-top">
              <button type="button" class="ev-name ev-name-btn" data-ev-index="${evIdx}" aria-label="Open ${escapeHtml(ev.name)} shuttle details">${escapeHtml(ev.name)}</button>
              <div class="ev-nums">
                <span class="ev-range">${escapeHtml(rangeText)}</span>
                <span class="ev-pct">${Number.isFinite(ev.battery) ? `${pct}%` : "—"}</span>
              </div>
            </div>
            <div class="ev-cells" aria-label="${escapeHtml(ev.name)} battery ${pct}%">${cellsHtml}</div>
            <div class="ev-badges">${chargeBadge}${plugBadge}${lockBadge}</div>
          </div>
        </div>
      `;
    }).join("");
    container.innerHTML = `<div class="ev-stack">${cardsHtml}</div>`;
    container.querySelectorAll(".ev-name-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        const idx = Number(btn.dataset.evIndex);
        if (Number.isInteger(idx) && latestVehicles[idx]) {
          openShuttleModal(latestVehicles[idx]);
        }
      });
    });
    pulseClass($("#ev-source-pill"), "lcars-ack");
    pulseClass($("#ev-bar"), "lcars-sweep");
    pulseClass($("#rail-ops"), "lcars-pulse");
    pulseClass(container, "lcars-enter");
  } catch {
    container.innerHTML = '<div class="ev-empty">Vehicle telemetry temporarily unavailable.</div>';
  }
}

function detectIphoneMode() {
  const uaIphone = /iPhone/i.test(navigator.userAgent) && !/iPad/i.test(navigator.userAgent);
  const narrowPhone = window.matchMedia("(max-width: 600px)").matches;
  const isIphone = uaIphone || narrowPhone;
  document.documentElement.classList.toggle("is-iphone", isIphone);
  return isIphone;
}

function setIphoneTab(tabName, animate = false) {
  document.documentElement.dataset.iphoneTab = tabName;
  document.querySelectorAll(".iphone-tab").forEach((btn) => {
    const active = btn.dataset.tab === tabName;
    btn.classList.toggle("active", active);
    btn.setAttribute("aria-selected", String(active));
    if (animate && active) pulseClass(btn, "lcars-btn-ack");
  });
  const targetPanel =
    tabName === "calendar"
      ? $("#calendar-panel")
      : tabName === "commute"
        ? $(".side-panel")
        : tabName === "env"
          ? $("#home-controls-panel")
          : $("#ev-panel");
  if (targetPanel) pulseClass(targetPanel, "lcars-enter");
}

detectIphoneMode();
setIphoneTab("calendar");
window.addEventListener("resize", detectIphoneMode);

document.querySelectorAll(".iphone-tab").forEach((btn) => {
  btn.addEventListener("click", () => setIphoneTab(btn.dataset.tab, true));
});

updateClock();
loadCalendar();
loadWeather();
setCommuteSlide("transport", false);
scheduleCommuteRotation();
loadTransport();
loadDriving();
loadHomeControls();
loadVehicles();
setInterval(updateClock, 1000);
setInterval(loadCalendar, 5 * 60 * 1000);
setInterval(loadWeather, 15 * 60 * 1000);
setInterval(loadTransport, 60 * 1000);
setInterval(loadDriving, 5 * 60 * 1000);
setInterval(() => loadHomeControls(false), 30 * 1000);
setInterval(loadVehicles, 30 * 1000);
