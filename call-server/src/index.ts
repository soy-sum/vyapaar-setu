import { EXOTEL_KEYS, loadEnvFile, missing, SARVAM_KEYS } from "./config.js";
import { consoleLog } from "./log.js";
import { createCallServer } from "./server.js";
import { keepConnectionsOpen } from "./connections.js";

loadEnvFile();
// On Render (13 Dec) the public address is the service's own, and never changes: no tunnel.
if (!process.env.PUBLIC_HOST?.trim() && process.env.RENDER_EXTERNAL_HOSTNAME) process.env.PUBLIC_HOST = process.env.RENDER_EXTERNAL_HOSTNAME;
keepConnectionsOpen();
const port = Number(process.env.PORT) || 8080;
const { server, drain, liveCalls } = createCallServer(consoleLog);
server.listen(port, () => {
  consoleLog.info("call-server listening", { port, missingExotel: missing(EXOTEL_KEYS), missingSarvam: missing(SARVAM_KEYS) });
});

// Graceful shutdown (demo safety, 12 Dec): Ctrl-C or SIGTERM stops new calls, waits for live
// calls to end and their records and messages to be saved (up to 10 minutes), then exits.
// A second signal exits at once.
let stopping = false;
for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.on(signal, () => {
    if (stopping) process.exit(1);
    stopping = true;
    consoleLog.info("shutting down: no new calls; waiting for live calls", { liveCalls: liveCalls() });
    // Render stops a service at most 300 s after asking it to; elsewhere up to 10 minutes.
    void drain(process.env.RENDER ? 290_000 : 10 * 60_000).then((clean) => {
      consoleLog.info("shut down", { clean });
      server.close();
      process.exit(clean ? 0 : 1);
    });
  });
}
