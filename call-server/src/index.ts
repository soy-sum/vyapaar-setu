import { EXOTEL_KEYS, loadEnvFile, missing, SARVAM_KEYS } from "./config.js";
import { consoleLog } from "./log.js";
import { createCallServer } from "./server.js";
import { keepConnectionsOpen } from "./connections.js";

loadEnvFile();
keepConnectionsOpen();
const port = Number(process.env.PORT) || 8080;
const { server } = createCallServer(consoleLog);
server.listen(port, () => {
  consoleLog.info("call-server listening", { port, missingExotel: missing(EXOTEL_KEYS), missingSarvam: missing(SARVAM_KEYS) });
});
