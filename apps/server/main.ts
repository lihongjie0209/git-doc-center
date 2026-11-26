import { resolve } from "node:path";
import {
  readBootstrap,
  Platform,
  createServer,
} from "../../packages/core/src/index.js";
const bootstrap = await readBootstrap(
  resolve(process.env.BOOTSTRAP_CONFIG ?? "bootstrap.yaml"),
);
const platform = new Platform(
  bootstrap,
  resolve(process.env.DATA_DIR ?? ".data"),
);
await platform.start();
const server = createServer(platform);
await server.listen({
  port: Number(process.env.PORT ?? 3000),
  host: "0.0.0.0",
});
for (const signal of ["SIGINT", "SIGTERM"])
  process.on(signal, async () => {
    await server.close();
    await platform.close();
    process.exit(0);
  });
