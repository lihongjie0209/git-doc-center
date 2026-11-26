# 域名与路径挂载

一个站点可以在多个精确域名及路径上提供相同内容。`bindings` 存在时，该站点只使用这些绑定；未配置 `bindings` 的站点继续使用旧 `basePath`，作为所有域名的默认路由。

```yaml
sites:
  docs:
    title: 文档
    theme:
      package: example-theme
      version: 1.0.0
    bindings:
      - domain: docs.a.com
        basePath: /
      - domain: www.b.cn
        basePath: /help/docs
```

`domain` 只填写主机名，支持 Unicode IDNA、小写和尾点归一，不接受协议、端口、路径或通配符。配置会拒绝归一后重复的域名与路径组合；同域名可以挂载多个不同路径。`basePath` 以 `/` 开头，除根路径外不带尾斜杠，也不能包含查询、片段、空白或 `.`、`..` 路径段。

请求直接使用 `Host`，忽略端口并归一主机名；不信任 `X-Forwarded-Host`。代理应保留原始 Host。无效 Host 不匹配域名绑定，但仍可匹配旧默认站点。此功能不负责 DNS、TLS 或代理证书配置。

路由先在精确域名的绑定中选择最长匹配路径，再回退到未配置 bindings 的站点。路径按段匹配：`/help/docs` 接受该路径本身及 `/help/docs/start`，不接受 `/help/docs-other`。未知域名只能访问默认站点，没有匹配则返回 404。

主题收到的 `request.path` 已去除实际挂载前缀，挂载根对应 `/`；`request.url` 保留请求原始路径和查询参数，`request.hostname` 为归一主机名。当前 `context.site.basePath` 为实际匹配挂载路径。`context.sites` 保留全部站点元信息及 bindings，其他站点优先使用同主机名绑定，否则使用首个绑定或旧 basePath。主题生成站点内导航时应使用上下文中的 basePath。

平台资源继续使用根路径：`/_themes/...`、`/_content/...` 和 `/api/...` 不添加站点挂载前缀。反向代理需将这些路径也转发给平台。同一 Host 的多个站点共用平台资源和 API。

HTML 缓存按发布版本、站点 ID、归一主机名、实际挂载路径及完整请求 URL 隔离；只有显式配置缓存 TTL 才启用。不同域名、挂载路径及查询参数不会共享 HTML 缓存。重定向仍由主题返回，其 Location 不会自动改写。

## 核心集成

`domains.ts` 导出 `normalizeDomain`、`requestHostname`、`resolveMount` 和 `resolveSiteInfos`。`registerSitePages(server, platform)` 注册页面 GET 通配路由并管理页面缓存及压缩；共享 server 入口应移除旧页面 handler 后调用一次。运行时 `.render` 最后一个参数接收 `{ hostname, basePath }`，并将实际挂载上下文桥接至主题。

针对性验证：

```sh
npx vitest run tests/unit/domains.test.ts tests/unit/site-pages.test.ts --coverage --coverage.include=packages/core/src/domains.ts --coverage.include=packages/core/src/site-pages.ts
```
