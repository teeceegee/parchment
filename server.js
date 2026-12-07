import http from "node:http";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { createRequestHandler } from "./src/router.js";
import { getAirspaceTelemetry, startAirspaceBackgroundPoller, stopAirspaceBackgroundPoller } from "./src/services/airspace.js";
import { configuredCalendars, refreshCalendarSources } from "./src/services/calendar.js";
import { getDrivingTimes } from "./src/services/driving.js";
import { getHomeControls } from "./src/services/homeControls.js";
import { getCommuteTransit } from "./src/services/transit.js";
import { getVehiclesTelemetry } from "./src/services/vehicles.js";

const root = fileURLToPath(new URL(".", import.meta.url));
const publicDir = join(root, "public");
const port = Number(process.env.PORT || 8080);
const host = process.env.HOST || "0.0.0.0";

const server = http.createServer(createRequestHandler({ publicDir }));
server.requestTimeout = 30_000;
server.headersTimeout = 10_000;

function shutdown(signal) {
  console.log(`Received ${signal}, shutting down Parchment…`);
  stopAirspaceBackgroundPoller();
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(1), 5000).unref();
}

process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("SIGINT", () => shutdown("SIGINT"));

server.listen(port, host, () => {
  console.log(`Parchment listening on http://${host}:${port}`);
  if (configuredCalendars.length) refreshCalendarSources();
  startAirspaceBackgroundPoller(60_000);
  // Warm upstream caches in the background so first client load is instant
  Promise.allSettled([
    getAirspaceTelemetry({ includeTimetable: false }),
    getCommuteTransit(),
    getDrivingTimes(),
    getHomeControls(),
    getVehiclesTelemetry(),
  ]).catch(() => {});
});
