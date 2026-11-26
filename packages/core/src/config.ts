import { readFile } from "node:fs/promises";
import { parse } from "yaml";
import { z } from "zod";
import { normalizeDomain } from "./domains.js";
import { isThemeVersionSelector, isThemePackageName } from "./theme-version.js";
const basePath = z
  .string()
  .regex(/^\/(?:[^?#\\\s]*)$/)
  .refine(
    (value) => value === "/" || !value.endsWith("/"),
    "basePath must not end in /",
  )
  .refine(
    (value) =>
      !value.startsWith("//") &&
      !value.split("/").some((part) => part === "." || part === ".."),
    "Invalid basePath",
  );
const domain = z.string().transform((value, ctx) => {
  try {
    return normalizeDomain(value);
  } catch {
    ctx.addIssue({ code: "custom", message: "Invalid domain" });
    return z.NEVER;
  }
});
const httpUrl = z
  .string()
  .url()
  .refine((value) => {
    const url = new URL(value);
    return (
      ["https:", "http:"].includes(url.protocol) &&
      !url.username &&
      !url.password &&
      !url.search &&
      !url.hash
    );
  }, "Use an HTTP(S) URL without credentials, query, or fragment");
const repositoryUrl = z
  .string()
  .min(1)
  .refine((value) => {
    if (value.startsWith("/")) return true;
    try {
      const url = new URL(value);
      return (
        ["https:", "http:", "ssh:", "file:"].includes(url.protocol) &&
        (!["https:", "http:"].includes(url.protocol) ||
          (!url.username && !url.password))
      );
    } catch {
      return false;
    }
  }, "Use an absolute path or HTTP(S)/SSH/file URL without embedded HTTP credentials");
const id = z.string().regex(/^[a-zA-Z0-9_-]+$/);
export const workspaceSchema = z
  .object({
    repositories: z.record(
      id,
      z
        .object({
          url: repositoryUrl,
          defaultRef: z.string().default("main"),
          provider: z.enum(["github", "gitlab", "gitea"]).default("github"),
          webUrl: z.string().url().optional(),
          apiUrl: httpUrl.optional(),
          credentialRef: z.string().optional(),
        })
        .strict(),
    ),
    npmRegistries: z
      .record(
        id,
        z
          .object({ url: httpUrl, credentialRef: z.string().optional() })
          .strict(),
      )
      .optional(),
    sites: z.record(
      id,
      z
        .object({
          title: z.string(),
          basePath: basePath.default("/"),
          bindings: z
            .array(z.object({ domain, basePath }).strict())
            .min(1)
            .optional(),
          theme: z
            .object({
              package: z
                .string()
                .regex(/^(?:@[a-z0-9._-]+\/)?[a-z0-9._-]+$/)
                .refine(isThemePackageName, "Invalid theme package name"),
              version: z
                .string()
                .trim()
                .min(1)
                .refine(
                  isThemeVersionSelector,
                  "Use an npm version, dist-tag, or semver range",
                ),
              registry: z.string().url().optional(),
            })
            .strict(),
          options: z.record(z.string(), z.unknown()).default({}),
          cache: z
            .object({ ttlSeconds: z.number().int().min(0).max(3600) })
            .strict()
            .optional(),
        })
        .strict(),
    ),
  })
  .strict()
  .superRefine((config, ctx) => {
    const paths = new Set<string>();
    for (const site of Object.values(config.sites)) {
      for (const binding of site.bindings ?? [
        { domain: "*", basePath: site.basePath },
      ]) {
        const key = JSON.stringify([binding.domain, binding.basePath]);
        if (paths.has(key))
          ctx.addIssue({
            code: "custom",
            message: "Duplicate domain and basePath",
          });
        paths.add(key);
      }
    }
  });
export type WorkspaceConfig = z.infer<typeof workspaceSchema>;
export const bootstrapSchema = z
  .object({
    defaults: workspaceSchema,
    credentials: z
      .record(
        z.string(),
        z.union([
          z.string(),
          z.object({ username: z.string(), password: z.string() }).strict(),
        ]),
      )
      .default({}),
    rendering: z
      .object({
        workers: z.number().int().min(1).max(8).default(2),
        maxQueued: z.number().int().min(0).max(256).default(32),
        timeoutMs: z.number().int().min(100).max(60000).default(10000),
      })
      .strict()
      .optional(),
    npmUserConfig: z.string().optional(),
    webhookToken: z.string().min(16).optional(),
    syncIntervalMs: z.number().int().min(1000).default(60000),
    remote: z
      .object({
        url: repositoryUrl,
        ref: z.string().default("main"),
        path: z.string().default("workspace.yaml"),
        credentialRef: z.string().optional(),
        intervalMs: z.number().int().min(1000).default(60000),
      })
      .strict()
      .optional(),
  })
  .strict();
export type BootstrapConfig = z.infer<typeof bootstrapSchema>;
export function parseWorkspace(text: string): WorkspaceConfig {
  return workspaceSchema.parse(parse(text));
}
export async function readBootstrap(path: string): Promise<BootstrapConfig> {
  return bootstrapSchema.parse(parse(await readFile(path, "utf8")));
}
