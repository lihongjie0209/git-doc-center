import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { ObjectCache } from "./cache.js";
import { TaskQueue } from "./task-queue.js";
const exec = promisify(execFile);
const cache = new ObjectCache(128, 4 * 1024 * 1024);
const queue = new TaskQueue(4, 32, 3000);
export interface SearchHit {
  path: string;
  line: number;
  text: string;
}
export async function searchSnapshot(
  directory: string,
  commit: string,
  query: string,
): Promise<SearchHit[]> {
  query = query.trim();
  if (query.length < 2 || query.length > 120 || /[\0\r\n]/.test(query))
    throw new Error("Search query must contain 2–120 characters on one line");
  if (!/^[a-f0-9]{40}$/.test(commit)) throw new Error("Invalid commit");
  const key = JSON.stringify([directory, commit, query.toLowerCase()]);
  return JSON.parse(
    await cache.get(key, () =>
      queue.run(async (signal) => {
        let output: string;
        try {
          ({ stdout: output } = await exec(
            "git",
            [
              "grep",
              "-n",
              "-z",
              "-I",
              "-F",
              "-i",
              "--no-color",
              "--threads=2",
              "--max-count=3",
              "-e",
              query,
              commit,
              "--",
              "*.md",
              "*.mdx",
              "*.json",
              "*.yaml",
              "*.yml",
            ],
            {
              cwd: directory,
              signal,
              timeout: 3000,
              maxBuffer: 2 * 1024 * 1024,
            },
          ));
        } catch (error) {
          if ((error as { code?: number }).code === 1) return "[]";
          throw error;
        }
        const hits: SearchHit[] = [];
        const pattern = /([\s\S]*?)\0(\d+)\0([^\n]*)(?:\n|$)/g;
        for (const match of output.matchAll(pattern)) {
          const path = match[1].slice(commit.length + 1);
          const text = match[3];
          const position = text.toLowerCase().indexOf(query.toLowerCase());
          const start = Math.max(0, position - 80);
          hits.push({
            path,
            line: Number(match[2]),
            text: text.slice(start, start + 240),
          });
          if (hits.length === 20) break;
        }
        return JSON.stringify(hits);
      }),
    ),
  );
}
