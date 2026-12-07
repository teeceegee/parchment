import assert from "node:assert/strict";
import { join } from "node:path";
import test from "node:test";
import { createAsyncCache, LruCache } from "../src/lib/cache.js";
import { dedupeAndSortEvents, parseIcs } from "../src/lib/ics.js";
import { createRequestHandler } from "../src/router.js";
import { handleTileProxy } from "../src/services/tileProxy.js";
import { compassDirection, computeBarometricTendency, weatherCodeLabel } from "../src/services/weather.js";
import { classifyNclMovement, clearAirspaceBoardCache, formatAltitude, haversineNm, mergeNclTimetable, normalizeAeroDataBoxSchedule } from "../src/services/airspace.js";
import { buildLcarsModalFrame } from "../public/js/core/modal.js";
import { buildTngShuttleSvg } from "../public/js/charts/shuttleSvg.js";
import { buildPlaneSvg, pickShipClass } from "../public/js/charts/starshipIcons.js";
import {
  buildLcarsNavRail,
  clearRegisteredScreens,
  closeAllScreens,
  getDemoCycleSteps,
  isAnyRegisteredScreenOpen,
  openScreenById,
  registerScreen,
  switchToScreen,
} from "../public/js/core/screens.js";
import { createFeatureBuffers, normalizeMelFrame } from "../public/js/core/wakewordFeatures.js";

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

test("screens registry orders demo steps, expands multi-instance screens, and respects opt-out", () => {
  clearRegisteredScreens();
  let openState = { a: false, b: false, c: false };
  const closeCalls = [];

  registerScreen({
    id: "zen",
    label: "PROJECT ZEN",
    order: 50,
    open: () => { openState.a = true; },
    close: (imm) => { openState.a = false; closeCalls.push(["zen", imm]); },
    isOpen: () => openState.a,
  });

  registerScreen({
    id: "shuttles",
    label: "SHUTTLES",
    order: 30,
    close: (imm) => { openState.b = false; closeCalls.push(["shuttles", imm]); },
    isOpen: () => openState.b,
    getDemoSteps: () => [
      { key: "shuttle:Poppy", label: "Poppy", open: () => { openState.b = true; } },
      { key: "shuttle:May", label: "May", open: () => { openState.b = true; } },
    ],
  });

  registerScreen({
    id: "weather",
    label: "WEATHER",
    order: 10,
    open: () => { openState.c = true; },
    close: (imm) => { openState.c = false; closeCalls.push(["weather", imm]); },
    isOpen: () => openState.c,
  });

  registerScreen({
    id: "hidden-admin",
    label: "ADMIN",
    order: 5,
    demo: false,
    open: () => {},
    close: () => {},
  });

  const steps = getDemoCycleSteps();
  assert.deepEqual(
    steps.map((s) => s.key),
    ["weather", "shuttle:Poppy", "shuttle:May", "zen", "home"],
  );
  assert.equal(steps[steps.length - 1].isHome, true);

  // Dynamically registering a new screen includes it in subsequent getDemoCycleSteps()
  registerScreen({
    id: "new-deck",
    label: "NEW DECK",
    order: 20,
    open: () => {},
    close: () => {},
  });
  assert.deepEqual(
    getDemoCycleSteps().map((s) => s.key),
    ["weather", "new-deck", "shuttle:Poppy", "shuttle:May", "zen", "home"],
  );

  assert.equal(isAnyRegisteredScreenOpen(), false);
  openState.b = true;
  assert.equal(isAnyRegisteredScreenOpen(), true);
  closeAllScreens(true);
  assert.equal(isAnyRegisteredScreenOpen(), false);
  assert.ok(closeCalls.some(([id, imm]) => id === "shuttles" && imm === true));

  assert.equal(openScreenById("weather"), true);
  assert.equal(openState.c, true);
  closeAllScreens(true);
  assert.equal(openScreenById("shuttles"), true);
  assert.equal(openState.b, true);
  assert.equal(openScreenById("non-existent"), false);

  assert.equal(switchToScreen("weather", { immediate: true }), true);
  assert.equal(openState.c, true);
  assert.equal(openState.b, false);
  assert.equal(switchToScreen("weather"), false); // already open
  closeCalls.length = 0;
  assert.equal(switchToScreen("shuttles"), true);
  assert.ok(closeCalls.some(([id, imm]) => id === "weather" && imm === false));
  assert.equal(switchToScreen("home"), true);
  assert.equal(isAnyRegisteredScreenOpen(), false);

  const railHtml = buildLcarsNavRail("airspace");
  assert.ok(railHtml.includes('data-screen="airspace"'));
  assert.ok(railHtml.includes('class="rail-block rail-nav-btn seg-lilac is-active"'));

  clearRegisteredScreens();
});

