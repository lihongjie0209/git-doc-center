import { pathToFileURL } from "node:url";
import { createRequire } from "node:module";
import { renderPage } from "./render.js";
const require = createRequire(process.argv[2]);
const engine = {
  createElement: require("react").createElement,
  renderToString: require("react-dom/server").renderToString,
};
const theme = (await import(pathToFileURL(process.argv[2]).href)).default;
process.on("message", async (message: any) => {
  try {
    process.send!({
      id: message.id,
      result: await renderPage(theme, message, engine),
    });
  } catch (error) {
    process.send!({
      id: message.id,
      error: error instanceof Error ? error.message : "Theme error",
    });
  }
});
