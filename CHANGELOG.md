# Changelog

本项目所有重要变更都会记录在此文件中。

格式基于 [Keep a Changelog](https://keepachangelog.com/zh-CN/1.1.0/)，版本遵循 [Semantic Versioning](https://semver.org/lang/zh-CN/)。

## [1.0.46] - 2026-12-01

### Fixed

- 修复 Prisma 7 驱动适配器下批量浏览量落库失败的问题：`VALUES` 中的数字参数会被 PostgreSQL 推断为 `text`，导致 Worker 反复报 `integer + text` 并回退 Redis 缓冲；现在显式声明参数类型
- 修复启用全站 CSP 后 PoW 验证码 Worker 被拦截、点击验证一直无法通过的问题：放行 `worker-src blob:` 与 `child-src blob:`

## [1.0.45] - 2026-12-01

> 本版本整合了 2026-11-30 至 2026-12-01 的发布与热修，统一为单一版本发布。

<h3><strong>特别注意：本次升级前，请先在 <code>.env</code> 中为 <code>INTERNAL_REVALIDATION_SECRET</code> 配置一个独立且足够随机的密钥；该变量不再回退到 <code>SESSION_SECRET</code>。Docker Compose 部署只需在 <code>.env</code> 中填写一次，Web 与 Worker 会共享同一份配置；若分开部署，请先确保两端使用同一个值，再升级，以免内部缓存刷新失败。</strong></h3>

### Added

- 新增 `pnpm run audit:security`：固定使用 npm 官方 registry 执行依赖安全审计，避免项目镜像源 audit 端点报协议错误导致漏检
- 新增 `TRUSTED_PROXIES` / `TRUSTED_PROXY_HOPS` / `TRUST_EDGE_IP_HEADERS` 配置：可按可信代理 IP/CIDR 或跳数定位真实客户端 IP，避免请求限流把伪造的 `x-forwarded-for`、`x-real-ip`、`cf-connecting-ip` 当作真实 IP
- 新增全站 Content-Security-Policy 响应头，限制脚本、样式、外链资源与嵌入来源
- 新增 GitHub 到 CNB 的代码同步与 CNB 国内镜像构建链路，国内镜像同时发布 `amd64` / `arm64`，并与 GHCR 使用同一个提交标识
- 新增发布判定脚本：GHCR 与 CNB 镜像链路会按实际变更内容决定是否构建，避免纯文档、工具目录或仅版本号更新触发镜像构建；`workflow_dispatch` / 定时重建仍强制构建

### Changed

- **Breaking:** 内部缓存失效接口现在只接受 `INTERNAL_REVALIDATION_SECRET`，不再回落到 `SESSION_SECRET`；Docker Compose 部署共用同一份 `.env`，只需填写一次，分开部署 Web / Worker 时需确保两端使用同一个独立密钥；未配置时相关缓存刷新会失败，部署前需先补齐环境变量
- 生产构建不再忽略 TypeScript 错误；此前 `next.config.mjs` 中重复声明 `typescript`，后一个配置使生产构建跳过类型检查
- 升级 Next.js 至 `16.4.6`、React / React DOM 至 `19.3.1`，并同步升级 `@base-ui/react`、`@radix-ui/react-select`、`tailwindcss`、`nodemailer`、`@aws-sdk/client-s3` 等依赖
- 升级 Prisma 至 `7.10.1`、markdown-it 至 `15.0.3`、ESLint 至 `10.16.0`；Prisma 8 仍为 RC 暂不采用，TypeScript 7 暂缓（当前 `typescript-eslint` peer 仅支持到 TypeScript 6.0）
- Node.js 最低运行版本上调至 `22.23.5` / `24.22.3` / `26.13.1`，容器构建断言同步更新，避免落入 2026-11-11 官方安全公告影响范围
- Prisma 7 客户端改为生成到 `src/generated/prisma`，通过 `prisma.config.ts` 与 `@prisma/adapter-pg` 连接 PostgreSQL；浏览器代码改用生成的 browser 入口，避免把服务端 Prisma Client 打进前端包
- 容器改为 root 启动后按需修正 `uploads/`、`addons/`、`.runtime/` 属主，再立即通过 `gosu` 降权到 `node` 用户运行应用；应用进程保持非 root。只更新镜像、不更新 `docker-compose.yml` 也能自动修复挂载目录权限
- `docker-compose.yml` 镜像地址支持 `RHEX_IMAGE` 覆盖，默认仍为 GHCR；同时移除临时 `init-permissions` 服务，权限处理统一由镜像入口脚本完成
- `verify:docker-build` 增加 runner 运行时文件、可写目录与降权检查，缺少 `prisma.config.ts`、目录未授权或降权配置缺失时直接失败
- 约定每次合并到 `main` 的更新都同步提升 `package.json` 与 `CHANGELOG.md` 的版本号；文档更新同样有版本号，但不会因此产生新镜像
- 将 `.workbuddy/` 加入 Git 忽略列表，避免本地工具目录误提交

### Fixed

- 修复用户 Webhook 可指向内网或云元数据地址的 SSRF 问题：发送前统一校验协议、账号密码、本地/内网地址及 DNS 解析结果，并禁止跳转到未校验地址；测试接口不再回显远端状态码细节
- 修复请求限速 IP 可被伪造的问题：`x-forwarded-for` 改按可信代理跳数取真实客户端 IP，使用严格 IP 字面量校验，登录限流增加按账号去重维度
- 修复 OAuth 与插件账号绑定中 `//evil.com` 可绕过站内跳转校验的问题，统一走同一套站内重定向规范化逻辑
- 修复 OAuth / Passkey 流程状态在有效期内可重放的问题：校验时原子消费 Redis 中的 state/challenge，清理流程同步删除对应 key
- 修复插件网络权限绕过：移除 localhost 白名单例外，增加 `node:http` / `node:https` 请求守卫；同时明确插件是受信任 Node.js 代码，`network:external` 不是沙箱边界
- 修复内部页面缓存接口可被外部直连触发渲染的问题：仅接受经 proxy 重写并携带内部标记的请求
- 修复 SVG 上传可执行脚本问题：上传前按 fail-closed 规则拒绝脚本、外链资源、事件属性、外部实体等危险内容，普通用户不再能上传 SVG 或写入站点 Logo / 图标 / 表情 / 水印目录，SVG 响应增加隔离响应头并以附件形式提供
- 修复登录接口账号状态枚举：手机号未验证、账号被封禁或未激活时不再返回与普通凭据错误不同的状态码和文案
- 修复验证码随机数可预测问题：验证码文本、噪点与圆点半径改用 `node:crypto` 的 CSPRNG
- 修复 seed 默认弱口令问题：`SEED_ADMIN_PASSWORD` 改为必填，未设置时直接终止初始化
- 修复生产容器初始化失败问题：`src/generated/prisma`、`prisma.config.ts`、`uploads/`、`addons/`、`.runtime/` 的运行时权限与文件清单已对齐，`prisma generate` / `db pull` / `db push` / seed 状态检查不再因 `EACCES` 或缺少配置中断
- 修复容器启动时临时脚本写入只读 `/app` 的问题：初始化相关临时文件统一写入 `.runtime/`，避免 `prisma db push` / setup 状态检查因只读根目录失败
- 修复历史上传目录配置 `public/uploads` 在非 root 容器中不可写、升级后易丢失的问题：配置统一归一化到持久化的 `uploads/` 根目录，读取时仍回退旧目录，历史图片不会 404
- 依赖安全审计结果从 20 项（4 high / 14 moderate / 2 low）清零，覆盖 Next.js、Zod、body-parser、effect、Hono、minimatch、fast-xml-parser 等公告

### Security

- 本次升级包含 Next.js 16.4.5+ 的缓存隔离、SVG 校验、Cookie 暴露与响应注入修复，以及 Zod 内存耗尽、body-parser 压缩请求体 DoS、effect ReDoS 等高危公告修复

## [1.0.44] - 2026-11-30

<h3><strong>特别注意：本次升级前，请先在 <code>.env</code> 中为 <code>INTERNAL_REVALIDATION_SECRET</code> 配置一个独立且足够随机的密钥；该变量不再回退到 <code>SESSION_SECRET</code>。Docker Compose 部署只需在 <code>.env</code> 中填写一次，Web 与 Worker 会共享同一份配置；若分开部署，请先确保两端使用同一个值，再升级，以免内部缓存刷新失败。</strong></h3>

### Added

- 新增 `pnpm run audit:security`：固定使用 npm 官方 registry 执行依赖安全审计，避免项目镜像源 audit 端点报协议错误导致漏检
- 新增 `TRUSTED_PROXIES` / `TRUSTED_PROXY_HOPS` / `TRUST_EDGE_IP_HEADERS` 配置：可按可信代理 IP/CIDR 或跳数定位真实客户端 IP，避免请求限流把伪造的 `x-forwarded-for`、`x-real-ip`、`cf-connecting-ip` 当作真实 IP
- 新增全站 Content-Security-Policy 响应头，限制脚本、样式、外链资源与嵌入来源
- 新增 GitHub 到 CNB 的代码同步与 CNB 国内镜像构建链路，国内镜像同时发布 `amd64` / `arm64`，并与 GHCR 使用同一个提交标识

### Changed

- **Breaking:** 内部缓存失效接口现在只接受 `INTERNAL_REVALIDATION_SECRET`，不再回落到 `SESSION_SECRET`；Docker Compose 部署共用同一份 `.env`，只需填写一次，分开部署 Web / Worker 时需确保两端使用同一个独立密钥；未配置时相关缓存刷新会失败，部署前需先补齐环境变量
- 生产构建不再忽略 TypeScript 错误；此前 `next.config.mjs` 中重复声明 `typescript`，后一个配置使生产构建跳过类型检查
- 升级 Next.js 至 `16.4.6`、React / React DOM 至 `19.3.1`，并同步升级 `@base-ui/react`、`@radix-ui/react-select`、`tailwindcss`、`nodemailer`、`@aws-sdk/client-s3` 等依赖
- 升级 Prisma 至 `7.10.1`、markdown-it 至 `15.0.3`、ESLint 至 `10.16.0`；Prisma 8 仍为 RC 暂不采用，TypeScript 7 暂缓（当前 `typescript-eslint` peer 仅支持到 TypeScript 6.0）
- Node.js 最低运行版本上调至 `22.23.5` / `24.22.3` / `26.13.1`，容器构建断言同步更新，避免落入 2026-11-11 官方安全公告影响范围
- Prisma 7 客户端改为生成到 `src/generated/prisma`，通过 `prisma.config.ts` 与 `@prisma/adapter-pg` 连接 PostgreSQL；浏览器代码改用生成的 browser 入口，避免把服务端 Prisma Client 打进前端包
- 将 `.workbuddy/` 加入 Git 忽略列表，避免本地工具目录误提交

### Fixed

- 修复用户 Webhook 可指向内网或云元数据地址的 SSRF 问题：发送前统一校验协议、账号密码、本地/内网地址及 DNS 解析结果，并禁止跳转到未校验地址；测试接口不再回显远端状态码细节
- 修复请求限速 IP 可被伪造的问题：`x-forwarded-for` 改按可信代理跳数取真实客户端 IP，使用严格 IP 字面量校验，登录限流增加按账号去重维度
- 修复 OAuth 与插件账号绑定中 `//evil.com` 可绕过站内跳转校验的问题，统一走同一套站内重定向规范化逻辑
- 修复 OAuth / Passkey 流程状态在有效期内可重放的问题：校验时原子消费 Redis 中的 state/challenge，清理流程同步删除对应 key
- 修复插件网络权限绕过：移除 localhost 白名单例外，增加 `node:http` / `node:https` 请求守卫；同时明确插件是受信任 Node.js 代码，`network:external` 不是沙箱边界
- 修复内部页面缓存接口可被外部直连触发渲染的问题：仅接受经 proxy 重写并携带内部标记的请求
- 修复 SVG 上传可执行脚本问题：上传前按 fail-closed 规则拒绝脚本、外链资源、事件属性、外部实体等危险内容，普通用户不再能上传 SVG 或写入站点 Logo / 图标 / 表情 / 水印目录，SVG 响应增加隔离响应头并以附件形式提供
- 修复登录接口账号状态枚举：手机号未验证、账号被封禁或未激活时不再返回与普通凭据错误不同的状态码和文案
- 修复验证码随机数可预测问题：验证码文本、噪点与圆点半径改用 `node:crypto` 的 CSPRNG
- 修复 seed 默认弱口令问题：`SEED_ADMIN_PASSWORD` 改为必填，未设置时直接终止初始化
- 修复容器以 root 运行问题：生产镜像切换到非特权 `node` 用户，并修正运行时目录权限
- 修复生产容器初始化失败问题：Prisma 7 生成的 `src/generated/prisma` 目录现在归 `node` 用户所有，`prisma generate` 不再因 `EACCES` 无法覆盖文件
- 依赖安全审计结果从 20 项（4 high / 14 moderate / 2 low）清零，覆盖 Next.js、Zod、body-parser、effect、Hono、minimatch、fast-xml-parser 等公告

### Security

- 本次升级包含 Next.js 16.4.5+ 的缓存隔离、SVG 校验、Cookie 暴露与响应注入修复，以及 Zod 内存耗尽、body-parser 压缩请求体 DoS、effect ReDoS 等高危公告修复

## [1.0.44] - 2026-10-22

### Added

- RSS 抓取中心新增「抓取量限制」：创建或编辑 RSS 任务时，可设置单次抓取条数上限（从最新条目开始保留）以及仅抓取某日期之后的条目，避免新增任务一次性全量抓取源站全部历史数据
- RSS 抓取中心调度配置新增「默认单次抓取条数上限」（默认 500）与「每源保留条数上限」（默认 1000）：任务未单独设置条数时套用全局默认，避免裸奔全量拉取

### Changed

- 明确 Node.js 运行版本要求为 `22.23.4+` / `24.22.1+`（推荐 24 LTS），废弃已 EOL 的 Node.js 20 口径。`package.json` 新增 `engines.node` 声明，`.npmrc` 开启 `engine-strict=true`，本地 Node 版本低于安全下限时直接拒绝安装依赖，而不是仅告警
- 新增 `.nvmrc`（内容为 `24`），本地开发环境跟随 Node 24 最新补丁版本前进，不锁定具体补丁号
- CI 镜像构建步骤每次都重新解析基础镜像 tag，确保浮动 tag 指向的官方安全更新能被及时获取
- 镜像构建触发条件收敛为仅 `main` 分支推送：特性分支、修复分支与版本 tag 推送不再构建镜像，避免同一份代码产出多个来源的镜像。版本号形式的镜像 tag（如 `1.0.44`）改为在构建时从 `package.json` 读取版本号，由 `main` 构建统一产出
- 文档同步 Node 版本要求与镜像更新方式（README 技术栈、源码运行、Docker Compose 部署章节）
- 升级站点框架 Next.js 至 `16.4.2`、构建期 ESLint 配置 `eslint-config-next` 至 `16.4.2`
- 升级邮件发送组件 `nodemailer` 至 `10.2.0`（主版本跃迁，邮件发送与模板渲染行为保持不变）
- 升级内容渲染组件 `markdown-it` 至 `14.3.3`、`katex` 至 `0.19.0`（公式渲染输出结构不变）
- 升级插件包解析组件 `adm-zip` 至 `0.6.1`、Passkey 校验组件 `@simplewebauthn/server` 至 `13.3.3`
- 升级构建期组件 `tsx` 至 `4.23.15`
- 编辑 RSS 任务时若修改了条数上限或起始日期，保存后立即按新配置触发一次抓取，无需手动点击「立即执行」
- 采集数据自动收敛：每个 RSS 源的数据量超过「每源保留条数上限」时，抓取成功后自动清理该源最旧的条目（含尚未审核的条目），防止历史数据无限累积
- 抓取量限制配置改为保存在 Redis 运行时状态（与任务启用/停用状态同一套存储），数据库表结构保持不变，升级和回退都不需要执行数据库迁移

### Fixed

- 修复大体积 RSS 源（返回完整历史条目的 Feed）一次性全量入库导致数据库瞬时膨胀的问题，超出抓取上限的历史条目会在抓取阶段按最新优先截断

### 部署配置

- 本次更新不涉及数据库结构变更，无需执行 `prisma migrate deploy`；抓取量限制相关配置存放在 Redis，若 Redis 数据被清空，这些配置会回落到默认值（单次 500 条 / 每源保留 1000 条）

### Security

- 修复 Node.js 2026-10 安全公告在本项目中的实际暴露面。容器基础镜像继续保持浮动 tag（`node:24-bookworm-slim`）以自动跟随官方安全补丁，同时新增构建期版本安全下限校验：若镜像内 Node 低于 `24.22.1`，构建直接中断并打印实际版本，不再静默产出包含 TLS 证书主机名校验绕过、Brotli 解码器越界写等已知高危漏洞的镜像
- 修复支付链路依赖的 `undici` 停留在存在 keep-alive 连接响应错配漏洞的版本：依赖统一升级至 `7.30.1`，消除支付请求读到上一次请求残留响应的风险
- 清理全部第三方依赖中的已知漏洞：安全审计结果从 108 条降为 1 条（4 项严重 / 42 项高危 / 52 项中危 / 10 项低危 全部清零）。覆盖范围包括站点框架的 3 项远程代码执行与图片优化 SSRF、缓存投毒，邮件组件的地址解析拒绝服务与域名白名单绕过，Markdown 渲染的二次复杂度拒绝服务，代理与网络工具链的主机混淆、IP 伪造与 SSRF 绕过，以及图片处理依赖的原生库漏洞
- 已知残留一项：`braces` 的栈耗尽拒绝服务漏洞在上游尚无修复版本，仅存在于构建期 lint 链路（`eslint-config-next` → `fast-glob` → `micromatch`），不进入线上请求处理路径
- 新增每周定时重建镜像任务。浮动基础镜像只有在镜像重建时才会被重新解析，此前缺少该任务时，官方安全更新无法传导到已发布镜像
- 容器启动日志新增运行时 Node 版本输出，便于快速确认线上实例是否已包含官方安全更新

## [1.0.43] - 2026-08-17

### Changed

- 后台内容安全页面分页样式与其他管理页面统一：移除居中对齐和自定义「上一页/下一页」标签，顶部分页栏内边距改为 `px-4 py-3`
- 后台 Markdown 表情管理列表添加分页功能：每页显示 20 个表情，支持页码导航和上一页/下一页切换，切换分组或搜索时自动回到第一页

### Added

- 后台内容安全页面敏感词规则支持编辑：每行操作列新增「编辑」按钮，点击弹出弹窗可修改敏感词文本、匹配方式和处理方式，重复词自动校验
- 后台内容安全页面敏感词规则支持批量修改匹配方式和处理方式：选中规则后可通过下拉选择目标值，一键批量更新

## [1.0.43] - 2026-08-15

### Added

- 补充项目 ESLint 配置（新增 `eslint.config.mjs`，采用 ESLint 9 flat config）：此前仓库缺少 ESLint 配置文件，`pnpm lint` 一直无法运行；现基于 Next.js 官方 `eslint-config-next` 启用 `next/core-web-vitals` 与 `next/typescript` 规则集，插件目录 `addons/` 与静态资源 `public/` 不参与 lint，同时将 `react-hooks/set-state-in-effect` 降级，避免既有代码中 effect 内同步 state 的旧模式阻塞 lint
- `pnpm lint` 现有警告清零：后台帖子管理编辑跳转、后台节点结构删除成功跳转改为 App Router 客户端导航（`useRouter().push()`）；附件下载接口与 OAuth 授权端点属于资源/重定向跳转而非页面导航，予以豁免并保留原行为

### Fixed

- 修复后台「互动与热度」「注册与邀请」设置页在移动端顶栏展开菜单按钮（左上角）点按无效的问题：这两个分区的路由级子选项卡较多（10-12 个），窄屏下选项卡条会把页面撑出横向滚动，导致顶栏菜单按钮点击被浏览器当作滚动手势吞掉；现移动端内容网格不再随内容撑宽，子选项卡条改为容器内横向滚动，所有子选项卡均可正常滑动查看和点击
- 修复用户 VIP 到期后首页帖子列表头像右下角仍显示 VIP 图标的问题：`User.vipLevel` 字段在 VIP 自然到期后不会归零，首页 Feed 在作者 VIP 不活跃时未再携带真实到期时间，导致列表构建逻辑用「vipLevel > 0」当作 VIP 有效判断，把已过期用户误判为 VIP；现首页 Feed 对非匿名作者始终携带真实 `vipExpiresAt`，并以与帖子详情一致的有效 VIP 等级（到期即归零）输出，列表与详情页的 VIP 展示保持一致

## [1.0.43] - 2026-08-14

### Added

- 外链卡片新增链接标题展示：发帖/编辑时由后台任务异步抓取外部链接网页标题（仅抓取 `title`/`og:title` 文本，不加载任何外部资源到页面），渲染时卡片主行显示链接标题、域名降为辅助行；标题抓取失败或尚未完成时维持原布局，不影响发帖流程
- 外链卡片标题抓取内置 SSRF 防护：仅允许抓取公网 http(s) 地址，解析为内网/环回地址时拒绝访问；抓取结果缓存于 Redis（成功 30 天），并限制重定向次数、响应大小与超时
- 点击 Markdown 正文中的外部链接时新增风险提示确认框：普通外链提示「该链接为外部网站，请谨慎访问，注意安全性」，确认后才会在新标签页打开；被列入风险黑名单的域名以红色警告样式提示，需再次确认后才可访问
- 帖子正文包含被列入风险黑名单的外链域名时，发帖自动进入审核队列，审核备注说明原因，避免风险链接直接对外展示

### Changed

- 后台管理首页（认证审核、帖子审核、评论审核、举报、节点申请等 tab）新增自动刷新：页面停留时每 30 秒刷新一次，窗口重新获得焦点或从其它标签页切回时立即刷新，管理员无需手动刷新即可及时看到用户新提交的待审核内容
- 后台认证审核中心的「通过 / 驳回 / 取消认证 / 保存认证类型」操作由整页刷新改为无刷新数据更新

### Fixed

- 修复站内域名链接（如站点首页域名，不带 `/posts/` 路径）被误渲染为蓝色「外链」卡片的问题：外链卡片现识别站点自身域名并排除，站内域名链接回落为普通链接
- 修复后台总览缓存失效拖慢前台加载的问题：前台发帖/评论（进入审核）与认证申请提交时，原实现会在前台请求路径上同步执行缓存立即过期，导致后台总览下一次访问触发阻塞式全量重算并抢占数据库资源；现改为响应后延后失效并采用 stale-while-revalidate 语义，后台待审核计数仍及时更新，前台请求不再被缓存失效阻塞
- 修复认证审核列表数据只取初始快照的问题：页面切换后台 tab 或前后台标签页后仍显示旧数据，必须刷新浏览器才能看到新申请，现改为随后台自动刷新同步最新申请列表
- 修复前台提交认证申请、发帖（进入审核）、评论（进入审核）后，后台「控制台总览」待审核计数最多滞后 30 秒的问题：提交时立即失效后台总览缓存

## [1.0.43] (2026-08-13)

### Added

- Markdown 正文中独立成行的单个 http(s) 链接自动渲染为「外链卡片」：不抓取、不加载任何外部内容，仅基于链接自身展示域名、完整 URL 与安全提示；命中后台配置的风险域名黑名单时渲染为红色警示卡片
- 后台「互动与热度」新增「链接卡片」子页面：可全局开启/关闭外链卡片，并维护风险域名黑名单（每行一个域名，支持子域名精确匹配）

### Changed

- 后台认证审核中心「取消认证」改版为独立弹窗：展示目标用户信息与认证类型，取消原因支持多行填写，原因填写与确认操作合并在一个弹窗内完成，替代原先「系统确认框 + 浏览器 prompt」的两步交互
- 外链卡片默认开启，帖子详情与帮助文档按站点设置渲染；站内列表摘要、评论、私信等其他 Markdown 展示面保持默认开启行为，不受后台开关影响

### Fixed

- 修复未识别为站内卡片的完整站内帖子链接（`/posts/xxx` 形式，如跨源、指向当前帖子、帖子不存在）被误渲染成蓝色「外链」卡片的问题：外链卡片分支现排除疑似站内帖子链接，回落为普通链接，避免误导
- 修复帮助文档页右侧栏帮助目录悬浮遮挡功能区面板（用户卡/热门/公告）的问题：文档存在目录时右栏仅显示目录，功能区面板仅在无目录时展示，避免两个 `sticky` 容器重叠
- 修复后台「互动与热度」缺少「链接卡片」子页入口的问题：子页路由解析与侧边栏导航未注册该 tab，导致直接访问被重定向、导航中不显示入口，现补全 `link-cards` 子 tab 并同步后台搜索索引
- 外链卡片链接不参与客户端链接增强，避免被重复添加「外部站点」样式

## 2026-08-13

### Added

- 后台认证审核中心新增「取消认证」操作：管理员可取消用户已通过的认证，可填写取消原因并通过系统通知告知用户
- 新增认证状态变更的全链路缓存失效逻辑（`revalidateVerificationMutation`）

### Changed

- 认证通过 / 驳回 / 取消后统一失效帖子详情、评论区、信息流、侧边栏及用户面缓存，替代原先仅刷新用户资料页的处理
- 后台「最近处理记录」改为展示全部已处理申请，配合状态筛选便于定位并取消已通过的认证

### Fixed

- 修复前台解除认证绑定后，帖子详情与评论作者头像旁仍显示旧认证图标的缓存残留问题
- 修复部分测试在 Node/tsx 环境加载 `server-only` 模块失败的问题：测试脚本改为以 `--conditions=react-server` 运行，与 Worker 脚本保持一致
- 修复移动端右侧小边栏在首页与板块页空白的问题：被 `hidden` 类隐藏的侧栏内容经 `Suspense` 包裹时不再正常展开，现改为穿透容器、仅对真实 DOM 节点调整类名
- 修复移动端右侧小边栏仍为空白的问题：异步侧栏内容经 `Suspense` 流式加载后绕过了类名修正，现改为将 `data-mobile-right-sidebar` 标记挂在侧栏容器（真实 DOM 节点）上，使移动端展示 CSS 规则无论内容是否流式到达都能生效
- 修复发帖页移动端「功能区」按钮与论坛页「全局右侧栏」按钮外观混淆：功能区按钮改用独立图标（`SlidersHorizontal`）并移至右下角，与右侧中部的全局侧栏按钮在位置与图标上彻底区分

## [1.0.43] - 2026-08-11

### 依赖升级

- 升级 Next.js 至 16.3.0，同步升级 `@next/bundle-analyzer`、`eslint-config-next` 至 16.3.0
- 升级 markdown 渲染链路：`markdown-it` 至 14.2.0、`mermaid` 至 11.16.1
- 升级 `nodemailer` 至 9.0.5（邮件发送）
- 升级 `adm-zip` 至 0.6.0
- 升级安全/工具依赖：`dompurify` 至 3.4.13、`postcss` 至 8.5.23
- 更新 `pnpm.overrides`：新增 `@babel/core`、`linkify-it`、`nanoid`、`qs`、`undici`、`ws`、`urllib>form-data` 等解析锁定条目
- 重新解析 `pnpm-lock.yaml` 锁文件，与新版依赖保持一致

### 系统层变更

- Dockerfile 基础镜像从已 EOL 的 `node:20-bookworm-slim` 升级为 `node:24-bookworm-slim`（Node 24 LTS，支持至 2028-04，与本地开发环境一致）
- `next-env.d.ts`：Next.js 16 自动补充 `./.next/types/root-params.d.ts` 类型引用

### 构建 / 脚本改进

- `scripts/setup.ts`、`scripts/prisma-db-push.ts`：将子进程调用从 `npx` 改为 `pnpm exec`，消除 npm 误读 `.npmrc` 中 pnpm 专属配置（`node-linker`、`supported-architectures.*` 等）时产生的 `Unknown env config` 警告
- `pnpm-workspace.yaml`：显式声明 `packages: ['.']`（单包），兼容 pnpm 11 要求

### 部署配置

- `.env.example` / `docker-compose.yml`：`DATABASE_URL` 增加 `connection_limit` / `pool_timeout` 连接池参数（web / worker 各用一个池）
- `docker-compose.yml`：Redis 启动命令增加 `--maxmemory` 与 `--maxmemory-policy volatile-lru`，并新增 `REDIS_MAXMEMORY` 环境变量

## [1.0.42] - 2026-07-24

### Added

- 公共页面缓存与首屏流式渲染（Suspense + 预热页面缓存）
- Auth 展示文案可配置（showcase text）
- 插件上传转换、插件数据库迁移
- Feed 封面展示与勋章管理能力

### Changed

- 发帖编辑器大幅重构：布局、增强面板、侧边栏、全屏适配与 z-index 修复
- 富文本编辑器预览面板布局与状态管理优化

### Fixed

- 无限 feed 去重状态重置
- 用户资料页与帖子标签展示细节
- 后台日志过滤加固

### Security / CI

- 镜像发布工作流优化（清理策略、并发控制、去除 provenance/sbom）
- 图片压缩插件修复
