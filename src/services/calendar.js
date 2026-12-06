import { CALENDAR_COLOURS } from "../../config/household.js";
import { dedupeAndSortEvents, parseIcs } from "../lib/ics.js";

const calendarCache = new Map();
const calendarRefreshIntervalMs = 5 * 60 * 1000;
let calendarRefreshPromise = null;

function loadCalendarSources() {
  if (!process.env.CALENDAR_SOURCES_JSON) return [];
  try {
    const sources = JSON.parse(process.env.CALENDAR_SOURCES_JSON);
    return Array.isArray(sources) ? sources.filter((source) => source && source.url && source.name) : [];
  } catch (error) {
    console.error("Invalid CALENDAR_SOURCES_JSON:", error.message);
    return [];
  }
}

export const configuredCalendars = loadCalendarSources();

function dateAt(dayOffset, hour, minute = 0) {
  const date = new Date();
  date.setHours(0, 0, 0, 0);
  date.setDate(date.getDate() + dayOffset);
  date.setHours(hour, minute, 0, 0);
  return date.toISOString();
}

function demoEvent(id, title, start, end, calendar, location = "") {
  return { id, title, start, end, allDay: false, calendar, colour: CALENDAR_COLOURS[calendar] || "#3867d6", location };
}

function demoEvents() {
  return [
    demoEvent("demo-1", "Morning coffee & daily check-in", dateAt(0, 8, 30), dateAt(0, 9, 0), "Home", "Kitchen"),
    demoEvent("demo-2", "Design review", dateAt(0, 11, 0), dateAt(0, 12, 0), "Work", "Studio"),
    demoEvent("demo-3", "Dinner with friends", dateAt(0, 19, 0), dateAt(0, 21, 0), "Family", "Downstairs"),
    demoEvent("demo-4", "Dentist appointment", dateAt(1, 10, 0), dateAt(1, 10, 45), "Home", "High Street"),
    demoEvent("demo-5", "Football training", dateAt(2, 18, 0), dateAt(2, 19, 30), "Family", "Park"),
    demoEvent("demo-6", "Weekend market", dateAt(4, 9, 30), dateAt(4, 11, 30), "Home", "Town Square"),
  ];
}

async function fetchSource(source) {
  const url = source.url.replace(/^webcal:/i, "https:");
  const response = await fetch(url, { headers: { accept: "text/calendar,text/plain" }, signal: AbortSignal.timeout(15000) });
  if (!response.ok) throw new Error(`${response.status} ${response.statusText}`);
  return parseIcs(await response.text(), source);
}

export async function refreshCalendarSources() {
  if (!configuredCalendars.length || calendarRefreshPromise) return calendarRefreshPromise;
  calendarRefreshPromise = Promise.all(
    configuredCalendars.map(async (source) => {
      const cached = calendarCache.get(source.name);
      try {
        const events = await fetchSource(source);
        calendarCache.set(source.name, { events, fetchedAt: Date.now(), status: "ok" });
      } catch (error) {
        calendarCache.set(source.name, {
          events: cached?.events || [],
          fetchedAt: cached?.fetchedAt || 0,
          status: "stale",
          error: error.message,
        });
        console.error(`Calendar source ${source.name} failed:`, error.message);
      }
    })
  ).finally(() => {
    calendarRefreshPromise = null;
  });
  return calendarRefreshPromise;
}

function cachedCalendarEvents() {
  const events = [];
  const statuses = [];
  for (const source of configuredCalendars) {
    const cached = calendarCache.get(source.name);
    if (cached) events.push(...cached.events);
    statuses.push({
      name: source.name,
      status: cached?.status || "loading",
      ...(cached?.error ? { error: cached.error } : {}),
    });
  }
  return { events: dedupeAndSortEvents(events), source: "configured", statuses };
}

export async function getCalendarEvents() {
  if (!configuredCalendars.length) return { events: dedupeAndSortEvents(demoEvents()), source: "demo" };
  const cacheIsEmpty = calendarCache.size === 0;
  const cacheIsStale = [...calendarCache.values()].some((entry) => Date.now() - entry.fetchedAt >= calendarRefreshIntervalMs);
  if (cacheIsEmpty) await refreshCalendarSources();
  else if (cacheIsStale) refreshCalendarSources();
  return cachedCalendarEvents();
}
