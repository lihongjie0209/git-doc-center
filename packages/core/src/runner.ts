import { pathToFileURL } from "node:url";
import { createRequire } from "node:module";
import { renderPage } from "./render.js";
import type { ResourceHandler } from "./resource-file.js";
import { createWorkerResources } from "./worker-resources.js";
const resources = createWorkerResources((message, callback) => {
  process.send!(message, callback);
});
const require = createRequire(process.argv[2]);
const engine = {
  createElement: require("react").createElement,
  renderToString: require("react-dom/server").renderToString,
};
const theme = (await import(pathToFileURL(process.argv[2]).href)).default;
process.on("message", async (message: any) => {
  if (resources.accept(message)) return;
  const call: ResourceHandler = (method, args) =>
    resources.call(message.id, method, args);
  try {
    process.send!({
      id: message.id,
      result: await renderPage(theme, message, engine, call),
    });
  } catch (error) {
    process.send!({
      id: message.id,
      error: error instanceof Error ? error.message : "Theme error",
    });
  }
});