test("wakewordFeatures maintains 480-sample overlap and rolling mel/embedding buffers", () => {
  assert.equal(normalizeMelFrame(10), 3);
  const buf = createFeatureBuffers({
    frameSamples: 4,
    overlapSamples: 2,
    melFrames: 4,
    melBins: 2,
    embFrames: 3,
    embDim: 2,
  });

  const w1 = buf.pushRawFrame(new Float32Array([1, 2, 3, 4]));
  assert.deepEqual([...w1], [0, 0, 1, 2, 3, 4]);
  const w2 = buf.pushRawFrame(new Float32Array([5, 6, 7, 8]));
  assert.deepEqual([...w2], [3, 4, 5, 6, 7, 8]);

  assert.equal(buf.pushMelFrames(new Float32Array([0, 10, 20, 30])), false);
  assert.equal(buf.getMelCount(), 2);
  assert.equal(buf.pushMelFrames(new Float32Array([40, 50, 60, 70])), true);
  assert.equal(buf.getMelCount(), 4);
  assert.deepEqual([...buf.melBuffer.slice(0, 4)], [2, 3, 4, 5]);

  assert.equal(buf.pushEmbedding(new Float32Array([1, 2])), false);
  assert.equal(buf.pushEmbedding(new Float32Array([3, 4])), false);
  assert.equal(buf.pushEmbedding(new Float32Array([5, 6])), true);
  assert.equal(buf.pushEmbedding(new Float32Array([7, 8])), true);
  assert.deepEqual([...buf.embBuffer], [3, 4, 5, 6, 7, 8]);

  buf.reset();
  assert.equal(buf.getMelCount(), 0);
  assert.equal(buf.getEmbCount(), 0);
});

test("airspace helpers compute NM distance, altitude labels, and NCL movement classification", () => {
  const dist = haversineNm(55.027203, -1.518937, 55.0375, -1.6917);
  assert.ok(dist > 5 && dist < 8);
  assert.equal(formatAltitude(0, true), "GND");
  assert.equal(formatAltitude(34000, false), "FL340");
  assert.equal(formatAltitude(4200, false), "4,200 ft");

  assert.equal(classifyNclMovement({ destination: { icao: "EGNT" }, origin: { icao: "EHAM" } }), "arrival");
  assert.equal(classifyNclMovement({ origin: { iata: "NCL" }, destination: { iata: "LHR" } }), "departure");
  assert.equal(classifyNclMovement({ distNclNm: 9, altitudeFt: 3200, verticalRateFpm: -750 }), "arrival");
  assert.equal(classifyNclMovement({ distNclNm: 8, altitudeFt: 4500, verticalRateFpm: 1600 }), "departure");
  assert.equal(classifyNclMovement({ origin: { icao: "EHAM" }, destination: { icao: "EGPF" } }), "overflight");
});

