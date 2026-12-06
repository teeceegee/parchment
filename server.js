import http from "node:http";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { createRequestHandler } from "./src/router.js";
import { configuredCalendars, refreshCalendarSources } from "./src/services/calendar.js";

const root = fileURLToPath(new URL(".", import.meta.url));
const publicDir = join(root, "public");
const port = Number(process.env.PORT || 8080);
const host = process.env.HOST || "0.0.0.0";

const server = http.createServer(createRequestHandler({ publicDir }));

server.listen(port, host, () => {
  console.log(`Parchment listening on http://${host}:${port}`);
  if (configuredCalendars.length) refreshCalendarSources();
});
