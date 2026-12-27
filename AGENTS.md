# AGENTS.md

本仓库是基于 Astro 5、TypeScript 和 Tailwind CSS 4 的个人技术博客。Markdown 文章由 Content Collections 管理，构建结果为静态站点，生产环境由宿主机 Nginx 提供服务。

## 开发与验证

使用 Node.js 22.x 和 npm，与 GitHub Actions 保持一致。首次安装依赖运行 `npm ci`。

| 命令 | 用途 |
| --- | --- |
| `npm run dev` | 启动开发服务器，默认地址为 `http://localhost:4321` |
| `npx astro check` | 检查 Astro、TypeScript 和内容类型 |
| `npm run build` | 生成生产站点到 `dist/` |
| `npm run preview` | 预览已有的生产构建 |
| `npm run verify` | 运行导入、搜索和仓库统计测试，执行类型检查、生产构建及产物校验 |
| `npm run verify:e2e` | 使用 Playwright 和无头 Chromium 验证当前 `dist/` 的浏览器交互 |
| `npm run verify:deploy` | 在临时目录模拟打包、发布和失败回滚，不连接生产服务器 |
| `npm run import -- "path/to/article.md"` | 导入 Obsidian 笔记及本地图片 |

提交前运行 `npm run verify`。它依次执行 `scripts/test-import-post.cjs`、Node.js 内置测试（GitHub 统计与发布判断、搜索匹配与正文提取）、`astro check`、`astro build` 和 `scripts/verify-build.cjs`。浏览器测试和部署模拟是独立命令。

- 修改页面交互、样式或浏览器测试时，先构建最新的 `dist/`，再运行 `npm run verify:e2e`。刚通过 `npm run verify` 时可直接复用其产物。
- 修改部署逻辑或工作流时另运行 `npm run verify:deploy`。Windows 下可用 `BASH_PATH` 指定 Git Bash 的 `bash.exe`。测试会运行实际 Bash 脚本，模拟提权和 HTTPS 响应。

### Playwright

首次使用或升级 Playwright 后运行 `npx playwright install --only-shell chromium`。Linux 上需要系统依赖时加 `--with-deps`。`playwright.config.ts` 自动启动和关闭 `http://127.0.0.1:4322` 的 Astro 预览，不复用已有服务。运行前确认该端口空闲。

| 测试文件 | 覆盖场景 |
| --- | --- |
| `tests/e2e/search.spec.ts` | 正文按需加载、高亮、标签筛选、排序、分页、链接恢复、失败重试 |
| `tests/e2e/fonts.spec.ts` | 搜索输入与结果标题分别按需启用 400 和 600 字重的中文字体回退 |
| `tests/e2e/reading.spec.ts` | 主题持久化与跨标签页同步、桌面目录跳转和滚动高亮、移动端触摸与键盘操作 |
| `tests/e2e/code-blocks.spec.ts` | 短代码和长代码的折叠行为、完整源码复制、剪贴板拒绝写入提示 |

可用 `npm run verify:e2e -- search.spec.ts` 单独运行一组测试。失败时用 `npx playwright show-trace <文件路径>` 查看 `test-results/` 下对应的 `trace.zip`。复制测试在页面内模拟剪贴板，保留系统剪贴板内容。

## 代码导航

以下路径相对于 `src/`。

