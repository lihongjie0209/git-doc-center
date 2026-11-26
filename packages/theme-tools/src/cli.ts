#!/usr/bin/env -S node --import tsx
import { build } from "vite";
import { resolve, join } from "node:path";
import { writeFile, readdir } from "node:fs/promises";
const root = resolve(process.argv[2] ?? ".");
await build({
  root,
  configFile: false,
  define: { "process.env.NODE_ENV": JSON.stringify("production") },
  build: {
    outDir: "client",
    emptyOutDir: true,
    lib: {
      entry: join(root, "src/client.ts"),
      formats: ["es"],
      fileName: () => "main.js",
    },
  },
});
await build({
  root,
  configFile: false,
  define: { "process.env.NODE_ENV": JSON.stringify("production") },
  build: {
    outDir: "server",
    emptyOutDir: true,
    ssr: join(root, "src/server.ts"),
    rollupOptions: { output: { entryFileNames: "main.mjs" } },
  },
});
await writeFile(
  join(root, "theme.manifest.json"),
  JSON.stringify(
    {
      apiVersion: 1,
      serverEntry: "server/main.mjs",
      clientEntry: "client/main.js",
      styles: (await readdir(join(root, "client")))
        .filter((path) => path.endsWith(".css"))
        .map((path) => `client/${path}`),
    },
    null,
    2,
  ),
);
