import { $, dateKey, escapeHtml, formatDate, pulseClass, startOfDay } from "../core/dom.js";

const state = { view: "agenda", offset: 0, events: [], navTransition: "mode" };
let onCalendarDateChange = null;
const appointmentPattern = /\b(appointment|meeting|meet-up|meetup|conference|call|interview|session|lesson|class|school|workshop|briefing|review|check-in|catch-up|consultation|doctor|gp|dentist|dental|hygienist|orthodont|optician|optometrist|eye test|hospital|clinic|physio|physiotherapy|therapy|therapist|hair|haircut|barber|salon|nail|massage|chiropod|podiat|vaccin|flu jab)\b/i;
const eventPattern = /\b(concert|gig|cinema|film|movie|theatre|theater|show|comedy|festival|match|ticket|booking|reservation|restaurant|dinner|lunch|brunch|exhibition|museum|tour|flight|train|stay|hotel|apartment|apartamentos|resort|retreat|villa|holiday|(?:FR|BA|EK|LS|VN|KL|AF|LH|EI|EZY|U2|TOM)\s?\d{2,4})\b/i;
const deadlineExcludePattern = /\bcancellation deadline\b/i;

function rangeForState() {
  const base = startOfDay(new Date());
  base.setDate(base.getDate() + state.offset);
  if (state.view === "events") {
    return { start: base, end: null };
  }
  if (state.view === "appointments") {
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

export function weatherDateForState() {
  const date = startOfDay(new Date());
  if (state.view !== "month") date.setDate(date.getDate() + state.offset);
  return dateKey(date);
}

function renderHeading(range) {
  const summary = state.view === "appointments" || state.view === "events";
  const label = state.view === "events"
    ? "ALL UPCOMING"
    : state.view === "appointments"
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
  const seenStays = new Set();
  const deduped = events.filter((item) => {
    const title = item.title || "";
    if (!/^stay(?:\s+at|:)\s+/i.test(title)) return true;
    const norm = title.toLowerCase().replace(/^stay(?:\s+at|:)\s+/i, "").replace(/[^a-z0-9]+/g, " ").trim().slice(0, 18);
    const key = `${dateKey(new Date(item.start))}:${norm}`;
    if (seenStays.has(key)) return false;
    seenStays.add(key);
    return true;
  });

  if (!deduped.length) {
    container.innerHTML = `<div class="empty">${kind === "appointments" ? "No appointments in the next 30 days." : "No upcoming booked events."}</div>`;
    applyEventsTransition(container);
    return;
  }
  const currentYear = new Date().getFullYear();
  let previousDay = "";
  let itemIdx = 0;
  container.innerHTML = deduped.map((item) => {
    const start = new Date(item.start);
    const end = new Date(item.end);
    const location = item.location ? `<p class="event-meta">${escapeHtml(item.location)}</p>` : "";
    const dayKey = dateKey(start);
    const headingOpts = start.getFullYear() !== currentYear
      ? { weekday: "long", day: "numeric", month: "long", year: "numeric" }
      : { weekday: "long", day: "numeric", month: "long" };
    const dayHeading = dayKey !== previousDay
      ? `<h3 class="event-day-heading" style="--item-i:${itemIdx++}">${formatDate(start, headingOpts)}</h3>`
      : "";
    previousDay = dayKey;
    const isAllDay = Boolean(item.allDay) || (start.getTime() === end.getTime() && start.getMinutes() === 0);
    const multiDayEnd = dateKey(end) !== dayKey
      ? `<span class="event-end">→ ${formatDate(end, { day: "numeric", month: "short" })}</span>`
      : "";
    const timeHtml = isAllDay
      ? `<span class="event-start is-allday">ALL DAY</span>${multiDayEnd}`
      : `<span class="event-start">${formatDate(start, { hour: "2-digit", minute: "2-digit", hour12: false })}</span><span class="event-end">${formatDate(end, { hour: "2-digit", minute: "2-digit", hour12: false })}</span>`;
    return `${dayHeading}<article class="event" style="--event-colour:${escapeHtml(item.colour)};--item-i:${itemIdx++}">
      <time class="event-time" datetime="${item.start}">${timeHtml}</time>
      <span class="event-bar" aria-hidden="true"></span>
      <div><h3 class="event-title">${escapeHtml(item.title)}</h3>${location}</div>
    </article>`;
  }).join("");
  applyEventsTransition(container);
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

function renderMonth(items, range) {
  const coloursByDay = new Map();
  const eventsByDay = new Map();
  for (const item of items) {
    const start = new Date(item.start);
    const end = new Date(item.end);
    const cursor = startOfDay(start);
    const last = startOfDay(end);
    const timeLabel = item.allDay
      ? ""
      : formatDate(start, { hour: "2-digit", minute: "2-digit", hour12: false });
    while (cursor <= last) {
      const key = dateKey(cursor);
      const colours = coloursByDay.get(key) || new Map();
      colours.set(item.calendar, item.colour);
      coloursByDay.set(key, colours);

      const list = eventsByDay.get(key) || [];
      list.push({
        title: item.title || "Untitled",
        timeLabel,
        colour: item.colour,
        allDay: Boolean(item.allDay),
      });
      eventsByDay.set(key, list);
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
    const coloursForDay = [...(coloursByDay.get(key)?.values() || [])];
    const dayEvents = eventsByDay.get(key) || [];
    const muted = `${day.getFullYear()}-${day.getMonth()}` !== monthKey;
    const today = key === todayKey;
    const indicators = coloursForDay.map((colour) => `<span class="month-indicator" style="background:${escapeHtml(colour)}"></span>`).join("");
    const visibleEvents = dayEvents.slice(0, 3);
    const extraCount = dayEvents.length - visibleEvents.length;
    const eventsHtml = visibleEvents.map((ev) => `
      <span class="month-event-pill" style="--ev-color:${escapeHtml(ev.colour)}">
        ${ev.timeLabel ? `<span class="month-ev-time">${escapeHtml(ev.timeLabel)}</span>` : ""}
        <span class="month-ev-title">${escapeHtml(ev.title)}</span>
      </span>
    `).join("") + (extraCount > 0 ? `<span class="month-event-more">+${extraCount} MORE</span>` : "");
    const rowIdx = Math.floor(index / 7);
    const colIdx = index % 7;
    days.push(`<button class="month-day${muted ? " muted" : ""}${today ? " today" : ""}" style="--row-i:${rowIdx};--col-i:${colIdx}" data-date="${key}" aria-label="${formatDate(day, { weekday: "long", day: "numeric", month: "long" })}${dayEvents.length ? `, ${dayEvents.length} event${dayEvents.length === 1 ? "" : "s"}` : ", no events"}"><span class="month-day-head"><span class="month-day-num">${day.getDate()}</span><span class="month-indicators">${indicators}</span></span><span class="month-day-events">${eventsHtml}</span></button>`);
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

function syncMonthLayout() {
  document.documentElement.classList.toggle("is-month-expanded", state.view === "month");
}

export async function loadCalendar() {
  syncMonthLayout();
  const range = rangeForState();
  renderHeading(range);
  pulseClass($("#range-label"), "lcars-ack");
  pulseClass($("#calendar-bar"), "lcars-sweep");
  pulseClass($("#rail-cal"), "lcars-pulse");
  $("#status").textContent = "Updating…";
  onCalendarDateChange?.();
  try {
    const params = { from: range.start.toISOString() };
    if (range.end) params.to = range.end.toISOString();
    const query = new URLSearchParams(params);
    const response = await fetch(`/api/calendar?${query}`);
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const data = await response.json();
    state.events = data.events;
    const displayEvents = state.view === "appointments"
      ? state.events.filter((item) => appointmentPattern.test(eventSearchText(item)))
      : state.view === "events"
        ? state.events.filter((item) => !appointmentPattern.test(eventSearchText(item)) && !deadlineExcludePattern.test(eventSearchText(item)) && eventPattern.test(eventSearchText(item)))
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

export function shiftView(direction) {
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

export function initCalendarPanel({ onDateChange } = {}) {
  onCalendarDateChange = onDateChange || null;
  document.querySelectorAll(".view-button").forEach((button) =>
    button.addEventListener("click", () => {
      document.querySelectorAll(".view-button").forEach((item) => item.classList.remove("active"));
      button.classList.add("active");
      pulseClass(button, "lcars-btn-ack");
      state.view = button.dataset.view;
      if (state.view === "agenda" || state.view === "appointments" || state.view === "events") state.offset = 0;
      syncMonthLayout();
      triggerCalendarTransition("mode");
      loadCalendar();
    })
  );

  const calendarPanel = $("#calendar-panel");
  if (!calendarPanel) return;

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
