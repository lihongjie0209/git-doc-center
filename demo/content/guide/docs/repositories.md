# 多仓库管理

让多个团队独立维护，也能在同一入口高效协作。

## 登记内容来源

每个仓库有稳定的 ID。主题使用 ID 访问内容，而不需要知道认证信息或本地镜像路径。

## 跨仓库聚合

```typescript
const repositories = context.repositories.list();
const manifests = await Promise.all(
  repositories.map(async ({ id }) => {
    const snapshot = await context.repositories.get(id).snapshot();
    return snapshot.readJson("site.json");
  }),
);
```

## 独立的版本上下文

不同仓库的版本不必具有相同名称。聚合页面应保存每个仓库对应的 commit，避免用一个字符串假设所有仓库的版本都相同。

## 统一导航

当前演示读取「使用指南」和「开发者参考」两个独立仓库中的 `site.json`，将目录组合到左侧导航。点击 API 参考，读取的就是另一个仓库的内容。
