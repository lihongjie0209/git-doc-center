import { useEffect, useRef, useState, type ReactNode } from "react";
import { createClient } from "../../../packages/theme-sdk/src/client.js";
import {
  HighlightedText,
  highlightDocument,
  searchSnippet,
} from "../../shared/highlight.js";
import type { ThemeData, SearchHit } from "./types.js";

function Icon({ name, size = 20 }: { name: string; size?: number }) {
  const paths: Record<string, ReactNode> = {
    search: (
      <>
        <circle cx="10.5" cy="10.5" r="6.5" />
        <path d="m16 16 4 4" />
      </>
    ),
    sun: (
      <>
        <circle cx="12" cy="12" r="4" />
        <path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5" />
      </>
    ),
    moon: <path d="M20.5 14A9 9 0 0 1 10 3.5 9 9 0 1 0 20.5 14Z" />,
    chevron: <path d="m8 10 4 4 4-4" />,
    book: (
      <>
        <path d="M12 5v15M3 4c3-1 6 0 9 2 3-2 6-3 9-2v15c-3-1-6 0-9 2-3-2-6-3-9-2Z" />
      </>
    ),
    git: (
      <>
        <circle cx="7" cy="5" r="2" />
        <circle cx="7" cy="19" r="2" />
        <circle cx="18" cy="6" r="2" />
        <path d="M7 7v10m11-9c0 6-11 3-11 9" />
      </>
    ),
    code: (
      <>
        <path d="m8 6-6 6 6 6m8-12 6 6-6 6M14 3l-4 18" />
      </>
    ),
    layers: (
      <>
        <path d="m12 3 10 6-10 6L2 9Z" />
        <path d="m2 13 10 6 10-6M2 17l10 6 10-6" />
      </>
    ),
    globe: (
      <>
        <circle cx="12" cy="12" r="9" />
        <ellipse cx="12" cy="12" rx="4" ry="9" />
        <path d="M3 12h18" />
      </>
    ),
    check: <path d="m5 12 4 4 10-10" />,
    copy: (
      <>
        <rect x="8" y="8" width="12" height="13" rx="2" />
        <path d="M16 8V3H3v13h5" />
      </>
    ),
    external: (
      <>
        <path d="M13 3h8v8m0-8L10 14M10 3H3v18h18v-7" />
      </>
    ),
    edit: (
      <>
        <path d="m15 4 5 5M4 16 16 4l4 4L8 20H4Z" />
      </>
    ),
    menu: <path d="M4 6h16M4 12h16M4 18h16" />,
    close: <path d="m6 6 12 12M6 18 18 6" />,
  };
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {paths[name] ?? paths.book}
    </svg>
  );
}
function Brand() {
  return (
    <span className="brand-mark" aria-hidden="true">
      <svg viewBox="0 0 32 36" fill="none">
        <path d="m16 2 14 8v16l-14 8L2 26V10Z" fill="url(#brand)" />
        <path d="m9 12 7 4 7-4v12l-7 4-7-4Z" fill="white" fillOpacity=".9" />
        <path d="M16 16v12" stroke="#6b68e9" strokeWidth="1.4" />
        <defs>
          <linearGradient id="brand" x1="2" y1="2" x2="30" y2="34">
            <stop stopColor="#38bdf8" />
            <stop offset="1" stopColor="#8b5cf6" />
          </linearGradient>
        </defs>
      </svg>
    </span>
  );
}
function pageUrl(data: ThemeData, path: string) {
  const root = data.basePath === "/" ? "" : data.basePath;
  const query =
    data.ref.kind === "branch" && data.ref.name === "main"
      ? ""
      : `?${new URLSearchParams({ kind: data.ref.kind, ref: data.ref.name })}`;
  return `${root}${path}${query}`;
}

