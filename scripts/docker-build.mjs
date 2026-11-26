import { parseArgs } from "node:util";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
const { values } = parseArgs({
  options: {
    tag: {
      type: "string",
      default: process.env.IMAGE_TAG ?? "git-doc-center:local",
    },
    platform: { type: "string" },
    "no-cache": { type: "boolean" },
    "skip-verify": { type: "boolean" },
    help: { type: "boolean" },
  },
});
if (values.help) {
  console.log(
    "npm run docker:build -- [--tag IMAGE:TAG] [--platform linux/amd64] [--no-cache] [--skip-verify]",
  );
  process.exit(0);
}
const root = fileURLToPath(new URL("..", import.meta.url));
function run(command, args) {
  const result = spawnSync(command, args, { cwd: root, stdio: "inherit" });
  if (result.error) throw result.error;
  if (result.status !== 0)
    throw new Error(`${command} failed (${result.status ?? result.signal})`);
}
try {
  run("docker", ["info", "--format", "Docker Engine {{.ServerVersion}}"]);
  const args = ["build", "--file", "Dockerfile", "--tag", values.tag];
  if (values.platform) args.push("--platform", values.platform);
  if (values["no-cache"]) args.push("--no-cache");
  args.push(".");
  run("docker", args);
  if (!values["skip-verify"])
    run(process.execPath, ["scripts/docker-verify.mjs", "--tag", values.tag]);
  console.log(`Image ready: ${values.tag}`);
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
