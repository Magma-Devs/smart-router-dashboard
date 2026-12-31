import { config } from "../config.js";
import { createShutdown, onStopSignals } from "../shutdown.js";
import { buildConsoleApps } from "./app.js";
import { readConsoleSettings } from "./config.js";

/** `node apps/api/dist/console/main.js`: the console, from the api's image. */
async function main() {
  const shutdown = createShutdown({
    timeoutMs: config.server.shutdownTimeoutMs,
    exit: (code) => process.exit(code),
  });
  onStopSignals(shutdown);

  let apps;
  try {
    apps = await buildConsoleApps();
  } catch (err) {
    console.error(`smart-router console api: ${err instanceof Error ? err.message : String(err)}`);
    process.exit(1);
  }
  const { app, internal } = apps;
  if (!shutdown.attach(app)) return;
  try {
    const { internalPort } = readConsoleSettings();
    await internal.listen({ port: internalPort, host: config.server.host });
    await app.listen({ port: config.server.port, host: config.server.host });
    app.log.info(`smart-router console api on :${config.server.port}, key list on :${internalPort}`);
  } catch (err) {
    if (shutdown.stopping) return;
    app.log.error(err);
    process.exit(1);
  }
}

void main();
