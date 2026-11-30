import { createApp } from "./app.js";
import { createMemoryStore, createRedisStore } from "./store.js";

const port = Number(process.env.PORT ?? 8080);
const version = process.env.APP_VERSION ?? "dev";
const store = process.env.REDIS_URL ? createRedisStore(process.env.REDIS_URL) : createMemoryStore();

const server = createApp(store, { version }).listen(port, () => {
  console.log(JSON.stringify({ level: "info", msg: "api listening", port, version, store: process.env.REDIS_URL ? "redis" : "memory" }));
});

// Graceful shutdown: Kubernetes sends SIGTERM, then waits terminationGracePeriodSeconds.
// Stop accepting new connections, finish in-flight requests, close Redis.
let shuttingDown = false;
for (const signal of ["SIGTERM", "SIGINT"]) {
  process.on(signal, () => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(JSON.stringify({ level: "info", msg: "shutting down", signal }));
    server.close(async () => {
      await store.close();
      process.exit(0);
    });
    setTimeout(() => process.exit(1), 20_000).unref();
  });
}
