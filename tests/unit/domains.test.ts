import { describe, it, expect } from "vitest";
import {
  normalizeDomain,
  requestHostname,
  resolveMount,
  resolveSiteInfos,
} from "../../packages/core/src/domains.js";
import { workspaceSchema } from "../../packages/core/src/config.js";
const site = (extra = {}) => ({
  title: "Docs",
  theme: { package: "theme", version: "1.0.0" },
  ...extra,
});
const sites = workspaceSchema.parse({
  repositories: {},
  sites: {
    docs: site({
      bindings: [
        { domain: "docs.a.com", basePath: "/" },
        { domain: "www.b.cn", basePath: "/help/docs" },
      ],
    }),
    sub: site({
      bindings: [{ domain: "www.b.cn", basePath: "/help/docs/sub" }],
    }),
    fallback: site({ basePath: "/help" }),
  },
}).sites;
describe("domain mounts", () => {
  it("normalizes exact ASCII and IDNA domains", () => {
    expect(normalizeDomain("DOCS.A.COM.")).toBe("docs.a.com");
    expect(normalizeDomain("例子.中国")).toBe("xn--fsqu00a.xn--fiqs8s");
    for (const bad of [
      "",
      "https://a.com",
      "a.com:80",
      "a.com/x",
      "*.com",
      "a..com",
      "-a.com",
      "a_.com",
      "a.com..",
      "a@b",
      "a%2eb",
      "a b",
      "a".repeat(64) + ".com",
      "a.".repeat(128) + "com",
    ])
      expect(() => normalizeDomain(bad), bad).toThrow();
  });
  it("extracts Host without accepting malformed authorities", () => {
    expect(requestHostname("DOCS.A.COM.:443")).toBe("docs.a.com");
    expect(requestHostname("例子.中国")).toBe("xn--fsqu00a.xn--fiqs8s");
    for (const bad of [
      undefined,
      "",
      "a:0",
      "a:65536",
      "a:bad",
      "a:",
      "[::1",
      "[::1]:bad",
      "[::1]:65536",
      "[not-ip]",
      "[127.0.0.1]",
      "[fe80::1%eth0]",
      "::1",
      "a,b",
      "https://a",
      "a/path",
    ])
      expect(requestHostname(bad)).toBe("");
  });
  it("normalizes bracketed IPv6 Hosts while retaining DNS-only bindings", () => {
    expect(requestHostname("[::1]:3000")).toBe("::1");
    expect(requestHostname("[::1]")).toBe("::1");
    expect(
      requestHostname("[2001:0DB8:0000:0000:0000:0000:0000:0001]:443"),
    ).toBe("2001:db8::1");
    expect(
      resolveMount(sites, requestHostname("[::1]:3000"), "/help/start"),
    ).toEqual({ siteId: "fallback", basePath: "/help" });
    for (const domain of ["[::1]", "::1"]) {
      expect(() => normalizeDomain(domain)).toThrow();
      expect(() =>
        workspaceSchema.parse({
          repositories: {},
          sites: { docs: site({ bindings: [{ domain, basePath: "/" }] }) },
        }),
      ).toThrow();
    }
  });
  it("prefers exact host then longest segment match with legacy fallback", () => {
    expect(resolveMount(sites, "docs.a.com", "/anything")).toEqual({
      siteId: "docs",
      basePath: "/",
    });
    expect(resolveMount(sites, "www.b.cn", "/help/docs/sub/start")).toEqual({
      siteId: "sub",
      basePath: "/help/docs/sub",
    });
    expect(resolveMount(sites, "www.b.cn", "/help/docs/submarine")).toEqual({
      siteId: "docs",
      basePath: "/help/docs",
    });
    expect(resolveMount(sites, "www.b.cn", "/help/docs")).toEqual({
      siteId: "docs",
      basePath: "/help/docs",
    });
    expect(resolveMount(sites, "unknown", "/help/docs")).toEqual({
      siteId: "fallback",
      basePath: "/help",
    });
    expect(resolveMount(sites, "www.b.cn", "/helpful")).toBeUndefined();
    expect(resolveMount(sites, "", "/")).toBeUndefined();
  });
  it("preserves site metadata and selects actual, same-host, then first mount", () => {
    const infos = resolveSiteInfos(sites, "www.b.cn", {
      siteId: "docs",
      basePath: "/actual",
    });
    expect(infos[0]).toEqual({
      id: "docs",
      title: "Docs",
      options: {},
      bindings: sites.docs.bindings,
      basePath: "/actual",
    });
    expect(infos[1].basePath).toBe("/help/docs/sub");
    expect(infos[2].basePath).toBe("/help");
    expect(resolveSiteInfos(sites, "unknown")[0].basePath).toBe("/");
    expect(resolveSiteInfos(sites, "www.b.cn")[0].basePath).toBe("/help/docs");
  });
  it("rejects duplicate normalized host/path pairs but permits different paths", () => {
    expect(() =>
      workspaceSchema.parse({
        repositories: {},
        sites: {
          a: site({
            bindings: [
              { domain: "A.COM.", basePath: "/" },
              { domain: "a.com", basePath: "/" },
            ],
          }),
        },
      }),
    ).toThrow();
    expect(() =>
      workspaceSchema.parse({
        repositories: {},
        sites: {
          a: site({
            bindings: [
              { domain: "a.com", basePath: "/" },
              { domain: "a.com", basePath: "/docs" },
            ],
          }),
        },
      }),
    ).not.toThrow();
  });
});
