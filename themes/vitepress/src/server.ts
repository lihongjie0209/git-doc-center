import type {
  ThemeContext,
  GitRef,
} from "../../../packages/theme-sdk/src/index.js";
import type { Collection, ThemeData } from "./types.js";
import { renderMarkdown } from "./markdown.js";
import { Page } from "./page.js";
export async function load(
  request: { path: string; url: string },
  context: ThemeContext,
) {
  const url = new URL(request.url, "http://localhost");
  const kind = url.searchParams.get("kind");
  const name = url.searchParams.get("ref");
  const selected: GitRef | undefined =
    name && (kind === "branch" || kind === "tag") ? { kind, name } : undefined;
  const collections = await Promise.all(
    context.repositories.list().map(async (repository) => {
      const client = context.repositories.get(repository.id);
      const exists = selected
        ? (await client.refs(selected.kind as "branch" | "tag")).some(
            (ref) => ref.name === selected.name,
          )
        : false;
      const snapshot = await client.snapshot(exists ? selected : undefined);
      const files = await snapshot.listDirectory();
      if (!files.some((file) => file.name === "site.json")) return null;
      const manifest =
        await snapshot.readJson<Omit<Collection, "id" | "commitSha">>(
          "site.json",
        );
      return { ...manifest, id: repository.id, commitSha: snapshot.commitSha };
    }),
  );
  const available = collections.filter(
    (collection): collection is Collection => collection !== null,
  );
  const route = request.path.replace(/\/$/, "") || "/";
  const all = available.flatMap((collection) =>
    collection.groups.flatMap((group) =>
      group.items.map((entry) => ({ ...entry, repositoryId: collection.id })),
    ),
  );
  const entryIndex = all.findIndex((entry) => entry.route === route);
  const entry = all[entryIndex];
  if (!available.length)
    return {
      status: 404,
      title: context.site.title,
      data: {
        title: context.site.title,
        basePath: context.site.basePath,
        route,
        collections: [],
        refs: [],
        ref: { kind: "branch", name: "main" },
        home: true,
        notFound: true,
      },
    };
  const repository = context.repositories.get(
    entry?.repositoryId ?? available[0].id,
  );
  const data: ThemeData = {
    title: context.site.title,
    basePath: context.site.basePath,
    route,
    collections: available,
    refs: [
      ...(await repository.refs("branch")),
      ...(await repository.refs("tag")),
    ] as GitRef[],
    ref: selected ?? {
      kind: "branch",
      name: context.repositories
        .list()
        .find((repo) => repo.id === (entry?.repositoryId ?? available[0].id))!
        .defaultRef,
    },
    home: route === "/",
    notFound: route !== "/" && !entry,
  };
  if (entry) {
    const snapshot = await repository.snapshot(selected);
    const [source, metadata] = await Promise.all([
      snapshot.readText(entry.path),
      snapshot.getFileMetadata(entry.path),
    ]);
    data.document = {
      ...renderMarkdown(source),
      repositoryId: entry.repositoryId,
      path: entry.path,
      commitSha: snapshot.commitSha,
      metadata,
      previous: all[entryIndex - 1],
      next: all[entryIndex + 1],
    };
  }
  return {
    data,
    lang: "zh-CN",
    title: data.document
      ? `${data.document.title} | ${context.site.title}`
      : context.site.title,
    status: data.notFound ? 404 : 200,
  };
}
export default { load, Page };