test("mergeNclTimetable deduplicates codeshares, matches live ADS-B contacts, and formats delays", () => {
  const nowMs = Date.UTC(2026, 11, 7, 14, 0, 0);
  const nowSec = Math.floor(nowMs / 1000);
  const scheduleData = {
    arrivals: [
      {
        flight_iata: "KL961",
        flight_icao: "KLM62X",
        airline_iata: "KL",
        dep_iata: "AMS",
        arr_iata: "NCL",
        arr_time_ts: nowSec + 600,
        status: "active",
        aircraft_icao: "E75L",
      },
      {
        flight_iata: "AF8234",
        cs_flight_iata: "KL961",
        dep_iata: "AMS",
        arr_iata: "NCL",
        arr_time_ts: nowSec + 600,
        status: "active",
      },
      {
        flight_iata: "BA1332",
        flight_icao: "BAW1332",
        airline_iata: "BA",
        dep_iata: "LHR",
        arr_iata: "NCL",
        arr_time_ts: nowSec + 3600,
        arr_estimated_ts: nowSec + 4800,
        arr_delayed: 20,
        status: "scheduled",
      },
    ],
    departures: [],
  };
  const liveAircraft = [
    {
      hex: "485001",
      callsign: "KLM62X",
      iataFlight: "KL961",
      airline: "KLM Cityhopper",
      type: "E75L",
      movement: "arrival",
      altitudeFt: 3200,
      altitudeText: "3,200 ft",
      distNclNm: 9.5,
      etaMins: 4,
      onGround: false,
    },
  ];

  const merged = mergeNclTimetable(scheduleData, liveAircraft, nowMs);
  assert.equal(merged.arrivals.length, 2);
  assert.equal(merged.arrivals[0].iataFlight, "KL961");
  assert.equal(merged.arrivals[0].live, true);
  assert.equal(merged.arrivals[0].status, "APPROACH");
  assert.equal(merged.arrivals[1].iataFlight, "BA1332");
  assert.equal(merged.arrivals[1].live, false);
  assert.equal(merged.arrivals[1].status, "DELAYED +20M");
});

test("normalizeAeroDataBoxSchedule maps arrivals and departures into mergeNclTimetable format", () => {
  clearAirspaceBoardCache();
  const nowMs = Date.UTC(2026, 11, 7, 15, 0, 0);
  const sample = {
    arrivals: [
      {
        number: "EZY 123",
        callSign: "EZY123",
        status: "Expected",
        airline: { name: "easyJet", iata: "U2" },
        aircraft: { model: "A320", modeS: "406A12" },
        movement: {
          airport: { iata: "BFS", icao: "EGAA" },
          gate: "4",
          scheduledTime: { utc: new Date(nowMs + 1800_000).toISOString() },
          revisedTime: { utc: new Date(nowMs + 2700_000).toISOString() },
        },
      },
    ],
    departures: [
      {
        number: "KL 962",
        callSign: "KLM64X",
        status: "Departed",
        airline: { name: "KLM", iata: "KL" },
        movement: {
          airport: { iata: "AMS", icao: "EHAM" },
          scheduledTime: { utc: new Date(nowMs - 600_000).toISOString() },
        },
      },
    ],
  };

  const normalized = normalizeAeroDataBoxSchedule(sample);
  const merged = mergeNclTimetable(normalized, [], nowMs);
  assert.equal(merged.arrivals.length, 1);
  assert.equal(merged.arrivals[0].iataFlight, "EZY123");
  assert.equal(merged.arrivals[0].status, "DELAYED +15M");
  assert.equal(merged.arrivals[0].gate, "4");
  assert.equal(merged.departures.length, 1);
  assert.equal(merged.departures[0].status, "DEPARTED");
});

