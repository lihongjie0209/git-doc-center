import { createClient } from "../../../packages/theme-sdk/src/client.js";
import { createElement as h, useState } from "react";
export function Page({
  data,
}: {
  data: {
    title: string;
    basePath?: string;
    hostname?: string;
    resources?: any;
    documents: { id: string; text: string; edit?: string }[];
  };
}) {
  const [count, setCount] = useState(0);
  const [preview, setPreview] = useState("");
  const [resources, setResources] = useState("");
  async function loadResources() {
    const demo = data.resources.demo;
    const sdk = createClient();
    const release = await sdk.repositories
      .get(demo.repositoryId)
      .releases.get(demo.tag);
    const file = await sdk.npm
      .get(demo.registryId)
      .readText(demo.packageName, "1.0.0", "package.json");
    setResources(`${release.name}:${JSON.parse(file).name}`);
  }
  async function selectVersion(value: string) {
    const snapshot = await createClient()
      .repositories.get(data.documents[0].id)
      .snapshot({ kind: "tag", name: value });
    setPreview(await snapshot.readText("README.md"));
  }
  return h(
    "main",
    null,
    h("h1", null, data.title),
    h("a", { id: "site-home", href: data.basePath }, "Home"),
    h(
      "output",
      { id: "mount-info" },
      `${data.hostname ?? ""}:${data.basePath ?? ""}`,
    ),
    data.resources
      ? h(
          "section",
          null,
          h("pre", { id: "server-resources" }, JSON.stringify(data.resources)),
          h(
            "button",
            {
              id: "load-resources",
              onClick: () => {
                void loadResources();
              },
            },
            "Load resources",
          ),
          h("output", { id: "client-resources" }, resources),
        )
      : null,
    h(
      "select",
      {
        id: "version",
        defaultValue: "",
        onChange: (event: any) => {
          void selectVersion(event.target.value);
        },
      },
      h("option", { value: "" }, "Choose version"),
      h("option", { value: "v1.0.0" }, "v1.0.0"),
    ),
    h("div", { id: "preview" }, preview),
    h(
      "button",
      { onClick: () => setCount(count + 1), id: "counter" },
      `Clicks: ${count}`,
    ),
    ...data.documents.map((document) =>
      h(
        "article",
        { key: document.id },
        h("h2", null, document.id),
        h("pre", null, document.text),
        document.edit ? h("a", { href: document.edit }, "Edit") : null,
      ),
    ),
  );
}
