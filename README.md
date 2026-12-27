# Katrina's Blog

[![GitHub](https://img.shields.io/badge/GitHub-Katrina55553/My--Blog-181717?logo=github)](https://github.com/Katrina55553/My-Blog)
[![Blog](https://img.shields.io/badge/Blog-blog.cogod.cn-00adb5?logo=google-chrome)](https://blog.cogod.cn)

基于 [Astro](https://astro.build) 的个人博客，记录技术笔记与算法题解。使用 TypeScript + Tailwind CSS v4，Markdown 文章在构建时生成静态页面，由宿主机 Nginx 直接提供静态文件。

## 特性

- **明暗主题**支持在晨景和夜景之间切换。默认使用深色，浏览器保存主题偏好并在标签页之间同步。
- **阅读排版**：自托管 Fraunces、Newsreader、Noto Serif SC 等字体。生产构建按全站用字裁剪中文字体，保留 400/600 字重，浏览器按 `unicode-range` 加载所需分片。首页、分页和标签详情页可切换卡片与列表视图，浏览器会记住上次选择。
- **内容导航**：首页和标签详情按日期降序排列，每页 6 篇，搜索页按年份归档。标签总览和详情页的入场延迟最多 450 毫秒，系统开启“减少动态效果”时直接显示内容。
- **客户端搜索**：首屏展示 6 篇文章。输入关键词后按需检索正文和示例代码，支持多词组合、短语、标签筛选、命中高亮和排序。搜索条件与页码可通过链接分享。
- **Markdown 增强**：Shiki 代码高亮与一键复制、KaTeX 数学公式、按需加载并随主题切换重绘的 Mermaid 图表。
- **文章阅读**：桌面可折叠目录侧栏、移动端浮动折叠目录与滚动高亮、预计阅读时间、上一篇/下一篇导航。
- **图片优化**：Markdown 本地图片由 Astro 生成优化资源、响应式 `srcset` 和尺寸信息。
- **仓库信息与分享**：构建时获取 GitHub Star/Fork 数量，支持 Open Graph / Twitter Card / JSON-LD / Sitemap / 社交分享 PNG。
- **移动端适配**：响应式排版、纯 CSS 汉堡菜单与主题切换。

## 技术栈

![Astro 5.18.1](https://img.shields.io/badge/Astro-5.18.1-BC52EE?style=flat)
![TypeScript 5.9.3](https://img.shields.io/badge/TypeScript-5.9.3-3178C6?style=flat)
![Tailwind CSS 4.3.0](https://img.shields.io/badge/Tailwind_CSS-4.3.0-06B6D4?style=flat)
![@tailwindcss/typography 0.5.19](https://img.shields.io/badge/Typography-0.5.19-06B6D4?style=flat)

![Markdown](https://img.shields.io/badge/Markdown-%E2%9C%93-000000?style=flat)
![Astro Content Collections](https://img.shields.io/badge/Content_Collections-%E2%9C%93-BC52EE?style=flat)
![Shiki 3.23.0](https://img.shields.io/badge/Shiki-3.23.0-24292E?style=flat)
![KaTeX 0.16.46](https://img.shields.io/badge/KaTeX-0.16.46-008080?style=flat)
![Mermaid 11.12.0](https://img.shields.io/badge/Mermaid-11.12.0-FF3670?style=flat)
![Sharp 0.35.3](https://img.shields.io/badge/Sharp-0.35.3-99CC00?style=flat)

![Nginx](https://img.shields.io/badge/Nginx-%E2%9C%93-009639?style=flat)
![GitHub Actions CI/CD](https://img.shields.io/badge/GitHub_Actions-CI%2FCD-2088FF?style=flat)

## 项目结构

```text
.
├── .github/workflows/deploy.yml # main 分支校验与自动部署
├── deploy/
│   ├── plan.mjs                # 比较线上版本，决定是否需要构建与发布
│   ├── nginx.conf              # 宿主机 HTTPS、静态路由与缓存
│   ├── health-manifest.cjs     # 生成关键页面和资源的校验清单
│   └── release.sh              # 原子切换、HTTPS 校验与失败回滚
├── public/                     # 原样发布的静态文件
├── playwright.config.ts        # 浏览器测试与本地预览配置
├── tests/e2e/                  # 搜索、主题、目录、代码复制和折叠的浏览器测试
├── scripts/
│   ├── import-post.cjs          # 导入 Obsidian 文章与图片
│   ├── compress-images.cjs      # PNG 图片压缩工具
│   ├── chinese-fonts.mjs        # 按生成页面裁剪中文字体并生成分片样式
│   ├── verify-build.cjs         # 构建产物校验
│   ├── test-import-post.cjs     # 导入 CLI 隔离测试
│   ├── test-github.mjs          # GitHub 统计回退与定时发布测试
│   ├── test-search.mjs          # 搜索匹配、排序、片段与高亮测试
│   ├── test-search-body.mjs     # Markdown 正文提取测试
│   └── test-deploy.cjs         # 部署与回滚模拟测试
├── astro.config.mjs            # 站点地址、Markdown 插件与图片配置
└── src/
    ├── assets/images/          # Markdown 本地图片
    ├── content/
    │   ├── config.ts           # 文章 frontmatter 校验规则
    │   └── posts/              # Markdown 文章
    ├── components/
    │   ├── Pagination.astro    # 静态页面与搜索结果分页
    │   ├── PostCollection.astro # 首页、分页和标签页的视图切换与分页
    │   ├── PostCard.astro      # 文章卡片与搜索条目
    │   ├── PostArt.astro       # 按文章主题匹配装饰图标
    │   ├── PrevNext.astro      # 上一篇/下一篇
    │   └── TableOfContents.astro # 可折叠文章目录与滚动高亮
    ├── layouts/BaseLayout.astro # 全局布局、导航、主题与 SEO
    ├── scripts/archive-search.ts # 客户端搜索与分页渲染
    ├── lib/
    │   ├── github.ts           # 获取仓库统计，失败时复用上次有效数据
    │   ├── search.ts           # 查询解析、相关度排序与命中片段
    │   ├── search-body.ts      # 构建时从 Markdown 提取可搜索文本
    │   └── pagination.ts       # 每页篇数与分页规则
    ├── pages/
    │   ├── index.astro         # 首页
    │   ├── page/[page].astro   # 静态分页页
    │   ├── posts/[...slug].astro # 文章详情
    │   ├── tags/index.astro    # 标签总览
    │   ├── tags/[tag]/[...page].astro # 标签筛选与静态分页
    │   ├── search.astro        # 按年份归档、实时搜索与分页
    │   ├── search.json.ts      # 构建时生成的文章元数据 JSON
    │   ├── search-body.json.ts # 按文章 slug 索引的正文纯文本
    │   ├── site-state.json.ts  # 当前发布的内容摘要、页脚年份与仓库统计
    │   ├── robots.txt.ts       # 爬虫规则
    │   ├── og-image.png.ts     # 构建时生成社交分享图片
    │   └── 404.astro           # 自定义 404 页面
    └── styles/                # 全局入口、主题与字体、基础布局、卡片、正文和代码样式
```

## 本地开发

使用最新的 Node.js 22.x（与 GitHub Actions 一致）及 npm，在项目根目录运行：

```bash
npm ci
npm run dev
```

开发地址：`http://localhost:4321`。

| 命令 | 说明 |
| --- | --- |
| `npm run dev` | 启动开发服务器 |
| `npx astro check` | 检查 Astro / TypeScript 诊断与内容 schema |
| `npm run build` | 构建静态站点到 `dist/` |
| `npm run preview` | 本地预览已生成的 `dist/` |
| `npm run verify` | 导入行为、搜索、统计回退与定时发布测试，类型检查、生产构建与产物校验 |
| `npm run verify:e2e` | 用 Playwright 在无头 Chromium 中测试已构建的 `dist/` |
| `npm run verify:deploy` | 使用模拟命令验证真实 Bash 部署脚本，不连接服务器 |
| `npm run import -- "path/to/article.md"` | 导入 Obsidian Markdown 文章 |

提交前运行 `npm run verify`，会检查导入保护、生成路由、404 页面、社交分享图片、图片优化与资源预算。预算包括 CSS 原始体积 320 KiB、gzip 后 112 KiB、每个中文字体分片 64 KiB，以及搜索 HTML 48 KiB。字符范围声明增加 CSS 体积，使浏览器可以只下载所需中文字库分片。

修改部署逻辑时另运行 `npm run verify:deploy`。它会在临时目录运行真实的打包、切换和回滚脚本。Windows 可通过 `BASH_PATH` 指向 Git Bash。CI 会执行同样的行为校验和部署测试。

### 浏览器测试

首次安装项目依赖或升级 Playwright 后，运行 `npx playwright install --only-shell chromium`。Linux 环境缺少系统依赖时可加 `--with-deps`。

```bash
npm run verify
npm run verify:e2e
```

测试会在 `http://127.0.0.1:4322` 自动启动并关闭 Astro 预览。若已有最新构建，可直接运行第二条命令。要单独验证搜索，运行 `npm run verify:e2e -- search.spec.ts`。失败时可在 `test-results/` 下找到对应的 `trace.zip`，用 `npx playwright show-trace <文件路径>` 查看操作记录。

测试覆盖全文搜索与失败重试、中文字体回退、明暗主题跨标签页同步、桌面和移动端目录，以及代码复制和折叠。复制测试在页面内模拟剪贴板写入成功和拒绝两种结果，保留系统剪贴板内容。

### 文章抽查

`npm run verify` 会列出本次部署抽查的文章。`deploy/health-manifest.cjs` 从 `dist/search.json` 读取与首页一致的文章顺序，选取最新一篇，并保留原有的文件名排序首篇。随后根据生成的 HTML 补选能覆盖最多未检查功能的文章，覆盖数量相同时优先选较新的文章。同一页面和共享资源只检查一次。

抽查范围包括 Mermaid 图表、KaTeX 公式和块级公式、Shiki 高亮和长代码折叠、响应式图片、表格及移动端目录。构建时还会在所有文章中检查 KaTeX 解析报错。部署时通过 HTTPS 核对样本页面、直接引用的本地资源及按需加载的 Mermaid 核心脚本的 SHA-256 摘要。此步骤验证服务器返回的内容，不在服务器上运行浏览器。

### 文章搜索

打开 `/search/` 可按年份浏览，也可以先选标签缩小范围。输入关键词后，结果默认按相关度排列，通常优先显示标题和标签命中的文章。相关度相同时优先显示新文章，也可以选择“最新发布”直接按日期排序。

| 输入 | 匹配方式 |
| --- | --- |
| `Redis 布隆过滤器` | 同一篇文章必须包含两个词，可以分别出现在标题、标签、摘要或正文中 |
| `Redis集群` | 与 `Redis 集群` 相同，忽略英文大小写及全角、半角英文差异 |
| `"Redis 集群"` | 在同一处连续匹配短语，也支持中文双引号 |
| `REPLCONF` | 匹配正文或示例代码中的命令，并显示附近的文字 |

按 `Esc` 清空关键词并保留所选标签。链接中的 `q`、`tag`、`sort` 和 `page` 分别保存关键词、标签、排序和页码。

初次浏览只请求元数据 `/search.json`。首次输入关键词或打开带关键词的链接时再请求 `/search-body.json`，同一页面内后续查询复用已下载的正文。正文加载失败仍可搜索标题、标签和摘要，点击“重试”可重新加载。两个索引随文章一起构建并纳入部署校验。

### 中文字体加载

`npm run build` 在页面生成后，从 HTML 收集汉字和中式标点。首页、搜索页和标签总览共享首组字形，其他列表和文章正文按需补充。三个入口页预加载首组的两种字重。新增文章只需正常构建，分片和样式文件按内容哈希命名。裁剪工具仅在构建时运行。

生产构建将完整的 Fontsource 声明按 400 和 600 字重拆成两份 CSS。静态页面的汉字和中式标点均在裁剪范围内时，两份都不加载。含有子集外字形的页面会保留对应字重的样式链接，关闭 JavaScript 也能使用。字形匹配时优先使用系统中文字体补齐缺字，浏览器再按 `unicode-range` 下载需要的 WOFF2 分片。

搜索页用 `<template>` 暂存尚未启用的回退链接。`src/scripts/search-fonts.ts` 从站点字体声明读取字符范围。输入框、摘要和正文片段需要补字时启用 400 字重，结果标题需要补字时启用 600 字重。每个字重在单页内最多启用一次。开发服务器直接引入两份样式，检查生产加载行为请运行 `npm run build` 和 `npm run preview`。

`npm run verify` 核对字重、字形覆盖、文件摘要和分片大小。按页面匹配的站点子集同时计入两个字重，三个入口页各限 176 KiB，其余页面各限 640 KiB。这个静态预算不含按需回退的原始字体。实测时在浏览器清空缓存，筛选 `noto-serif-sc` 请求即可查看包含回退的下载量。

## 添加文章

### 手动创建

在 `src/content/posts/` 下新建 `.md` 文件，建议使用英文小写加连字符的文件名，例如 `my-new-post.md`，对应文章地址 `/posts/my-new-post/`。

文章开头填写 frontmatter：

```yaml
---
title: 文章标题
date: 2026-05-15
tags: [标签1, 标签2]
description: 文章摘要
---
```

`title`、`date`、`description` 必填；`tags` 可省略，默认为空数组。正文支持标准 Markdown、行内公式 `$...$`、块级公式 `$$...$$` 和 `mermaid` 代码块；代码块标注语言后会自动高亮并显示复制按钮。

本地图片放在 `src/assets/images/`，在文章中使用相对路径引用：

```markdown
![图片说明](../../assets/images/example.png)
```

### 从 Obsidian 导入

```bash
npm run import -- "path/to/article.md"
```

导入脚本会根据文件名生成 slug、补齐日期中的月日位数，并将 `![[image.png]]` 或 `![[subdir/image.png]]` 图片嵌入转换为 Markdown 引用。图片复制到 `src/assets/images/`，文件名带内容哈希以避免同名覆盖。

默认拒绝覆盖同名文章；明确需要覆盖时添加 `--force`。使用 `--dry-run` 可以查看文章目标和图片复制计划，不写入文件。脚本会先检查重名、缺失图片及图片路径歧义，全部通过后再写入。

```bash
npm run import -- "path/to/article.md" --dry-run
npm run import -- "path/to/article.md" --force
```

导入后检查或补齐 frontmatter，确认日期、标签与图片引用，并按需将文章文件名改为英文 slug。运行 `npm run verify` 并在本地预览确认后，再提交并推送到 `main` 分支触发部署。

### 已发布文章改名

修改已发布文章的 slug 时，在 `deploy/nginx.conf` 的 `map $blog_post_slug $blog_post_redirect` 中添加一行，左侧写旧 slug，右侧写带尾斜杠的最终路径。中文旧名直接写原文。若文章多次改名，将所有旧名都指向最新路径，避免多次跳转。

```nginx
st-table    /posts/lanqiao-2022-national-a/;
```

Nginx 会将旧地址的 HTTP 和 HTTPS 请求一次性 301 跳转到新的 HTTPS 地址，兼容有无尾斜杠及 `/index.html`，保留查询参数。`npm run verify` 会检查重复旧名、与现有页面的冲突及目标页面是否存在。Astro 开发和预览服务器不会执行 Nginx 规则。

## 宿主机 Nginx 部署

Astro 在 GitHub Actions 中生成静态站点。宿主机 Nginx 通过 `/var/www/my-blog/current` 读取构建产物。服务器无需安装 Node.js、Git 或容器运行时，也无需保留源码仓库。

```text
/var/www/my-blog/
├── current  -> releases/<本次提交>.<随机串>/dist
├── previous -> releases/<上次提交>.<随机串>/dist
└── releases/
    └── <提交号>.<随机串>/
        ├── dist/            # 只有这个目录对外提供服务
        ├── health.tsv       # HTTPS 内容校验清单
        └── nginx.conf       # 该版本的站点配置
```

### 服务器准备与首次迁移

- 使用 Linux、Bash、GNU coreutils、tar、gzip、awk、cmp、flock、curl 和由 systemd 管理的 Nginx。Nginx 的 `http` 块需包含 `/etc/nginx/sites-enabled/*`。
- 按 `deploy/nginx.conf` 准备 `blog.cogod.cn` 的 DNS 和证书，保留 HTTP 的 ACME 验证目录 `/var/www/html`。HTTPS 静态站点使用自定义 404、尾斜杠跳转、gzip 和分类型缓存。
- 部署用户需能写入 `/var/www/my-blog`，Nginx 需能读取其中的静态文件。目录缺失时，脚本会通过 `sudo -n install -d` 创建并交给部署用户。首次安装或站点配置变更时，部署用户需能使用免密 sudo 备份、安装和恢复该站点配置及启用链接，执行 `nginx -t` 和 `systemctl reload nginx`。
- 从旧版迁移时，首次发布前保留原来的博客容器和站点配置。若迁移失败，脚本会恢复原配置和启用链接，使流量回到旧服务。首次成功后，确认线上站点工作正常，再停用旧博客容器。发布脚本不会操作其他服务或清理原来的 `~/My-Blog`。

### GitHub Actions 自动部署

推送到 `main`、手动运行 `Deploy` 或每天北京时间 `03:17` 都会触发 `.github/workflows/deploy.yml`。推送和手动运行始终构建发布。工作流沿用 `deploy-production` 并发组，服务器端通过 `flock` 避免同时切换站点。

每天的定时任务在安装依赖前读取线上 `/site-state.json`，比较站点源码与发布配置的摘要、页脚年份、Star 和 Fork 数量。全部相同时跳过安装、构建和发布。首次上线、线上记录不可读或任一项变化时照常发布。该文件和网页一起切换、校验与回滚，发布失败后下次仍会对照实际在线版本重试。

GitHub API 返回有效数据后，项目将统计保存到 Git 忽略的 `.astro/github-repo-stats.json`。本地构建直接复用该文件，Actions 通过缓存跨次运行保留它。CI 的发布判断和页面构建共用同一份统计，每次运行只请求一次 GitHub API。

请求超时、被限流或响应无效时沿用上次的有效统计。CI 会根据 `observedAt` 选取缓存和线上记录中较新的一份。这个时间只在统计值变化时更新，不参与是否发布的判断。没有可用记录时保留仓库链接并隐藏数字，真实的零值正常显示。

需要立即刷新时，在 Actions 的 `Deploy` 工作流中点击 `Run workflow`，选择 `main` 分支。定时运行可能延迟，详见 [GitHub 定时工作流说明](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#schedule)。

| Actions Secret | 说明 |
| --- | --- |
| `SERVER_HOST` | 服务器地址 |
| `SERVER_USER` | SSH 登录用户 |
| `SERVER_SSH_KEY` | SSH 私钥 |

1. CI 依次执行 `npm run verify`、`npm run verify:e2e` 和 `npm run verify:deploy`，将已验证的同一份 `dist/`、站点配置、发布脚本、提交号和校验清单打包为 `site.tar.gz`。只重跑部署任务时继续使用原构建产物及其摘要。
2. 通过 SCP 上传到独立的临时目录。服务器核对压缩包 SHA-256 后解压，检查提交号，将站点复制到新版本目录并逐个校验文件。相同提交的多次构建也有独立目录。
3. 站点配置或启用链接有变化时，先备份并执行 `nginx -t`。脚本在同一文件系统内原子替换 `current`，仅在配置有变化时重载 Nginx。
4. 通过本机回环地址访问 `https://blog.cogod.cn`，验证证书并核对首页、搜索、标签、文章和相关资源的响应摘要。失败时恢复原链接和配置并复查旧站点。初次安装没有旧站点时，撤销本次切换。
5. 成功后 `previous` 指向原来的在线版本，只保留本次和上一次成功发布的版本。传输用的临时文件会在部署结束时清理。

## 配置与定制

| 配置 | 文件 |
| --- | --- |
| 站点域名、尾斜杠、Markdown 与图片处理 | `astro.config.mjs` |
| 品牌、导航、SEO 与备案信息 | `src/layouts/BaseLayout.astro` |
| 首页文案与文章页作者信息 | `src/pages/index.astro`、`src/pages/posts/[...slug].astro` |
| 字体、配色与双主题样式 | `src/styles/theme.css`、`src/layouts/BaseLayout.astro`、`scripts/chinese-fonts.mjs` |
| 每页文章数（当前为 6） | `src/lib/pagination.ts` |
| GitHub 仓库统计地址与缓存 | `src/lib/github.ts` |
| 定时发布判断、线上记录地址与内容摘要范围 | `deploy/plan.mjs`、`.github/workflows/deploy.yml` |
| 社交分享图片内容 | `src/pages/og-image.png.ts` |
| 域名、证书、静态路由与缓存 | `deploy/nginx.conf` |
| 服务器发布目录、站点配置路径和 HTTPS 校验域名 | `deploy/release.sh` |

迁移站点时同步更新域名、GitHub 链接和备案信息，包括 `deploy/plan.mjs` 中读取线上版本的地址。
