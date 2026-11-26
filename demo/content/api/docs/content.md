# 内容读取

按文件原样读取，把业务解释交给主题。

## 读取正文与结构化数据

```typescript
const markdown = await snapshot.readText("docs/start.md");
const navigation = await snapshot.readJson("site.json");
const files = await snapshot.listDirectory("docs");
```

## Git 元数据

```typescript
const metadata = await snapshot.getFileMetadata("docs/start.md");
console.log(metadata.lastCommit.message);
console.log(metadata.links.edit);
```

## 图片与下载资源

assetUrl 生成绑定 commit 的资源地址。浏览器可以缓存不可变内容，版本变化时自动使用新地址。

## 目录边界

文件路径相对于仓库根目录。SDK 会拒绝绝对路径和目录穿越，不允许通过内容接口访问宿主文件。
