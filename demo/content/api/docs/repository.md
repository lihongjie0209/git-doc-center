# 仓库与版本

先确定版本，再读取内容。

## 列举分支和 Tag

```typescript
const repository = sdk.repositories.get("guide");
const branches = await repository.refs("branch");
const tags = await repository.refs("tag");
```

## 解析版本快照

```typescript
const snapshot = await repository.snapshot({
  kind: "branch",
  name: "main",
});
console.log(snapshot.commitSha);
```

## 为什么固定 commit

分支可能在请求期间更新。把版本解析为 commit，可以保证正文与搜索结果使用同一份内容，也让缓存键保持稳定。

## 分支和 Tag 同名

用 kind 显式区分 branch 与 tag，避免同名引用带来的歧义。
