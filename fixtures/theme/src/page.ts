import { createClient } from "../../../packages/theme-sdk/src/client.js";
import { createElement as h, useState } from "react";
export function Page({
  data,
}: {
  data: {
    title: string;
    documents: { id: string; text: string; edit?: string }[];
  };
}) {
  const [count, setCount] = useState(0);
  const [preview, setPreview] = useState("");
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
