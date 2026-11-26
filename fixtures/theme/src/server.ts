import { Page } from "./page.js";
export default {
  async load(request: { path: string; hostname?: string }, context: any) {
    if (request.path === "/redirect")
      return { redirect: context.site.basePath, data: null };
    const documents = await Promise.all(
      context.repositories.list().map(async ({ id }: { id: string }) => {
        const snapshot = await context.repositories.get(id).snapshot();
        return {
          id,
          text: await snapshot.readText("README.md"),
          edit: (await snapshot.getFileMetadata("README.md")).links.edit,
        };
      }),
    );
    const demo = context.site.options?.resourceDemo;
    const resources = demo
      ? {
          releases: await context.repositories
            .get(demo.repositoryId)
            .releases.list(),
          detail: await context.repositories
            .get(demo.repositoryId)
            .releases.get(demo.tag),
          packageText: await context.npm
            .get(demo.registryId)
            .readText(demo.packageName, "1.0.0", "package.json"),
          demo,
        }
      : undefined;
    return {
      title: context.site.title,
      data: {
        title: context.site.title,
        documents,
        basePath: context.site.basePath,
        hostname: request.hostname,
        resources,
      },
    };
  },
  Page,
};
