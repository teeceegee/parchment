export function unfoldIcs(text) {
  return String(text || "").replace(/\r\n/g, "\n").replace(/\n[ \t]/g, "").split("\n");
}

export function unescapeIcs(value = "") {
  return String(value).replace(/\\n/gi, " ").replace(/\\([,;\\])/g, "$1").trim();
}

export function zonedDateToUtc(year, month, day, hour, minute, second, timeZone) {
  const utcGuess = Date.UTC(year, month - 1, day, hour, minute, second);
  try {
    const parts = Object.fromEntries(
      new Intl.DateTimeFormat("en-CA", {
        timeZone,
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
        hour12: false,
      })
        .formatToParts(new Date(utcGuess))
        .map((part) => [part.type, part.value])
    );
    const asUtc = Date.UTC(
      Number(parts.year),
      Number(parts.month) - 1,
      Number(parts.day),
      Number(parts.hour === "24" ? 0 : parts.hour),
      Number(parts.minute),
      Number(parts.second)
    );
    return new Date(utcGuess - (asUtc - utcGuess));
  } catch {
    return new Date(year, month - 1, day, hour, minute, second);
  }
}

export function parseIcsDate(value, parameters = "") {
  if (!value) return null;
  if (/^\d{8}$/.test(value)) {
    const year = Number(value.slice(0, 4));
    const month = Number(value.slice(4, 6));
    const day = Number(value.slice(6, 8));
    return { date: new Date(Date.UTC(year, month - 1, day)), allDay: true };
  }
  const match = value.match(/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})(Z?)$/);
  if (!match) return null;
  const [, year, month, day, hour, minute, second, utc] = match;
  const timeZone = parameters.match(/(?:^|;)TZID="?([^";]+)"?/i)?.[1];
  const date = utc
    ? new Date(`${year}-${month}-${day}T${hour}:${minute}:${second}Z`)
    : timeZone
      ? zonedDateToUtc(Number(year), Number(month), Number(day), Number(hour), Number(minute), Number(second), timeZone)
      : new Date(Number(year), Number(month) - 1, Number(day), Number(hour), Number(minute), Number(second));
  return { date, allDay: parameters.includes("VALUE=DATE") };
}

export function parseIcs(text, source) {
  const lines = unfoldIcs(text);
  const events = [];
  let current = null;
  for (const line of lines) {
    if (line === "BEGIN:VEVENT") current = {};
    if (!current) continue;
    if (line === "END:VEVENT") {
      const start = parseIcsDate(current.dtstart?.value, current.dtstart?.parameters);
      const end =
        parseIcsDate(current.dtend?.value, current.dtend?.parameters) ||
        (start ? { date: new Date(start.date.getTime() + (start.allDay ? 86400000 : 3600000)), allDay: start.allDay } : null);
      if (start && end && current.summary) {
        events.push({
          id: `${source.name}-${current.uid || `${start.date.toISOString()}-${current.summary}`}`,
          title: unescapeIcs(current.summary),
          start: start.date.toISOString(),
          end: end.date.toISOString(),
          allDay: start.allDay,
          calendar: source.name,
          colour: source.colour || "#3867d6",
          location: unescapeIcs(current.location || ""),
        });
      }
      current = null;
      continue;
    }
    const separator = line.indexOf(":");
    if (separator < 0) continue;
    const left = line.slice(0, separator);
    const value = line.slice(separator + 1);
    const [key, ...parameters] = left.split(";");
    const entry = { value, parameters: parameters.join(";") };
    if (key === "DTSTART" || key === "DTEND") current[key.toLowerCase()] = entry;
    else current[key.toLowerCase()] = unescapeIcs(value);
  }
  return events;
}

export function dedupeAndSortEvents(events) {
  const seen = new Map();
  for (const item of events) {
    const startMs = Date.parse(item.start);
    const endMs = Date.parse(item.end);
    const normTitle = String(item.title || "").trim().toLowerCase().replace(/\s+/g, " ");
    const key = `${normTitle}|${Number.isFinite(startMs) ? startMs : item.start}|${Number.isFinite(endMs) ? endMs : item.end}|${Boolean(item.allDay)}`;
    const existing = seen.get(key);
    if (!existing) {
      seen.set(key, item);
    } else {
      const existingLoc = String(existing.location || "").trim();
      const candidateLoc = String(item.location || "").trim();
      if (candidateLoc.length > existingLoc.length) {
        seen.set(key, item);
      }
    }
  }
  return [...seen.values()].sort((a, b) => {
    const startDiff = Date.parse(a.start) - Date.parse(b.start);
    if (startDiff !== 0) return startDiff;
    const endDiff = Date.parse(a.end) - Date.parse(b.end);
    if (endDiff !== 0) return endDiff;
    return String(a.title || "").localeCompare(String(b.title || ""));
  });
}
