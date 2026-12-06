import assert from "node:assert/strict";
import test from "node:test";
import { createAsyncCache, LruCache } from "../src/lib/cache.js";
import { dedupeAndSortEvents, parseIcs } from "../src/lib/ics.js";
import { compassDirection, computeBarometricTendency, weatherCodeLabel } from "../src/services/weather.js";

test("dedupeAndSortEvents orders chronologically and keeps richer location on duplicates", () => {
  const input = [
    {
      id: "a",
      title: "Safeguarding Training",
      start: "2027-01-04T09:00:00.000Z",
      end: "2027-01-04T11:00:00.000Z",
      allDay: false,
      location: "School",
    },
    {
      id: "b",
      title: "Dental Appointment - Tony",
      start: "2026-12-07T14:00:00.000Z",
      end: "2026-12-07T15:00:00.000Z",
      allDay: false,
      location: "Shiremoor Dental Practice",
    },
    {
      id: "c",
      title: "  Safeguarding   Training ",
      start: "2027-01-04T09:00:00.000Z",
      end: "2027-01-04T11:00:00.000Z",
      allDay: false,
      location: "Burnside Primary School, Northumbrian Road, Cramlington",
    },
  ];
  const out = dedupeAndSortEvents(input);
  assert.equal(out.length, 2);
  assert.equal(out[0].title, "Dental Appointment - Tony");
  assert.equal(out[1].location, "Burnside Primary School, Northumbrian Road, Cramlington");
});

test("parseIcs parses folded VEVENTs and UTC dates", () => {
  const sample = [
    "BEGIN:VCALENDAR",
    "BEGIN:VEVENT",
    "UID:test-1",
    "SUMMARY:Team ",
    " Briefing",
    "DTSTART:20261210T090000Z",
    "DTEND:20261210T100000Z",
    "LOCATION:Room 1",
    "END:VEVENT",
    "END:VCALENDAR",
  ].join("\r\n");
  const events = parseIcs(sample, { name: "Work", colour: "#b04a36" });
  assert.equal(events.length, 1);
  assert.equal(events[0].title, "Team Briefing");
  assert.equal(events[0].start, "2026-12-10T09:00:00.000Z");
});

test("LruCache evicts oldest entry and coalesces concurrent loads", async () => {
  const lru = new LruCache(2);
  lru.set("k1", 1, 5000);
  lru.set("k2", 2, 5000);
  assert.equal(lru.get("k1"), 1); // k1 becomes most recent
  lru.set("k3", 3, 5000); // evicts k2
  assert.equal(lru.get("k2"), undefined);
  assert.equal(lru.get("k1"), 1);
  assert.equal(lru.get("k3"), 3);

  let calls = 0;
  const loader = async () => {
    calls += 1;
    await new Promise((r) => setTimeout(r, 15));
    return "shared";
  };
  const [a, b] = await Promise.all([
    lru.getOrLoad("shared", 5000, loader),
    lru.getOrLoad("shared", 5000, loader),
  ]);
  assert.equal(a, "shared");
  assert.equal(b, "shared");
  assert.equal(calls, 1);
});

test("createAsyncCache coalesces inflight requests and respects invalidation", async () => {
  const cache = createAsyncCache(10000);
  let count = 0;
  const load = async () => ++count;
  const [r1, r2] = await Promise.all([cache.get(load), cache.get(load)]);
  assert.equal(r1, 1);
  assert.equal(r2, 1);
  cache.invalidate();
  const r3 = await cache.get(load);
  assert.equal(r3, 2);
});

test("weather helpers compute compass bearings, codes, and barometric tendency", () => {
  assert.equal(compassDirection(0), "N");
  assert.equal(compassDirection(90), "E");
  assert.equal(compassDirection(270), "W");
  assert.equal(weatherCodeLabel(0), "Clear sky");
  assert.equal(weatherCodeLabel(63), "Rain");

  const rising = computeBarometricTendency({
    requestedDate: "2026-12-10",
    today: "2026-12-06",
    currentPressure: null,
    dayHours: Array.from({ length: 24 }, (_, h) => ({ time: `2026-12-10T${String(h).padStart(2, "0")}:00`, pressure: 1000 + h * 0.5 })),
  });
  assert.equal(rising.pressureTrend, "rising");
  assert.ok(rising.pressureDelta > 1.2);
});