| 功能 | 入口与约定 |
| --- | --- |
| 全局布局 | `layouts/BaseLayout.astro` 负责导航、SEO、主题和 GitHub 统计展示。默认深色，主题保存在 `localStorage` 的 `theme` 键，通过 `storage` 事件跨标签页同步 |
| 文章顺序与分页 | `lib/posts.ts` 按日期降序、同日按 slug 升序排列。`lib/pagination.ts` 定义每页篇数（当前为 6）及分页规则 |
| 首页与标签 | `pages/index.astro`、`pages/page/[page].astro`、`pages/tags/[tag]/[...page].astro` 共用 `components/PostCollection.astro`，支持卡片与列表切换。`pages/tags/index.astro` 按文章数降序展示标签 |
| 卡片与导航 | `components/PostCard.astro` 和 `components/Pagination.astro` 供静态列表及客户端搜索共用。`components/PostArt.astro` 按标题选择装饰图标 |
| 文章详情 | `pages/posts/[...slug].astro` 渲染标题、正文、阅读时间和 `components/PrevNext.astro`。本地图片放在 `assets/images/`，由 Astro 优化并生成响应式尺寸 |
| 文章目录 | `components/TableOfContents.astro` 收集二、三级标题，桌面端按文章记住折叠状态，移动端使用浮动目录。入场动画结束或取消时重新测量标题位置，避免滚动高亮错位 |
| 其他静态页面和资源 | `pages/404.astro`、`pages/robots.txt.ts`、`pages/og-image.png.ts` 和 `pages/site-state.json.ts`。站点地图由 `@astrojs/sitemap` 生成 |

### 搜索

- `pages/search.astro` 首屏按年份展示第一页文章，并提供卡片模板。`scripts/archive-search.ts` 管理输入、分页、浏览器历史和结果渲染。分享链接使用 `q`、`tag`、`sort`、`page`。
- `pages/search.json.ts` 生成元数据索引。首次有有效关键词时才请求 `pages/search-body.json.ts` 生成的正文索引。请求失败后仍可搜索标题、标签和摘要，并可手动重试。
- `lib/search-body.ts` 从 Markdown 提取正文和示例代码，跳过 Mermaid 代码块。`lib/search.ts` 负责查询解析、相关度排序、命中片段和高亮范围。

### Markdown 渲染

`astro.config.mjs` 配置 Shiki（`github-dark`、`wrap: true`）、`remark-math`、`rehype-katex`、`rehype-slug` 和自定义 Mermaid 插件。

- `scripts/code-blocks.ts` 为 Shiki 代码块添加复制按钮。超过 30 行的代码块默认折叠，复制时保留全部内容。
- 数学公式使用 `$...$` 或 `$$...$$`，文章详情按需引入 KaTeX 样式。
- Mermaid 围栏代码块转换为 `<pre class="mermaid">`。含图表的文章按需加载本地 Mermaid，并在主题切换时重绘。

## 样式与资源预算

Tailwind CSS 4 通过 `astro.config.mjs` 的 `@tailwindcss/vite` 插件接入。`BaseLayout.astro` 引入 `src/styles/global.css`。该入口先导入 Tailwind 和下列模块，再注册 `@tailwindcss/typography`，并保留全局滚动条和 KaTeX 颜色覆盖。

| 文件（按导入顺序） | 负责内容 |
| --- | --- |
| `src/styles/theme.css` | 自托管字体、浅色与深色变量、`@theme inline` 映射 |
| `src/styles/base.css` | 页面宽度、导航、通用标题、标签和入场动画 |
| `src/styles/cards.css` | 文章网格、卡片、列表模式与响应式布局 |
| `src/styles/prose.css` | 正文标题、段落、链接、引用、表格、图片与公式排版 |
| `src/styles/code.css` | Shiki 代码块、复制与折叠按钮、内联代码和 Mermaid 图表 |

`scripts/chinese-fonts.mjs` 在生产构建后按页面用字裁剪 Noto Serif SC 的 400 和 600 字重，通过 `unicode-range` 分片加载。`BaseLayout.astro` 用 `?url` 分别引入两个字重的完整回退 CSS。构建时按页面移除不需要的回退链接，搜索页则将其放入惰性模板，由 `src/scripts/search-fonts.ts` 根据输入和结果按字重启用。保留 `data-cjk-fallback` 标记与系统中文字体优先的缺字回退顺序。Vite 仅输出独立的 WOFF2 分片。

`scripts/verify-build.cjs` 校验路由、旧链接、搜索索引、图片、字体与部署抽查样本。当前预算如下。