function SearchDialog({ data, close }: { data: ThemeData; close(): void }) {
  const [query, setQuery] = useState("");
  const [hits, setHits] = useState<Array<SearchHit & { repositoryId: string }>>(
    [],
  );
  const [status, setStatus] = useState("输入关键词，搜索所有仓库的文档正文");
  const input = useRef<HTMLInputElement>(null);
  const dialog = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const previous = document.activeElement as HTMLElement;
    input.current?.focus();
    return () => previous?.focus();
  }, []);
  useEffect(() => {
    const controller = new AbortController();
    if (query.trim().length < 2) {
      setHits([]);
      setStatus("请输入至少 2 个字符");
      return;
    }
    setStatus("正在搜索当前版本…");
    const timer = setTimeout(async () => {
      try {
        const results = await Promise.all(
          data.collections.map(async (collection) => {
            const result = await createClient()
              .repositories.get(collection.id)
              .search({
                query: query.trim(),
                commit: collection.commitSha,
                signal: controller.signal,
              });
            return result.map((hit) => ({
              ...hit,
              repositoryId: collection.id,
            }));
          }),
        );
        if (!controller.signal.aborted) {
          const all = results.flat().slice(0, 20);
          setHits(all);
          setStatus(
            all.length
              ? `找到 ${all.length} 条正文匹配 · ${data.ref.name}`
              : "没有找到匹配的内容，试试其他关键词",
          );
        }
      } catch {
        if (!controller.signal.aborted) {
          setHits([]);
          setStatus("搜索暂时不可用，请稍后重试");
        }
      }
    }, 220);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [query, data]);
  function resultUrl(hit: SearchHit & { repositoryId: string }) {
    const collection = data.collections.find(
      (item) => item.id === hit.repositoryId,
    )!;
    const entry = collection.groups
      .flatMap((group) => group.items)
      .find((item) => item.path === hit.path);
    if (!entry) return undefined;
    const url = new URL(pageUrl(data, entry.route), "http://localhost");
    url.searchParams.set("q", query.trim());
    return `${url.pathname}${url.search}`;
  }
  return (
    <div
      className="search-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) close();
      }}
    >
      <div
        className="search-dialog"
        role="dialog"
        aria-modal="true"
        aria-label="搜索文档"
        ref={dialog}
        onKeyDown={(event) => {
          if (event.key === "Escape") close();
          if (event.key === "Tab") {
            const items = dialog.current!.querySelectorAll<HTMLElement>(
              "input,button,a[href]",
            );
            const first = items[0];
            const last = items[items.length - 1];
            if (event.shiftKey && document.activeElement === first) {
              event.preventDefault();
              last.focus();
            } else if (!event.shiftKey && document.activeElement === last) {
              event.preventDefault();
              first.focus();
            }
          }
        }}
      >
        <div className="search-input-row">
          <Icon name="search" />
          <input
            ref={input}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="搜索文档正文…"
            aria-label="搜索关键词"
          />
          <button className="esc" onClick={close}>
            ESC
          </button>
        </div>
        <div className="search-status" role="status">
          {status}
        </div>
        <div className="search-results">
          {hits
            .filter((hit) => resultUrl(hit))
            .map((hit, index) => (
              <a
                href={resultUrl(hit)}
                key={`${hit.repositoryId}:${hit.path}:${hit.line}:${index}`}
              >
                <Icon name="book" />
                <span>
                  <strong>
                    <HighlightedText
                      terms={query.trim()}
                      text={
                        data.collections
                          .find(
                            (collection) => collection.id === hit.repositoryId,
                          )!
                          .groups.flatMap((group) => group.items)
                          .find((entry) => entry.path === hit.path)?.text ??
                        hit.path
                      }
                    />
                  </strong>
                  <small>
                    <HighlightedText
                      text={searchSnippet(hit.text, query.trim())}
                      terms={query.trim()}
                    />
                  </small>
                  <em>
                    {hit.repositoryId} · 第 {hit.line} 行
                  </em>
                </span>
              </a>
            ))}
        </div>
        <div className="search-footer">
          <span>
            搜索范围：{data.ref.name} · {data.collections.length} 个仓库
          </span>
          <span>
            <kbd>esc</kbd> 关闭
          </span>
        </div>
      </div>
    </div>
  );
}

