import { createServer } from "node:http";
import { app } from "./app.js";
import { env } from "./config/env.js";
import { logger } from "./lib/logger.js";

const server = createServer(app);
const shutdownTimeoutMs = 10_000;
let isShuttingDown = false;

server.listen(env.PORT, () => {
  logger.info({ port: env.PORT, environment: env.NODE_ENV }, "Fieldora API listening");
});

function shutdown(signal: NodeJS.Signals): void {
  if (isShuttingDown) {
    return;
  }
  isShuttingDown = true;

  logger.info({ signal }, "Shutting down Fieldora API");
  const timeout = setTimeout(() => {
    logger.error(
      { timeoutMs: shutdownTimeoutMs },
      "Graceful shutdown timed out; closing connections",
    );
    server.closeAllConnections();
    process.exitCode = 1;
  }, shutdownTimeoutMs);
  timeout.unref();

  server.close((error) => {
    if (error) {
      logger.error(
        { errorType: error instanceof Error ? error.name : typeof error },
        "HTTP server shutdown failed",
      );
      process.exitCode = 1;
      return;
    }

    clearTimeout(timeout);
  });
}

process.once("SIGINT", shutdown);
process.once("SIGTERM", shutdown);
