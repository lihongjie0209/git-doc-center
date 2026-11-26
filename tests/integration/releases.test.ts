import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { ReleaseService } from "../../packages/core/src/releases.js";
const exec = promisify(execFile);
const origin = process.env.GITEA_URL ?? "http://127.0.0.1:13000";
describe("real private Gitea releases", () => {
  it("authenticates list, tag lookup and binary attachment without demo credentials", async () => {
    const username = `release-${randomUUID().slice(0, 8)}`;
    const password = randomUUID();
    await exec("docker", [
      "compose",
      "-f",
      "infra/compose.yaml",
      "exec",
      "-T",
      "--user",
      "git",
      "gitea",
      "gitea",
      "admin",
      "user",
      "create",
      "--username",
      username,
      "--password",
      password,
      "--email",
      `${username}@example.test`,
      "--must-change-password=false",
    ]);
    const headers = {
      Authorization: `Basic ${Buffer.from(`${username}:${password}`).toString("base64")}`,
    };
    const api = async (path: string, init: RequestInit = {}) => {
      const response = await fetch(`${origin}/api/v1${path}`, {
        ...init,
        headers: { ...headers, ...init.headers },
      });
      expect(
        response.ok,
        `${init.method ?? "GET"} ${path}: ${response.status}`,
      ).toBe(true);
      return response;
    };
    try {
      await api("/user/repos", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: "releases",
          private: true,
          auto_init: true,
          default_branch: "main",
        }),
      });
      const release = await (
        await api(`/repos/${username}/releases/releases`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            tag_name: "v1.0.0",
            target_commitish: "main",
            name: "Private release",
            body: "release notes",
          }),
        })
      ).json();
      const bytes = new Uint8Array([0, 255, 128, 13, 10, 0, 42]);
      const form = new FormData();
      form.append("attachment", new Blob([bytes]), "payload.bin");
      const asset = await (
        await api(`/repos/${username}/releases/releases/${release.id}/assets`, {
          method: "POST",
          body: form,
        })
      ).json();
      const config = {
        repositories: {
          private: {
            provider: "gitea" as const,
            url: `${origin}/${username}/releases.git`,
            defaultRef: "main",
            credentialRef: "test",
          },
        },
        sites: {},
      };
      const service = new ReleaseService(config, {
        test: { username, password },
      });
      const page = await service.list("private", { perPage: 1 });
      expect(page.items[0]).toMatchObject({
        id: String(release.id),
        tagName: "v1.0.0",
        name: "Private release",
        body: "release notes",
      });
      const detail = await service.get("private", "v1.0.0");
      expect(detail.assets[0].downloadUrl).toBe(
        `/api/repositories/private/releases/v1.0.0/assets/${asset.id}`,
      );
      const file = await service.download(
        "private",
        "v1.0.0",
        String(asset.id),
      );
      expect(file.bytes).toEqual(Buffer.from(bytes));
      expect(file.filename).toBe("payload.bin");
      const anonymous = new ReleaseService(
        {
          ...config,
          repositories: {
            private: {
              ...config.repositories.private,
              credentialRef: undefined,
            },
          },
        },
        {},
      );
      await expect(anonymous.list("private")).rejects.toMatchObject({
        statusCode: 404,
      });
      const token = await (
        await api(`/users/${username}/tokens`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            name: "release-read",
            scopes: ["read:repository"],
          }),
        })
      ).json();
      const tokenService = new ReleaseService(config, { test: token.sha1 });
      expect((await tokenService.get("private", "v1.0.0")).tagName).toBe(
        "v1.0.0",
      );
      expect(
        (await tokenService.download("private", "v1.0.0", String(asset.id)))
          .bytes,
      ).toEqual(Buffer.from(bytes));
    } finally {
      await fetch(`${origin}/api/v1/repos/${username}/releases`, {
        method: "DELETE",
        headers,
      });
      await exec("docker", [
        "compose",
        "-f",
        "infra/compose.yaml",
        "exec",
        "-T",
        "--user",
        "git",
        "gitea",
        "gitea",
        "admin",
        "user",
        "delete",
        "--username",
        username,
      ]);
    }
  });
});
