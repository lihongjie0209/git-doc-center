import { createHash } from "node:crypto";
import { mkdir, writeFile, rename } from "node:fs/promises";
import { join } from "node:path";
import {
  parseWorkspace,
  type BootstrapConfig,
  type WorkspaceConfig,
} from "./config.js";
import { StateStore } from "./state.js";
import { Repository, RepositoryRegistry } from "./git.js";
import { ThemeManager, type ThemeArtifact } from "./themes.js";
import { RenderPool } from "./render-pool.js";
import { createResourceServices } from "./resource-services.js";
export interface Release {
  id: string;
  config: WorkspaceConfig;
  themeVersions: Record<string, string>;
  repositories: RepositoryRegistry;
  themes: Map<string, ThemeArtifact>;
  runtimes: Map<string, RenderPool>;
  resources: ReturnType<typeof createResourceServices>;
  leases: number;
  retired: boolean;
}
export class Platform {
  current?: Release;
  readonly artifacts = new Map<string, ThemeArtifact>();
  readonly repositoryArchives = new Map<string, Repository>();
  lastError?: string;
  private queue = Promise.resolve();
  private refreshing?: Promise<boolean>;
  private timer?: NodeJS.Timeout;
  private manager: ThemeManager;
  private state?: StateStore;
  private closed = false;
  private history: Array<{
    config: WorkspaceConfig;
    refs: Record<string, Record<string, string>>;
    themeVersions: Record<string, string>;
  }> = [];
  constructor(
    readonly bootstrap: BootstrapConfig,
    readonly root: string,
  ) {
    this.manager = new ThemeManager(
      join(root, "themes"),
      bootstrap.npmUserConfig,
    );
  }
  private enqueue<T>(task: () => Promise<T>): Promise<T> {
    const next = this.queue.then(task);
    this.queue = next.then(
      () => {},
      () => {},
    );
    return next;
  }
  async start() {
    await mkdir(this.root, { recursive: true });
    this.state = new StateStore(join(this.root, "state.sqlite"));
    await this.apply(this.bootstrap.defaults);
    if (this.bootstrap.remote) {
      await this.refresh();
    }
    this.timer = setInterval(() => {
      void this.refresh();
    }, this.bootstrap.remote?.intervalMs ?? this.bootstrap.syncIntervalMs);
    this.timer.unref();
  }
  apply(config: WorkspaceConfig) {
    return this.enqueue(() => this.prepare(config));
  }
  releases() {
    return this.state?.list() ?? [];
  }
  private async prepare(
    config: WorkspaceConfig,
    pinnedRefs?: Record<string, Record<string, string>>,
    remember = true,
    pinnedThemeVersions?: Record<string, string>,
  ) {
    if (this.closed) throw new Error("Platform closed");
    const themes = new Map<string, ThemeArtifact>();
    const runtimes = new Map<string, RenderPool>();
    try {
      for (const settings of Object.values(config.npmRegistries ?? {})) {
        if (
          settings.credentialRef &&
          !this.bootstrap.credentials[settings.credentialRef]
        )
          throw new Error(`Missing credential: ${settings.credentialRef}`);
      }
      const entries = new Map<string, Repository>();
      for (const [id, settings] of Object.entries(config.repositories)) {
        if (
          settings.credentialRef &&
          !this.bootstrap.credentials[settings.credentialRef]
        )
          throw new Error(`Missing credential: ${settings.credentialRef}`);
        const repo = new Repository(
          id,
          settings,
          join(this.root, "git"),
          this.bootstrap.credentials[settings.credentialRef ?? ""],
        );
        if (pinnedRefs) repo.frozenRefs = pinnedRefs[id];
        else {
          await repo.sync();
          await repo.freezeRefs();
        }
        await repo.snapshot();
        entries.set(id, repo);
      }
      const repositories = new RepositoryRegistry(entries);
      // Resolve moving selectors before the no-op check: tag changes need no Git/config edit.
      const themeVersions: Record<string, string> = {};
      const resolutions = new Map<string, Promise<string>>();
      for (const [siteId, site] of Object.entries(config.sites)) {
        if (pinnedThemeVersions) {
          const version = pinnedThemeVersions[siteId];
          if (!version)
            throw new Error(`Missing pinned theme version: ${siteId}`);
          themeVersions[siteId] = version;
        } else {
          const key = JSON.stringify(site.theme);
          if (!resolutions.has(key))
            resolutions.set(key, this.manager.resolveVersion(site.theme));
          themeVersions[siteId] = await resolutions.get(key)!;
        }
      }
      const id = createHash("sha256")
        .update(
          JSON.stringify({
            config,
            themeVersions,
            refs: [...entries.values()].map((repo) => repo.frozenRefs),
          }),
        )
        .digest("hex");
      if (this.current?.id === id) {
        this.lastError = undefined;
        return this.current;
      }
      const resources = createResourceServices(
        config,
        this.bootstrap.credentials,
        this.root,
      );
      for (const [id, site] of Object.entries(config.sites)) {
        const artifact = await this.manager.install({
          ...site.theme,
          version: themeVersions[id],
        });
        themes.set(id, artifact);
        if (!runtimes.has(artifact.id))
          runtimes.set(
            artifact.id,
            new RenderPool(
              artifact,
              this.bootstrap.rendering?.workers,
              this.bootstrap.rendering?.maxQueued,
              this.bootstrap.rendering?.timeoutMs,
              resources.call,
            ),
          );
        for (const binding of site.bindings ?? [
          { domain: "localhost", basePath: site.basePath },
        ]) {
          await runtimes
            .get(artifact.id)!
            .warm(id, config, repositories, "/", binding.basePath, artifact, {
              hostname: binding.domain,
              basePath: binding.basePath,
            });
        }
      }
      const release: Release = {
        id,
        config,
        themeVersions,
        repositories,
        themes,
        runtimes,
        resources,
        leases: 0,
        retired: false,
      };
      await mkdir(this.root, { recursive: true });
      await writeFile(
        join(this.root, "last-good.json.tmp"),
        JSON.stringify({
          id,
          config,
          themeVersions,
          refs: Object.fromEntries(
            [...entries].map(([key, repo]) => [key, repo.frozenRefs]),
          ),
        }),
      );
      await rename(
        join(this.root, "last-good.json.tmp"),
        join(this.root, "last-good.json"),
      );
      this.state?.record(id, config, themeVersions);
      const old = this.current;
      if (old && remember) {
        this.history.push({
          config: old.config,
          themeVersions: { ...old.themeVersions },
          refs: Object.fromEntries(
            [...old.repositories.entries].map(([key, repo]) => [
              key,
              repo.frozenRefs!,
            ]),
          ),
        });
        if (this.history.length > 20) this.history.shift();
      }
      for (const repo of entries.values())
        this.repositoryArchives.set(repo.sourceKey, repo);
      for (const artifact of themes.values())
        this.artifacts.set(artifact.id, artifact);
      this.current = release;
      this.lastError = undefined;
      if (old) {
        old.retired = true;
        this.collect(old);
      }
      return release;
    } catch (error) {
      for (const runtime of runtimes.values()) runtime.close();
      throw error;
    }
  }
  refresh(): Promise<boolean> {
    if (this.refreshing) return this.refreshing;
    const operation = this.enqueue(async () => {
      try {
        let config = this.current!.config;
        const remote = this.bootstrap.remote;
        if (remote) {
          if (
            remote.credentialRef &&
            !this.bootstrap.credentials[remote.credentialRef]
          )
            throw new Error("Missing remote credential");
          const repository = new Repository(
            "config",
            { url: remote.url, defaultRef: remote.ref, provider: "github" },
            join(this.root, "config-git"),
            this.bootstrap.credentials[remote.credentialRef ?? ""],
          );
          await repository.sync();
          config = parseWorkspace(
            await (await repository.snapshot()).readText(remote.path),
          );
        }
        await this.prepare(config);
        return true;
      } catch (error) {
        this.lastError =
          error instanceof Error ? error.message : "Update failed";
        return false;
      }
    });
    this.refreshing = operation;
    void operation.finally(() => {
      if (this.refreshing === operation) this.refreshing = undefined;
    });
    return operation;
  }
  async rollback() {
    return this.enqueue(async () => {
      const previous = this.history.at(-1);
      if (!previous) throw new Error("No previous release");
      const result = await this.prepare(
        previous.config,
        previous.refs,
        false,
        previous.themeVersions,
      );
      this.history.pop();
      return result;
    });
  }
  acquire() {
    const release = this.current;
    if (!release) throw new Error("Platform not started");
    release.leases++;
    let returned = false;
    return {
      release,
      dispose: () => {
        if (!returned) {
          returned = true;
          release.leases--;
          this.collect(release);
        }
      },
    };
  }
  private collect(release: Release) {
    if (release.retired && release.leases === 0)
      for (const runtime of release.runtimes.values()) runtime.close();
  }
  async close() {
    if (this.closed) return;
    clearInterval(this.timer);
    await this.queue;
    this.closed = true;
    this.state?.close();
    if (this.current) {
      this.current.retired = true;
      this.collect(this.current);
    }
  }
}