export function Page({
  data: initial,
}: {
  data: ThemeData;
  options?: Record<string, unknown>;
}) {
  const [data, setData] = useState(initial);
  const [searchQuery, setSearchQuery] = useState("");
  useEffect(() => {
    setSearchQuery(
      new URLSearchParams(window.location.search).get("q")?.slice(0, 120) ?? "",
    );
  }, []);
  const [dark, setDark] = useState(false);
  const [search, setSearch] = useState(false);
  const [menu, setMenu] = useState(false);
  const [versionStatus, setVersionStatus] = useState("");
  const [activeHeading, setActiveHeading] = useState("");
  const [copyStatus, setCopyStatus] = useState("");
  useEffect(() => {
    let value = false;
    try {
      value = localStorage.getItem("gitpress-appearance") === "dark";
    } catch {}
    setDark(value);
    document.documentElement.dataset.appearance = value ? "dark" : "light";
  }, []);
  useEffect(() => {
    const handle = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setSearch((value) => !value);
      }
    };
    window.addEventListener("keydown", handle);
    return () => window.removeEventListener("keydown", handle);
  }, []);
  useEffect(() => {
    if (!data.document) return;
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries)
          if (entry.isIntersecting) setActiveHeading(entry.target.id);
      },
      { rootMargin: "-80px 0px -65% 0px" },
    );
    document
      .querySelectorAll(".markdown h2,.markdown h3")
      .forEach((node) => observer.observe(node));
    return () => observer.disconnect();
  }, [data.document?.html]);
  function toggleAppearance() {
    const value = !dark;
    setDark(value);
    document.documentElement.dataset.appearance = value ? "dark" : "light";
    try {
      localStorage.setItem("gitpress-appearance", value ? "dark" : "light");
    } catch {}
  }
  async function changeVersion(value: string) {
    const [kind, ...parts] = value.split(":");
    const name = parts.join(":");
    if (data.home || !data.document) {
      window.location.assign(
        `${data.basePath === "/" ? "" : data.basePath}${data.route}?${new URLSearchParams({ kind, ref: name })}`,
      );
      return;
    }
    setVersionStatus("正在加载版本…");
    try {
      const ref = { kind: kind as "branch" | "tag", name };
      const repository = createClient().repositories.get(
        data.document.repositoryId,
      );
      const [snapshot, { renderMarkdown }] = await Promise.all([
        repository.snapshot(ref),
        import("./markdown.js"),
      ]);
      const [source, metadata, snapshots] = await Promise.all([
        snapshot.readText(data.document.path),
        snapshot.getFileMetadata(data.document.path),
        Promise.all(
          data.collections.map(async (collection) => {
            const repo = createClient().repositories.get(collection.id);
            const refs = await repo.refs(ref.kind);
            return repo.snapshot(
              refs.some((item) => item.name === ref.name) ? ref : undefined,
            );
          }),
        ),
      ]);
      setData({
        ...data,
        ref,
        collections: data.collections.map((collection, index) => ({
          ...collection,
          commitSha: snapshots[index].commitSha,
        })),
        document: {
          ...data.document,
          ...renderMarkdown(source),
          metadata,
          commitSha: snapshot.commitSha,
        },
      });
      const url = new URL(window.location.href);
      url.searchParams.set("kind", kind);
      url.searchParams.set("ref", name);
      history.replaceState(null, "", url);
      setVersionStatus(`已切换到 ${name}`);
    } catch {
      setVersionStatus("该版本没有当前文档，请选择其他版本");
    }
  }
  const doc = data.document;
  useEffect(() => {
    const root = document.querySelector<HTMLElement>(".markdown");
    if (!root || !searchQuery) return;
    const highlighted = highlightDocument(root, searchQuery);
    const frame = requestAnimationFrame(() =>
      highlighted.first?.scrollIntoView({ block: "center" }),
    );
    return () => {
      cancelAnimationFrame(frame);
      highlighted.clear();
    };
  }, [doc?.html, searchQuery]);
  async function copyCode(event: React.MouseEvent) {
    const target = event.target as HTMLElement;
    const anchor = target.closest<HTMLAnchorElement>(".markdown a[href]");
    if (anchor && anchor.getAttribute("href")?.startsWith("/")) {
      event.preventDefault();
      const url = new URL(anchor.href);
      window.location.assign(pageUrl(data, url.pathname) + url.hash);
      return;
    }
    const button = target.closest<HTMLButtonElement>("[data-copy]");
    if (!button) return;
    const code = button.parentElement?.querySelector("code")?.textContent ?? "";
    try {
      await navigator.clipboard.writeText(code);
      setCopyStatus("代码已复制");
      button.textContent = "已复制";
      setTimeout(() => {
        button.textContent = "复制";
      }, 1600);
    } catch {
      setCopyStatus("无法访问剪贴板，请手动选择代码");
    }
  }
  useEffect(() => {
    document.querySelectorAll(".markdown pre").forEach((pre) => {
      if (pre.querySelector("button")) return;
      const button = document.createElement("button");
      button.className = "copy-code";
      button.dataset.copy = "true";
      button.textContent = "复制";
      button.setAttribute("aria-label", "复制代码");
      pre.appendChild(button);
    });
  }, [doc?.html]);
  return (
    <>
      <a className="skip-link" href="#main-content">
        跳到正文
      </a>
      <header className="header">
        <div className="header-brand">
          <a href={pageUrl(data, "/")} className="brand">
            <Brand />
            <span>GitPress</span>
            <span className="brand-divider" />
            <span className="brand-caption">文档中心</span>
          </a>
        </div>
        <button className="search-trigger" onClick={() => setSearch(true)}>
          <Icon name="search" size={17} />
          <span>搜索文档</span>
          <kbd>⌘ K</kbd>
        </button>
        <nav className="top-nav" aria-label="主导航">
          <a
            className={data.route.startsWith("/guide") ? "active" : ""}
            href={pageUrl(data, "/guide/getting-started")}
          >
            指南
          </a>
          <a
            className={data.route.startsWith("/api") ? "active" : ""}
            href={pageUrl(data, "/api/overview")}
          >
            API 参考
          </a>
          <a href={pageUrl(data, "/guide/theme-development")}>主题开发</a>
          <a href="/openapi">OpenAPI 演示</a>
        </nav>
        <div className="header-actions">
          <label className="version-select">
            <span className="sr-only">文档版本</span>
            <select
              aria-label="文档版本"
              value={`${data.ref.kind}:${data.ref.name}`}
              onChange={(event) => {
                void changeVersion(event.target.value);
              }}
            >
              {data.refs.map((ref) => (
                <option
                  key={`${ref.kind}:${ref.name}`}
                  value={`${ref.kind}:${ref.name}`}
                >
                  {ref.name}
                </option>
              ))}
            </select>
            <Icon name="chevron" size={15} />
          </label>
          <span className="action-divider" />
          <button
            className="appearance"
            onClick={toggleAppearance}
            aria-label={dark ? "切换浅色模式" : "切换深色模式"}
            aria-pressed={dark}
          >
            <Icon name={dark ? "moon" : "sun"} size={16} />
          </button>
          <a
            className="source-link"
            href="http://127.0.0.1:13000/gitpress-demo/guide"
            aria-label="查看 Git 仓库"
          >
            <Icon name="git" />
          </a>
          <button
            className="mobile-menu"
            onClick={() => setMenu(!menu)}
            aria-label="切换目录"
            aria-expanded={menu}
          >
            <Icon name={menu ? "close" : "menu"} />
          </button>
        </div>
      </header>
      <div className="mobile-bar">
        <button onClick={() => setMenu(!menu)}>
          <Icon name="menu" size={16} />
          文档目录
        </button>
        <span>GitPress / {doc?.title ?? "首页"}</span>
      </div>
      {search && <SearchDialog data={data} close={() => setSearch(false)} />}
      {data.home ? (
        <main id="main-content" className="home">
          <section className="home-hero">
            <div>
              <div className="release-label">
                <span className="release-pill">全新发布</span>为团队知识而构建
              </div>
              <h1>
                <span>知识有序，</span>
                <br />
                协作无界。
              </h1>
              <p>
                让散落在 Git 仓库中的知识，
                <br />
                成为团队触手可及的文档体验。
              </p>
              <div className="hero-actions">
                <a
                  className="primary-button"
                  href={pageUrl(data, "/guide/getting-started")}
                >
                  开始阅读
                </a>
                <a
                  className="secondary-button"
                  href={pageUrl(data, "/guide/architecture")}
                >
                  了解架构
                </a>
              </div>
              <div className="hero-meta">
                <span>
                  <Icon name="check" size={15} />
                  Git 原生
                </span>
                <span>
                  <Icon name="check" size={15} />
                  React SSR
                </span>
                <span>
                  <Icon name="check" size={15} />
                  主题自由扩展
                </span>
              </div>
            </div>
            <div className="hero-art" aria-hidden="true">
              <div className="orbit orbit-a" />
              <div className="orbit orbit-b" />
              <div className="art-window">
                <div className="art-window-bar">
                  <i />
                  <i />
                  <i />
                  <span>your-team / knowledge</span>
                </div>
                <div className="art-window-body">
                  <div className="art-nav">
                    <b />
                    <b />
                    <b />
                    <b />
                  </div>
                  <div className="art-content">
                    <div className="art-logo">
                      <Brand />
                    </div>
                    <strong>Write. Connect. Share.</strong>
                    <span>好的文档，让想法走得更远。</span>
                    <div className="art-lines">
                      <i />
                      <i />
                      <i />
                    </div>
                    <div className="art-badges">
                      <b>Markdown</b>
                      <b>JSON</b>
                      <b>YAML</b>
                    </div>
                  </div>
                </div>
              </div>
              <div className="float-label label-git">
                <Icon name="git" size={17} />
                每一次提交，都有迹可循
              </div>
              <div className="float-label label-theme">
                <span>✦</span>你的内容，你的主题
              </div>
            </div>
          </section>
          <div className="home-section-label">更专注于内容，而不是工具</div>
          <section className="features">
            {[
              {
                icon: "git",
                title: "内容在 Git，知识有版本",
                description:
                  "继续使用熟悉的工作流。分支、标签、审阅和提交历史，与你的文档自然连接。",
              },
              {
                icon: "layers",
                title: "多个仓库，一个知识入口",
                description:
                  "自由组织产品指南、API 参考和团队手册。让信息之间的连接，比边界更多。",
              },
              {
                icon: "code",
                title: "为你的团队定制体验",
                description:
                  "用 React 开发独立主题。布局、内容解析和交互，都由你决定。",
              },
            ].map((feature) => (
              <div className="feature" key={feature.title}>
                <span className={`feature-icon ${feature.icon}`}>
                  <Icon name={feature.icon} size={23} />
                </span>
                <h2>{feature.title}</h2>
                <p>{feature.description}</p>
              </div>
            ))}
          </section>
          <section className="repository-section">
            <div>
              <span className="eyebrow">CONNECTED KNOWLEDGE</span>
              <h2>从这里，找到你需要的答案。</h2>
              <p>统一入口，独立维护。每一份文档都有自己的归属。</p>
            </div>
            <div className="repository-cards">
              {data.collections.map((collection) => (
                <a
                  key={collection.id}
                  href={pageUrl(data, collection.groups[0].items[0].route)}
                >
                  <Icon name="book" size={22} />
                  <span>
                    <strong>{collection.title}</strong>
                    <small>{collection.description}</small>
                  </span>
                  <span className="repo-count">
                    {collection.groups.flatMap((group) => group.items).length}{" "}
                    篇文档
                  </span>
                </a>
              ))}
            </div>
          </section>
          <footer className="home-footer">
            <span>GitPress · 为知识创造连接</span>
            <span>Powered by React & Git Doc Center</span>
          </footer>
        </main>
      ) : (
        <>
          {menu && (
            <button
              className="sidebar-scrim"
              aria-label="关闭目录"
              onClick={() => setMenu(false)}
            />
          )}
          <aside
            className={`sidebar ${menu ? "is-open" : ""}`}
            aria-label="文档目录"
          >
            <div className="sidebar-workspace">
              <span className="workspace-icon">
                <Icon name="book" />
              </span>
              <div>
                <strong>团队知识库</strong>
                <small>{data.collections.length} 个已连接仓库</small>
              </div>
            </div>
            {data.collections.map((collection) => (
              <div key={collection.id} className="sidebar-collection">
                {collection.groups.map((group) => (
                  <section className="sidebar-group" key={group.text}>
                    <h2>
                      {group.text}
                      <Icon name="chevron" size={14} />
                    </h2>
                    {group.items.map((entry) => (
                      <a
                        className={entry.route === data.route ? "selected" : ""}
                        href={pageUrl(data, entry.route)}
                        key={entry.route}
                        aria-current={
                          entry.route === data.route ? "page" : undefined
                        }
                      >
                        {entry.text}
                        {entry.route === "/guide/getting-started" && (
                          <span className="small-badge">入门</span>
                        )}
                      </a>
                    ))}
                  </section>
                ))}
              </div>
            ))}
            <div className="sidebar-bottom">
              <Icon name="git" size={16} />
              <span>内容随 Git 更新</span>
              <span className="sidebar-version">v0.1</span>
            </div>
          </aside>
          <div className="document-layout">
            <main id="main-content" className="document-main">
              {data.notFound || !doc ? (
                <div className="not-found">
                  <span>404</span>
                  <h1>这份文档还未抵达这里</h1>
                  <p>试试其他版本，或回到文档首页继续探索。</p>
                  <a className="primary-button" href={pageUrl(data, "/")}>
                    返回首页
                  </a>
                </div>
              ) : (
                <>
                  {searchQuery && (
                    <div className="search-context">
                      搜索关键词：
                      <HighlightedText text={searchQuery} terms={searchQuery} />
                      <button
                        onClick={() => {
                          setSearchQuery("");
                          const url = new URL(window.location.href);
                          url.searchParams.delete("q");
                          history.replaceState(null, "", url);
                        }}
                      >
                        清除高亮
                      </button>
                    </div>
                  )}
                  <div className="breadcrumbs">
                    <Icon name="book" size={14} />
                    <span>
                      {
                        data.collections.find(
                          (collection) => collection.id === doc.repositoryId,
                        )?.title
                      }
                    </span>
                    <span className="breadcrumb-divider">/</span>
                    <span>{doc.title}</span>
                  </div>
                  <div className="document-eyebrow">
                    {data.route.startsWith("/api")
                      ? "API REFERENCE"
                      : "GETTING STARTED"}
                  </div>
                  <div
                    className="markdown"
                    onClick={copyCode}
                    dangerouslySetInnerHTML={{ __html: doc.html }}
                  />
                  <div className="edit-row">
                    <a
                      href={doc.metadata.links.edit ?? doc.metadata.links.view}
                      target="_blank"
                      rel="noreferrer"
                    >
                      <Icon name="edit" size={15} />在 Git 上编辑此页
                    </a>
                    <span>
                      更新于 {doc.metadata.lastCommit.committedAt.slice(0, 10)}
                    </span>
                  </div>
                  <div className="page-pagination">
                    {doc.previous ? (
                      <a href={pageUrl(data, doc.previous.route)}>
                        <small>上一篇</small>
                        <strong>{doc.previous.text}</strong>
                      </a>
                    ) : (
                      <span />
                    )}
                    {doc.next && (
                      <a href={pageUrl(data, doc.next.route)} className="next">
                        <small>下一篇</small>
                        <strong>{doc.next.text}</strong>
                      </a>
                    )}
                  </div>
                  <div className="document-footer">
                    <Brand />
                    <span>让知识沉淀，让协作发生。</span>
                    <span>GitPress</span>
                  </div>
                </>
              )}
            </main>
            <aside className="outline" aria-label="本页目录">
              <div className="outline-content">
                <h2>本页内容</h2>
                {doc?.headings.map((heading) => (
                  <a
                    key={heading.id}
                    href={`#${heading.id}`}
                    className={`${heading.level === 3 ? "nested" : ""} ${activeHeading === heading.id ? "active" : ""}`}
                  >
                    {heading.text}
                  </a>
                ))}
              </div>
              <div className="outline-note">
                <span className="note-icon">✦</span>
                <strong>让文档成为团队的默契</strong>
                <p>每一次记录，都是下一次高效协作的开始。</p>
                <a href={pageUrl(data, "/guide/contributing")}>参与文档共建</a>
              </div>
              <div className="source-info">
                <Icon name="git" size={14} />
                <span>
                  {doc?.repositoryId} · {data.ref.name}
                </span>
              </div>
            </aside>
          </div>
        </>
      )}
      <div className="sr-only" role="status">
        {versionStatus || copyStatus}
      </div>
    </>
  );
}