test("buildLcarsModalFrame renders shared elbows, clock, rail, and footer", () => {
  const html = buildLcarsModalFrame({
    elbowTop: "MET-06",
    titleHtml: "WEATHER ARRAY",
    closeId: "weather-modal-close",
    activeScreen: "weather",
    bodyHtml: "<p>BODY</p>",
    elbowBottom: "SOL-47",
    footerLabel: "ATMOSPHERIC",
    footerStatus: "ONLINE",
  });
  assert.ok(html.includes('<span class="rail-code">MET-06</span>'));
  assert.ok(html.includes('<button type="button" class="route-map-close" id="weather-modal-close">CLOSE</button>'));
  assert.ok(html.includes('data-screen="weather"'));
  assert.ok(html.includes("js-lcars-clock") || html.includes("modal-clock"));
  assert.ok(html.includes("<p>BODY</p>"));
  assert.ok(html.includes('<span class="rail-code">SOL-47</span>'));
});

test("createRequestHandler serves health, modular CSS with ETag 304, and auto-versioned index.html", async () => {
  const publicDir = join(process.cwd(), "public");
  const handler = createRequestHandler({ publicDir });

  async function invoke(url, headers = {}) {
    let status = 200;
    let resHeaders = {};
    const chunks = [];
    const req = { url, method: "GET", headers: { host: "localhost", ...headers } };
    const res = {
      writeHead(code, hdrs = {}) {
        status = code;
        for (const [k, v] of Object.entries(hdrs)) {
          resHeaders[k.toLowerCase()] = v;
        }
      },
      end(body = "") {
        if (body) chunks.push(Buffer.isBuffer(body) ? body : Buffer.from(String(body)));
      },
    };
    await handler(req, res);
    return { status, headers: resHeaders, body: Buffer.concat(chunks).toString("utf8") };
  }

  const health = await invoke("/api/health");
  assert.equal(health.status, 200);
  assert.equal(JSON.parse(health.body).status, "ok");

  const css1 = await invoke("/styles.css");
  assert.equal(css1.status, 200);
  assert.ok(css1.headers.etag);
  assert.ok(css1.body.includes(".shuttle-modal"));
  assert.ok(css1.body.includes(".airspace-radar-wrap"));

  const css304 = await invoke("/styles.css", { "if-none-match": css1.headers.etag });
  assert.equal(css304.status, 304);

  const index = await invoke("/");
  assert.equal(index.status, 200);
  assert.equal(index.headers["x-content-type-options"], "nosniff");
  assert.equal(index.headers["x-frame-options"], "SAMEORIGIN");
  assert.match(index.body, /href="\/styles\.css\?v=[a-f0-9]{10}"/);
  assert.match(index.body, /src="\/app\.js\?v=[a-f0-9]{10}"/);

  const traversal = await invoke("/..%2Fpackage.json");
  assert.equal(traversal.status, 403);

  // Cross-site POST CSRF guard
  let postStatus = 0;
  await handler(
    {
      url: "/api/home-controls/script",
      method: "POST",
      headers: { host: "localhost", "content-type": "application/json", origin: "https://evil.example" },
      on() {},
    },
    {
      writeHead(code) { postStatus = code; },
      end() {},
    }
  );
  assert.equal(postStatus, 403);
});

test("handleTileProxy rejects out-of-range tile coordinates with 400", async () => {
  let status = 0;
  const handled = await handleTileProxy("/api/airspace-tile/2/99/0.png", {
    writeHead(code) { status = code; },
    end() {},
  });
  assert.equal(handled, true);
  assert.equal(status, 400);
});

test("starshipIcons and shuttleSvg builders render deterministic escaped SVG", () => {
  const shipClass = pickShipClass("400abc");
  assert.ok(["federation", "klingon", "romulan", "vulcan", "cardassian"].includes(shipClass));
  const planeSvg = buildPlaneSvg(90, "arrival", false, "400abc");
  assert.ok(planeSvg.includes(`data-ship="${shipClass}"`));
  assert.ok(planeSvg.includes("rotate(90deg)"));

  const shuttleSvg = buildTngShuttleSvg({ name: "Poppy<1>", registry: "T50-TCG", charging: true });
  assert.ok(shuttleSvg.includes("POPPY&lt;1&gt;"));
  assert.ok(shuttleSvg.includes("is-charging"));
});
