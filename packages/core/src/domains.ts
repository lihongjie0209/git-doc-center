import { isIP } from "node:net";
import { domainToASCII } from "node:url";
import type { SiteInfo } from "../../theme-sdk/src/index.js";
import type { WorkspaceConfig } from "./config.js";

/** Normalize an exact DNS hostname, rejecting URL and authority syntax. */
export function normalizeDomain(value: string): string {
  if (!value || /[\s/:\\@?#*%\[\]]/.test(value))
    throw new Error("Invalid domain");
  const ascii = domainToASCII(value).toLowerCase().replace(/\.$/, "");
  if (
    !ascii ||
    ascii.length > 253 ||
    ascii
      .split(".")
      .some((label) => !/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label))
  )
    throw new Error("Invalid domain");
  return ascii;
}

/** Read only the direct Host header; forwarded host headers are not trusted. */
export function requestHostname(host: string | undefined): string {
  if (!host) return "";
  const match = /^(\[[^\]]+\]|[^:]+)(?::([0-9]+))?$/.exec(host);
  if (
    !match ||
    (match[2] !== undefined &&
      (Number(match[2]) > 65535 || Number(match[2]) < 1))
  )
    return "";
  try {
    if (match[1].startsWith("[")) {
      const address = match[1].slice(1, -1);
      if (isIP(address) !== 6) return "";
      return new URL(`http://${match[1]}`).hostname.slice(1, -1);
    }
    return normalizeDomain(match[1]);
  } catch {
    return "";
  }
}

type Mount = { siteId: string; basePath: string };
export function resolveMount(
  sites: WorkspaceConfig["sites"],
  hostname: string,
  path: string,
): Mount | undefined {
  const exact: Mount[] = [];
  const defaults: Mount[] = [];
  for (const [siteId, site] of Object.entries(sites)) {
    if (site.bindings) {
      for (const binding of site.bindings) {
        if (binding.domain === hostname)
          exact.push({ siteId, basePath: binding.basePath });
      }
    } else defaults.push({ siteId, basePath: site.basePath });
  }
  const matching = (mounts: Mount[]) =>
    mounts
      .filter(
        ({ basePath }) =>
          basePath === "/" ||
          path === basePath ||
          path.startsWith(`${basePath}/`),
      )
      .sort((a, b) => b.basePath.length - a.basePath.length)[0];
  return matching(exact) ?? matching(defaults);
}

export function resolveSiteInfos(
  sites: WorkspaceConfig["sites"],
  hostname: string,
  active?: Mount,
): SiteInfo[] {
  return Object.entries(sites).map(([id, site]) => ({
    id,
    title: site.title,
    options: site.options,
    ...(site.bindings ? { bindings: site.bindings } : {}),
    basePath:
      active?.siteId === id
        ? active.basePath
        : ((
            site.bindings?.find((binding) => binding.domain === hostname) ??
            site.bindings?.[0]
          )?.basePath ?? site.basePath),
  }));
}
