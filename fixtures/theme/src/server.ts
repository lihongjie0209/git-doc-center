import { Page } from "./page.js";
export default {
  async load(request: { path: string }, context: any) {
    if (request.path === "/redirect") return { redirect: "/", data: null };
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
    return {
      title: context.site.title,
      data: { title: context.site.title, documents },
    };
  },
  Page,
};
