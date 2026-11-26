import type { Platform } from "./platform.js";
import { createResourceServices } from "./resource-services.js";
import { createThemeSDK } from "./theme-resources.js";
export { createThemeSDK } from "./theme-resources.js";
/** Application-side SDK. Each call to this factory captures the active configuration and repository snapshot. */
export function createServerSDK(platform: Platform) {
  const release = platform.current;
  if (!release) throw new Error("Platform not started");
  const services =
    release.resources ??
    createResourceServices(
      release.config,
      platform.bootstrap.credentials,
      platform.root,
    );
  return {
    ...createThemeSDK(release.config, release.repositories, services.call),
    sites: {
      list: () =>
        Object.entries(release.config.sites).map(([id, site]) => ({
          id,
          ...site,
        })),
    },
  };
}