| 项目 | 限制 |
| --- | --- |
| CSS 总量 | 原始小于 320 KiB，gzip 后小于 112 KiB |
| 单个中文字体分片 | 小于 64 KiB |
| 每页中文字体子集（计入两种字重） | 首页、标签总览和搜索页各不超过 176 KiB，其他页面各不超过 640 KiB |
| 搜索页 HTML | 小于 48 KiB |

## 文章导入与提交

`src/content/config.ts` 定义 `posts` 集合。`title`、`date`、`description` 必填，`date` 使用 `z.coerce.date()`，`tags` 为可选字符串数组，默认空数组。

```yaml
---
title: 文章标题
date: 2026-05-15
tags: [标签1, 标签2]
description: 文章摘要
---
```

1. 运行 `npm run import -- "<Obsidian笔记路径>"`。可在路径后追加 `--dry-run` 预览计划，显式指定 `--force` 才能覆盖已有文章。
2. 在 `src/content/posts/` 检查文章，补齐 frontmatter，将 slug 中的中文替换为英文，核对图片引用。详情页已用 `title` 渲染一级标题，避免正文重复同名标题。
3. 运行 `npx astro check && npm run build` 验证。也可直接运行包含这两步的 `npm run verify`。
4. **等待用户确认标签和日期。用户确认后再 commit 和 push。**
5. 提交时使用 Bash 的 `<<'EOF'` heredoc 语法，不使用 PowerShell 的 `@'...'@` 写提交消息。

`scripts/import-post.cjs` 从文件名生成 slug，将 `2026-5-14` 规范为 `2026-05-14`，把 `![[image.png]]` 转为指向 `src/assets/images/` 的相对引用。图片文件名包含内容哈希。脚本在写入前检查图片和目标文件，遇到缺图、歧义或冲突时终止。已发布文章若改名，同步更新 `deploy/nginx.conf` 的历史别名，让每个旧 slug 直接指向最终地址。

## 发布与回滚

- `.github/workflows/deploy.yml` 在推送 `main`、手动触发和每日北京时间 03:17 运行，使用 `deploy-production` 并发组。Secrets 为 `SERVER_HOST`、`SERVER_USER`、`SERVER_SSH_KEY`。
- `deploy/plan.mjs` 读取线上 `/site-state.json`，结合 `src/lib/github.ts` 提供的 Star 和 Fork 统计判断是否发布。仅定时任务在内容摘要、年份和统计均未变化时跳过构建与发布。
- CI 依次执行 `npm ci`、`npm run verify`、安装 Chromium、`npm run verify:e2e` 和 `npm run verify:deploy`。`deploy/health-manifest.cjs` 生成关键页面和资源的 SHA-256 清单。已验证的同一份 `dist/` 连同完整文件清单、健康清单、提交号、Nginx 配置和发布脚本打包为 `site.tar.gz`。单独重跑部署任务时复用原构建产物和摘要。
- SCP 上传后核对摘要，再解压并运行 `deploy/release.sh`。服务器通过 `flock` 互斥发布，校验提交号和暂存文件后，原子切换 `/var/www/my-blog/current` 到 `releases/<提交号>.<随机串>/dist`。仅在站点配置或启用链接变化时备份、校验并重载 Nginx。
- 本机 HTTPS 内容校验失败时恢复旧版本和站点配置，并复查恢复结果。成功后保留 `current` 与 `previous` 对应的版本。首次迁移前保留旧服务，安装和权限要求见 `README.md`。

`deploy/nginx.conf` 配置 HTTPS、静态路由、gzip 和安全响应头。`/_astro/*` 缓存 1 年并标记为 `immutable`，`/images/*` 及常见图片缓存 30 天，`/sitemap*`、`/robots*`、`/rss*` 缓存 1 小时。其余响应默认使用 `no-cache`，复用前需要重新验证。
