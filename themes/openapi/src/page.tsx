import { useEffect, useMemo, useState } from "react";
import type { ApiData } from "./types.js";
import type { Value } from "./spec.js";
import { HighlightedText } from "../../shared/highlight.js";
function Code({ value }: { value: unknown }) {
  const text =
    typeof value === "string" ? value : JSON.stringify(value, null, 2);
  const [copied, setCopied] = useState(false);
  return (
    <div className="api-code">
      <button
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(text ?? "");
            setCopied(true);
            setTimeout(() => setCopied(false), 1500);
          } catch {}
        }}
        aria-label="复制示例"
      >
        {copied ? "已复制" : "复制"}
      </button>
      <pre>
        <code>{text}</code>
      </pre>
    </div>
  );
}
function Schema({ rows }: { rows: Value[] }) {
  return rows.length ? (
    <div className="schema-list">
      {rows.map((row, index) => (
        <div className="schema-property" key={`${row.name}:${index}`}>
          <div>
            <code>{row.name}</code>
            <span className="schema-type">
              {Array.isArray(row.type) ? row.type.join(" | ") : row.type}
              {row.format ? ` · ${row.format}` : ""}
            </span>
            {row.required && <span className="required-label">required</span>}
          </div>
          {row.description && <p>{row.description}</p>}
          {row.enum && (
            <div className="enum-values">
              {row.enum.map((value: unknown) => (
                <code key={String(value)}>{JSON.stringify(value)}</code>
              ))}
            </div>
          )}
        </div>
      ))}
    </div>
  ) : (
    <p className="muted">该响应未定义对象属性。</p>
  );
}
export function Page({ data }: { data: ApiData }) {
  const [filter, setFilter] = useState("");
  const [expanded, setExpanded] = useState(new Set([data.selected.tag]));
  const [mobile, setMobile] = useState(false);
  const [responseCode, setResponseCode] = useState(
    data.selected.responses[0]?.code ?? "200",
  );
  const [responseView, setResponseView] = useState("example");
  const [server, setServer] = useState(data.selected.servers[0]);
  const [token, setToken] = useState("");
  const [authorize, setAuthorize] = useState(false);
  const [parameters, setParameters] = useState<Record<string, string>>(
    Object.fromEntries(
      data.selected.parameters.map((parameter) => [
        parameter.name,
        String(parameter.example ?? ""),
      ]),
    ),
  );
  const [requestBody, setRequestBody] = useState(
    JSON.stringify(data.selected.requestBody?.example ?? {}, null, 2),
  );
  const [sending, setSending] = useState(false);
  const [live, setLive] = useState<{
    status: string;
    body: string;
    milliseconds?: number;
  }>();
  const [activeTab, setActiveTab] = useState("curl");
  const groups = useMemo(() => {
    const query = filter.trim().toLowerCase();
    const parts = query.split(/\s+/).filter(Boolean);
    const groups = new Map<string, typeof data.operations>();
    for (const operation of data.operations) {
      const content =
        `${operation.method} ${operation.path} ${operation.summary} ${operation.tag}`.toLowerCase();
      if (parts.some((part) => !content.includes(part))) continue;
      if (!groups.has(operation.tag)) groups.set(operation.tag, []);
      groups.get(operation.tag)!.push(operation);
    }
    return [...groups].sort(([a], [b]) =>
      a === data.selected.tag
        ? -1
        : b === data.selected.tag
          ? 1
          : a.localeCompare(b),
    );
  }, [filter, data.operations, data.selected.tag]);
  useEffect(() => {
    const handle = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setAuthorize(false);
        setMobile(false);
      }
      if ((event.ctrlKey || event.metaKey) && event.key === "k") {
        event.preventDefault();
        document.querySelector<HTMLInputElement>("#api-search")?.focus();
      }
    };
    window.addEventListener("keydown", handle);
    return () => window.removeEventListener("keydown", handle);
  }, []);
  function operationUrl(id: string) {
    return `${data.basePath}?${new URLSearchParams({ operation: id, kind: data.ref.kind, ref: data.ref.name })}`;
  }
  function requestUrl() {
    let path = data.selected.path;
    for (const parameter of data.selected.parameters.filter(
      (item) => item.in === "path",
    ))
      path = path.replace(
        `{${parameter.name}}`,
        encodeURIComponent(parameters[parameter.name] ?? ""),
      );
    const url = new URL(
      `${server.replace(/\/$/, "")}${path}`,
      "http://relative.invalid",
    );
    for (const parameter of data.selected.parameters.filter(
      (item) => item.in === "query",
    ))
      if (parameters[parameter.name])
        url.searchParams.set(parameter.name, parameters[parameter.name]);
    return /^https?:\/\//i.test(server)
      ? url.toString()
      : `${url.pathname}${url.search}`;
  }
  const url = requestUrl();
  const curl = `curl --request ${data.selected.method.toUpperCase()} \\\n  --url '${url}' \\\n  --header 'Accept: application/vnd.github+json'${token ? " \\\n  --header 'Authorization: Bearer YOUR_TOKEN'" : ""}${data.selected.requestBody ? ` \\\n  --header 'Content-Type: application/json' \\\n  --data '${requestBody.replace(/'/g, "'\\''")}'` : ""}`;
  const javascript = `const response = await fetch(${JSON.stringify(url)}, {\n  method: ${JSON.stringify(data.selected.method.toUpperCase())},\n  headers: { Accept: 'application/vnd.github+json'${token ? ", Authorization: 'Bearer YOUR_TOKEN'" : ""}${data.selected.requestBody ? ", 'Content-Type': 'application/json'" : ""} },${data.selected.requestBody ? `\n  body: ${JSON.stringify(requestBody)},` : ""}\n});\nconst data = await response.json();`;
  async function sendRequest() {
    setSending(true);
    setLive(undefined);
    const start = performance.now();
    try {
      const headers: Record<string, string> = {
        Accept: "application/vnd.github+json",
      };
      if (token) headers.Authorization = `Bearer ${token}`;
      for (const parameter of data.selected.parameters.filter(
        (item) => item.in === "header",
      ))
        if (parameters[parameter.name])
          headers[parameter.name] = parameters[parameter.name];
      if (data.selected.requestBody) {
        JSON.parse(requestBody);
        headers["Content-Type"] = "application/json";
      }
      const response = await fetch(url, {
        method: data.selected.method.toUpperCase(),
        headers,
        body:
          data.selected.requestBody &&
          !["get", "head"].includes(data.selected.method)
            ? requestBody
            : undefined,
        signal: AbortSignal.timeout(20000),
      });
      const text = await response.text();
      let formatted = text;
      try {
        formatted = JSON.stringify(JSON.parse(text), null, 2);
      } catch {}
      setLive({
        status: `${response.status} ${response.statusText}`,
        body: formatted.slice(0, 120000),
        milliseconds: Math.round(performance.now() - start),
      });
    } catch (error) {
      setLive({
        status: "请求未完成",
        body: error instanceof Error ? error.message : "Network error",
      });
    } finally {
      setSending(false);
    }
  }
  const response = data.selected.responses.find(
    (item) => item.code === responseCode,
  );
  const selectedTagCount = data.operations.filter(
    (operation) => operation.tag === data.selected.tag,
  ).length;
  return (
    <div className="api-app">
      <a className="api-skip" href="#api-content">
        跳到接口详情
      </a>
      <header className="api-header">
        <a href={data.basePath} className="api-brand">
          <span className="api-brand-icon">{"{ }"}</span>
          <strong>
            GitPress<span>API</span>
          </strong>
          <span className="api-header-caption">开发者中心</span>
        </a>
        <nav>
          <a href="/guide/getting-started">文档指南</a>
          <a className="selected" href={data.basePath}>
            API 参考
          </a>
          <a href="/guide/theme-development">主题开发</a>
        </nav>
        <div className="api-header-right">
          <span className="api-spec-label">OpenAPI {data.openapi}</span>
          <a
            href={data.source?.webUrl ?? data.rawUrl}
            target="_blank"
            rel="noreferrer"
          >
            GitHub 源文件
          </a>
          <button
            onClick={() => setMobile(!mobile)}
            className="api-mobile-toggle"
            aria-label="切换接口目录"
          >
            ☰
          </button>
        </div>
      </header>
      {mobile && (
        <button
          className="api-mobile-backdrop"
          aria-label="关闭接口目录"
          onClick={() => setMobile(false)}
        />
      )}
      <aside className={`api-sidebar ${mobile ? "open" : ""}`}>
        <div className="api-project">
          <span className="api-project-symbol">G</span>
          <div>
            <strong>GitHub REST API</strong>
            <span>官方 OpenAPI 描述</span>
          </div>
        </div>
        <div className="api-search">
          <svg
            width="16"
            height="16"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.7"
          >
            <circle cx="10" cy="10" r="6" />
            <path d="m15 15 5 5" />
          </svg>
          <input
            id="api-search"
            aria-label="搜索接口"
            value={filter}
            onChange={(event) => setFilter(event.target.value)}
            placeholder="搜索接口、路径…"
          />
          <kbd>⌘ K</kbd>
        </div>
        <div className="api-sidebar-label">
          API REFERENCE <span>{data.operations.length}</span>
        </div>
        <div className="api-group-list">
          {groups.map(([tag, operations]) => {
            const open = !!filter || expanded.has(tag);
            return (
              <section className="api-nav-group" key={tag}>
                <button
                  className="api-group-heading"
                  onClick={() =>
                    setExpanded((previous) => {
                      const next = new Set(previous);
                      if (next.has(tag)) next.delete(tag);
                      else next.add(tag);
                      return next;
                    })
                  }
                  aria-expanded={open}
                >
                  <span className={`nav-chevron ${open ? "expanded" : ""}`}>
                    ›
                  </span>
                  <strong>
                    <HighlightedText text={tag} terms={filter.split(/\s+/)} />
                  </strong>
                  <span>{operations.length}</span>
                </button>
                {open &&
                  operations.map((operation) => (
                    <a
                      key={operation.id}
                      href={operationUrl(operation.id)}
                      aria-current={
                        operation.id === data.selected.id ? "page" : undefined
                      }
                      className={`api-nav-operation ${operation.id === data.selected.id ? "active" : ""}`}
                    >
                      <span className={`method-mini ${operation.method}`}>
                        <HighlightedText
                          text={operation.method.toUpperCase()}
                          terms={filter.split(/\s+/)}
                        />
                      </span>
                      <span title={operation.summary}>
                        <span className="api-nav-title">
                          <HighlightedText
                            text={operation.summary}
                            terms={filter.split(/\s+/)}
                          />
                        </span>
                        {filter.trim() && (
                          <code className="api-nav-path">
                            <HighlightedText
                              text={operation.path}
                              terms={filter.split(/\s+/)}
                            />
                          </code>
                        )}
                      </span>
                    </a>
                  ))}
              </section>
            );
          })}
          {groups.length === 0 && <p className="api-empty">没有匹配的接口</p>}
        </div>
        <div className="api-sidebar-footer">
          <span>Git 仓库版本</span>
          <select
            aria-label="OpenAPI 仓库版本"
            value={`${data.ref.kind}:${data.ref.name}`}
            onChange={(event) => {
              const [kind, ...name] = event.target.value.split(":");
              window.location.assign(
                `${data.basePath}?${new URLSearchParams({ operation: data.selected.id, kind, ref: name.join(":") })}`,
              );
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
          <small>commit {data.commit.slice(0, 8)}</small>
        </div>
      </aside>
      <main className="api-main" id="api-content">
        <div className="api-overview">
          <div className="api-eyebrow">GITHUB · REST API REFERENCE</div>
          <div className="api-title-row">
            <h1>{data.title}</h1>
            <span className="api-version">{data.version}</span>
          </div>
          <p className="api-intro">
            从真实的 GitHub OpenAPI
            规范生成。按业务分组浏览接口，查看参数、数据模型与响应示例。
          </p>
          <div className="api-stats">
            <span>
              <b>{data.operations.length.toLocaleString("en-US")}</b> 个接口
            </span>
            <span>
              <b>
                {
                  new Set(data.operations.map((operation) => operation.tag))
                    .size
                }
              </b>{" "}
              个分组
            </span>
            <span>
              <b>{data.schemaCount.toLocaleString("en-US")}</b> 个数据模型
            </span>
            <a href={data.rawUrl}>下载 OpenAPI JSON</a>
          </div>
        </div>
        <div className="api-workspace">
          <div className="api-details">
            <div className="api-breadcrumbs">
              API 参考 <span>/</span> {data.selected.tag} <span>/</span>{" "}
              {data.selected.summary}
            </div>
            {data.notFound ? (
              <section className="api-not-found">
                <h2>未找到指定接口</h2>
                <p>该版本中没有这个 operationId。请从左侧目录选择接口。</p>
              </section>
            ) : (
              <>
                <div className="operation-heading">
                  <span className="api-tag">{data.selected.tag}</span>
                  <span className="operation-count">
                    {selectedTagCount} endpoints
                  </span>
                  <h2>{data.selected.summary}</h2>
                  <div className="operation-route">
                    <span className={`method-badge ${data.selected.method}`}>
                      {data.selected.method.toUpperCase()}
                    </span>
                    <code>{data.selected.path}</code>
                    {data.selected.deprecated && (
                      <span className="deprecated">Deprecated</span>
                    )}
                  </div>
                </div>
                <div
                  className="api-markdown"
                  dangerouslySetInnerHTML={{
                    __html: data.selected.descriptionHtml,
                  }}
                />
                <div className="api-operation-id">
                  operationId <code>{data.selected.id}</code>
                </div>
                <section className="api-section">
                  <div className="api-section-title">
                    <h3>参数</h3>
                    <span>{data.selected.parameters.length} PARAMETERS</span>
                  </div>
                  {data.selected.parameters.length ? (
                    data.selected.parameters.map((parameter, index) => (
                      <div
                        className="api-parameter"
                        key={`${parameter.in}:${parameter.name}:${index}`}
                      >
                        <div className="parameter-name">
                          <code>{parameter.name}</code>
                          {parameter.required && (
                            <span className="required-label">required</span>
                          )}
                          <span className="parameter-in">{parameter.in}</span>
                        </div>
                        <span className="parameter-type">
                          {parameter.schema?.type ?? "string"}
                          {parameter.schema?.format
                            ? ` · ${parameter.schema.format}`
                            : ""}
                        </span>
                        <p>{parameter.description}</p>
                        <input
                          aria-label={`参数 ${parameter.name}`}
                          value={parameters[parameter.name] ?? ""}
                          onChange={(event) =>
                            setParameters({
                              ...parameters,
                              [parameter.name]: event.target.value,
                            })
                          }
                          placeholder={
                            parameter.required ? "必填参数" : "可选参数"
                          }
                        />
                        {parameter.schema?.enum && (
                          <div className="enum-values">
                            {parameter.schema.enum.map((value: unknown) => (
                              <code key={String(value)}>{String(value)}</code>
                            ))}
                          </div>
                        )}
                      </div>
                    ))
                  ) : (
                    <p className="muted">此接口不需要参数。</p>
                  )}
                </section>
                {data.selected.requestBody && (
                  <section className="api-section">
                    <div className="api-section-title">
                      <h3>请求体</h3>
                      <span>application/json</span>
                    </div>
                    <p className="muted">
                      {data.selected.requestBody.description}
                    </p>
                    <Schema rows={data.selected.requestBody.properties} />
                    <textarea
                      className="request-body-input"
                      aria-label="请求体 JSON"
                      value={requestBody}
                      onChange={(event) => setRequestBody(event.target.value)}
                      spellCheck={false}
                    />
                  </section>
                )}
                <section className="api-section">
                  <div className="api-section-title">
                    <h3>响应</h3>
                    <span>{data.selected.responses.length} STATUS CODES</span>
                  </div>
                  <div className="response-tabs">
                    {data.selected.responses.map((item) => (
                      <button
                        key={item.code}
                        className={responseCode === item.code ? "active" : ""}
                        onClick={() => setResponseCode(item.code)}
                      >
                        <span
                          className={
                            item.code.startsWith("2") ? "code-success" : ""
                          }
                        >
                          {item.code}
                        </span>
                      </button>
                    ))}
                  </div>
                  <p className="response-description">
                    {response?.description}
                  </p>
                  <div className="response-view-tabs">
                    <button
                      onClick={() => setResponseView("example")}
                      className={responseView === "example" ? "active" : ""}
                    >
                      Example Value
                    </button>
                    <button
                      onClick={() => setResponseView("schema")}
                      className={responseView === "schema" ? "active" : ""}
                    >
                      Schema
                    </button>
                    <span>application/json</span>
                  </div>
                  {responseView === "example" ? (
                    <Code value={response?.example} />
                  ) : (
                    <Schema rows={response?.properties ?? []} />
                  )}
                </section>
                <div className="api-source-note">
                  规范来源：
                  <a
                    href={data.source?.webUrl}
                    target="_blank"
                    rel="noreferrer"
                  >
                    github/rest-api-description
                  </a>
                  <span>
                    commit{" "}
                    {data.source?.commit?.slice(0, 8) ??
                      data.commit.slice(0, 8)}
                  </span>
                </div>
              </>
            )}
          </div>
          <aside className="api-request-panel">
            <div className="request-panel-sticky">
              <div className="request-panel-heading">
                <h3>请求示例</h3>
                <button
                  className="authorize-button"
                  onClick={() => setAuthorize(true)}
                >
                  {token ? "已设置凭证" : "Authorize"}
                </button>
              </div>
              <label className="server-label">
                SERVER
                <select
                  aria-label="请求服务器"
                  value={server}
                  onChange={(event) => setServer(event.target.value)}
                >
                  {data.selected.servers.map((item) => (
                    <option key={item}>{item}</option>
                  ))}
                </select>
              </label>
              <div className="request-code-tabs">
                <button
                  className={activeTab === "curl" ? "active" : ""}
                  onClick={() => setActiveTab("curl")}
                >
                  cURL
                </button>
                <button
                  className={activeTab === "javascript" ? "active" : ""}
                  onClick={() => setActiveTab("javascript")}
                >
                  JavaScript
                </button>
              </div>
              <Code value={activeTab === "curl" ? curl : javascript} />
              <button
                className="send-request"
                disabled={sending || data.notFound}
                onClick={() => {
                  void sendRequest();
                }}
              >
                {sending ? "请求中…" : "发送请求"}
              </button>
              <p className="try-note">
                请求直接发送到 GitHub。部分接口需要授权，并受 API 速率限制。
              </p>
              {live && (
                <div className="live-response">
                  <div>
                    <strong>{live.status}</strong>
                    {live.milliseconds !== undefined && (
                      <span>{live.milliseconds} ms</span>
                    )}
                  </div>
                  <Code value={live.body} />
                </div>
              )}
              <div className="api-design-note">
                <span>独立主题 · 真实数据</span>
                <h4>规范即文档</h4>
                <p>
                  此页面由 npm 主题读取 Git 仓库中的 OpenAPI
                  文件渲染。平台核心不包含接口文档的呈现逻辑。
                </p>
                <a href="/guide/theme-development">查看主题开发指南</a>
              </div>
            </div>
          </aside>
        </div>
        <footer className="api-footer">
          <span>GitPress · OpenAPI Theme Demo</span>
          <span>React SSR · Git · OpenAPI</span>
        </footer>
      </main>
      {authorize && (
        <div
          className="auth-backdrop"
          onClick={(event) => {
            if (event.target === event.currentTarget) setAuthorize(false);
          }}
        >
          <section
            role="dialog"
            aria-modal="true"
            aria-label="设置 API 凭证"
            className="auth-dialog"
          >
            <h2>API 授权</h2>
            <p>
              凭证只保存在当前页面内存中，直接发送给所选 API 服务器，不写入 Git
              或浏览器存储。
            </p>
            <label>
              Bearer Token
              <input
                type="password"
                autoComplete="off"
                aria-label="Bearer Token"
                value={token}
                onChange={(event) => setToken(event.target.value)}
              />
            </label>
            <div>
              <button
                onClick={() => {
                  setToken("");
                  setAuthorize(false);
                }}
              >
                清除凭证
              </button>
              <button onClick={() => setAuthorize(false)}>完成</button>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
