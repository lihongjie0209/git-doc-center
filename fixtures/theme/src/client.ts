import "./style.css";
import { createElement } from "react";
import { hydrateRoot } from "react-dom/client";
import { Page } from "./page.js";
const props = JSON.parse(
  document.getElementById("__PAGE_DATA__")!.textContent!,
);
hydrateRoot(document.getElementById("root")!, createElement(Page, props));
