# AI-Search 安全与架构审查报告

- 审查对象：`/home/zws/SMB/projects/AI-Search`（Next.js 16.5 + React 19，Vercel Serverless 部署形态）
- 审查方式：只读代码走查 + 生产构建（`.next`）静态产物扫描 + 短时启动生产服务做黑盒验证（PORT=3210~3214，验证后已全部关闭）
- 审查范围：认证链路、API Key、CSRF/同源、XSS/SSRF/注入、客户端泄密、缓存与数据隔离、DoS/资源、部署面
- 约束遵守：未修改 `src/`、`tests/`、`README.md`、`package.json`；仅新增本文件；临时目录已删除

> **版本说明（2026-12-03 更新）**：本报告审查的是「含 Redis/KV 动态 Key」的旧版本。根据需求，当前版本已移除 Redis/KV、后台动态 Key 管理、持久化统计与引擎配置持久化，改为 `API_KEYS` 环境变量 + 进程内缓存/限流。因此 M1/M2 与存储配额相关结论**不再适用于当前版本**；认证、会话、CSRF、XSS/SSRF、Key 校验、安全响应头等结论仍有参考价值。当前行为以 [README.md](README.md) 为准。

---

## 一、总体结论

> **未发现「严重」级漏洞**：没有鉴权绕过、没有密钥/口令泄露、没有 RCE，也没有可利用到内网的 SSRF。
> 核心链路（会话加密、Key 哈希存储、管理端同源校验、结果渲染转义）实现正确，且有可复现证据。

**可上线结论：有条件可上线（Conditional Go）。**

| 项目 | 结论 |
| --- | --- |
| 必须修复项 | **2 项**（均为「限流可被绕过/失效」类，非鉴权绕过） |
| 建议改进项 | 13 项 |
| 可接受风险 | 9 项 |
| 已确认良好设计 | 14 项（见第四节） |

两个必须修复项的共性：**限流是本系统唯一的口令爆破/资源滥用防线，但它在 Redis 故障、多实例、可信代理解析三种情况下会静默降级**，且缺少「未鉴权请求的前置限流」。若上线形态为「Vercel + Upstash Redis + ≥16 位随机口令 + 前置 Deployment Protection」，这两项的实际风险可降到可接受；否则需先修复。

**上线前最低门槛（三选一即可显著降风险）**：
1. 绑定 Upstash Redis，并把登录限流改为「存储异常时 fail-closed」；或
2. 管理员口令使用 ≥16 位随机串（`npm run generate-secret` 级别的熵），并接受多实例下限流被放大；或
3. 前置 Vercel Deployment Protection / Cloudflare Access，使登录与管理接口不直接暴露公网。

---

## 二、必须修复（P0，共 2 项）

### M1. 登录限流可被绕过/静默失效：Redis 故障 fail-open + 内存模式每实例独立 + 依赖 `x-forwarded-for`

**位置**
- `src/lib/rate-limit.ts:27-35`（限流入口，`allowed: count <= limit`）
- `src/lib/store.ts:409-420`（Redis 版 `incrWithTtl`，异常时 `return { count: 0 }`）
- `src/lib/store.ts:166-175`（内存版计数器，进程内 `Map`）
- `src/app/api/admin/login/route.ts:30-36`（登录桶 `login:${ip}`，5 次 / 15 分钟）
- `src/lib/http.ts:49-56`（`getClientIp` 直接取 `x-forwarded-for` 首段）
- `README.md:292,319`（已声明为已知限制，但运行时没有任何强制/告警）

**证据**
```ts
// src/lib/store.ts:416-419  —— Redis 出错时把计数当成 0
} catch (error) {
  this.onError("incrWithTtl", error);
  return { count: 0, ttl: ttlSeconds };
}
// src/lib/rate-limit.ts:30  —— 0 <= 5，于是放行
allowed: count <= limit,
```
黑盒复现（生产构建，同一实例）：
- 同一 IP 连续错误摘要：第 1~5 次 `401`，第 6~7 次 `429`（限流生效，符合预期）。
- 第 6 次已 `429` 后，仅把 `X-Forwarded-For` 从 `10.9.9.9` 改成 `10.9.9.10`，立即恢复 `401` —— **限流桶完全由客户端可影响的头部决定**。

**影响**
1. **Redis 故障/超时**：`incrWithTtl` 返回 0 → 登录、Agent API、后台调试的限流**全部放行**，且无任何日志以外的告警（仅 `console.warn`）。攻击者可先打满 Redis 配额再爆破。
2. **未配置 Redis（内存模式）**：计数只在单个进程内。Vercel 每次冷启动/新实例都是新计数，攻击者并发请求即可把「5 次/15 分钟」放大为「实例数 × 5 次/15 分钟」。
3. **自托管（非 Vercel）**：若反向代理未覆写 `X-Forwarded-For`，攻击者每请求换一个伪造 IP 即可无限尝试；同理 `login:${ip}` 中的 IP 字符串未做校验，还会在 Redis 中生成无界 key。

**修复建议**
- 登录桶改为 **fail-closed**：`incrWithTtl` 失败时抛错/返回 `degraded`，登录接口返回 `503`（或 `429`），而不是放行；至少对 `login:*` 与 `key:*` 桶区分策略。
- 多实例兜底：在进程内维护一个「本实例硬上限」（如 20 次/15 分钟）作为第二道闸，避免 Redis 缺失时完全裸奔。
- 增加「连续失败 N 次后指数退避 / 临时锁定」，不完全依赖固定窗口。
- 部署文档中把「必须绑定 Redis」从建议改为登录功能的**前置条件**，或在 `/admin` 概览对 `store=memory` 显示红色告警（目前只有黄色提示，`src/app/admin/page.tsx:88-102`）。
- 自托管场景强制 `getClientIp` 只信任平台注入头（例如 `x-vercel-forwarded-for`）并校验 IP 字符合法性。

---

### M2. 匿名请求可无前置限流地放大 Redis 调用（配额/成本型 DoS，最终导致全站 API Key 鉴权失败）

**位置**
- `src/app/api/admin/session/route.ts:12-31`（**未鉴权** GET，内部调用 `getEngineSettings()` → Redis `GET ais:settings`）
- `src/lib/settings.ts:19-27` → `src/lib/store.ts:365-374`
- `src/lib/api/search-handler.ts:212`（先鉴权）→ `src/lib/keys.ts:178` → `src/lib/store.ts:319-329`（每个伪造 Key 至少 1 次 Redis `GET`，随后 1 次 `HGET`）
- `src/lib/store.ts:325-328`（Redis 异常时 `getKeyByHash` 返回 `null` → 鉴权 fail-closed）
- 无 `middleware.ts`（已确认不存在），因此没有任何全局前置限流

**证据**
```ts
// src/app/api/admin/session/route.ts:12-15 —— 无 adminGuard，匿名即可触发 Redis 读
export async function GET() {
  const session = await getAdminSession();
  const settings = await getEngineSettings();   // → Redis GET ais:settings
```
黑盒复现：
- `GET /api/admin/session`（无 Cookie）→ `200`，返回 `adminConfigured/store/engines/rateLimitPerMinute`，且每次请求都会打一次 Redis（内存模式下无外部调用，Redis 模式下是 1 条命令）。
- `GET /api/v1/search?q=x` + 任意伪造 `X-API-Key` → `401`，但每次请求都执行 1 次 `GET ais:kh:<sha256>`。

**影响**
- Upstash/Vercel KV 免费额度（典型 10k commands/天）可被几分钟内打空；额度耗尽后 `getKeyByHash` 抛错返回 `null`，**所有后台生成的 API Key 立即 401**（fail-closed），服务对 Agent 不可用；同时 M1 的登录限流也一并失效。
- 攻击成本极低：无需任何凭据，一个循环即可。

**修复建议**
- 在 `/api/v1/*` 与 `/api/admin/session` 前加**前置限流**：优先用进程内令牌桶（零外部依赖）限制每 IP 60 次/分钟，超限 `429`；Redis 只用于已鉴权请求的精确计数。
- `getEngineSettings()` 增加进程内 30~60s 缓存（引擎开关变更不要求秒级生效），把匿名路径的 Redis 调用降到近零。
- `/api/admin/session` 要么要求会话，要么裁掉 `store/engines/rateLimitPerMinute` 等非必要字段（当前 `src/app/api/admin/session/route.ts:17-31`）。
- 若使用 Vercel，建议同时开启平台级 WAF/Rate Limit 规则作为第一层。

---

## 三、建议改进（P1/P2，共 13 项）

### S1. 缺少 CSP（以及 COOP/CORP）——安全响应头只做了「基础项」
**位置**：`next.config.ts:3-9`（仅有 nosniff / X-Frame-Options / Referrer-Policy / Permissions-Policy / DNS-Prefetch / HSTS）
**证据**：黑盒 `curl -D - /login` 返回头中无 `Content-Security-Policy`、`Cross-Origin-Opener-Policy`、`Cross-Origin-Resource-Policy`。
**影响**：目前 XSS 面很小（见第四节：全站无 `dangerouslySetInnerHTML`、结果文本由 React 转义、`href` 被限制为 http(s)），CSP 属于纵深防御；但一旦未来引入富文本渲染或第三方脚本，缺少 CSP 会放大影响。
**修复建议**：增加 `default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'; object-src 'none'`（Next 内联样式需要 `'unsafe-inline'` 或 nonce），并补 `Cross-Origin-Opener-Policy: same-origin`。

### S2. `isSameOrigin` 信任 `X-Forwarded-Host`，且 docs 用它拼展示域名
**位置**：`src/lib/http.ts:78-93`（`:87-89` 取 `x-forwarded-host` 优先于 `host`）；`src/app/docs/page.tsx:47-50`
**证据**
```ts
const forwardedHost = req.headers.get("x-forwarded-host");
const host = forwardedHost ?? req.headers.get("host") ?? req.nextUrl.host;
return parsed.host === host;
```
黑盒复现：带合法会话 Cookie，同时发送 `Origin: https://evil.example` + `X-Forwarded-Host: evil.example`，写操作返回 **201**（同源校验被绕过）；去掉伪造头则返回 403。
**影响**：浏览器 JS 无法设置 `X-Forwarded-Host`（且跨域自定义头会触发预检，管理 API 无 CORS 响应，预检失败），因此**当前不可从浏览器利用**；但该实现把 CSRF 防线建立在「代理一定覆写 XFH」这一部署假设上。若前置代理透传客户端 XFH，则任何能发出「简单请求」的旧浏览器（无 `Sec-Fetch-Site`）都可能绕过。docs 页把该头拼进 curl 示例，也可能展示被污染的域名。
**修复建议**：优先用 `request.nextUrl.host`（或配置 `APP_ORIGIN` 白名单）比较；仅在明确信任代理时才读取 XFH；docs 页改用配置项或 `nextUrl.origin`。

### S3. `GET /api/admin/logout` 会清除会话（状态变更的 GET）
**位置**：`src/app/api/admin/logout/route.ts:16-21`
**证据**：`GET /api/admin/logout`（带 Cookie、`Sec-Fetch-Site: none`）返回 `405`，但响应里仍下发 `Set-Cookie: ais_session=; Max-Age=0`，会话被清空。
**影响**：登出 CSRF（低危）：顶层导航（地址栏/部分旧浏览器）可强制管理员登出；`SameSite=Lax` 允许顶层 GET 携带 Cookie，`Sec-Fetch-Site` 只在现代浏览器上兜底。
**修复建议**：GET 分支直接返回 405 且**不要**调用 `clearSessionCookie()`；仅 POST 执行登出。

### S4. 请求体无大小上限
**位置**：`src/lib/http.ts:64-72`（`await req.text()` 全量读入）
**证据**：向 `/api/admin/login` 发送 5MB JSON body，服务端在 0.11s 内读完并返回 `400`（未拒绝、未 413）。
**影响**：登录接口在读 body 之前已做限流（顺序正确），但 M1 失效时攻击者可发送超大 body 造成内存/CPU 压力；`/api/v1/search` 的 POST 在鉴权后才读 body，风险较低。
**修复建议**：按 `content-length` 拒绝 > 64KB 的请求体；或流式读取并在超过阈值时中止。

### S5. 引擎抓取没有响应体上限，且跟随任意重定向
**位置**：`src/lib/engines/http.ts:37-58`（`redirect: "follow"` + `await response.text()`）
**证据**：`fetch` 未设置 `redirect: "manual"`，也未检查 `content-length`/累计字节数；`fetchText` 直接 `response.text()`。
**影响**：上游（含 `SEARXNG_URL` 指向的公共实例）返回超大页面会阻塞事件循环/耗尽内存；若上游被攻陷或配置为开放重定向，`follow` 可能把请求带到非预期主机（含内网地址），构成受限 SSRF 面。
**修复建议**：`redirect: "manual"` 并只允许白名单主机；按 `content-length` 与流式累计字节双重截断（如 2MB）；对 `SEARXNG_URL` 增加协议/主机校验。

### S6. `/api/admin/session` 未鉴权即返回运行态信息
**位置**：`src/app/api/admin/session/route.ts:12-31`
**证据**：匿名请求返回 `adminConfigured:true`、`store:{mode,persistent,dynamicKeys}`、完整引擎列表、`rateLimitPerMinute`、`version`、`siteName`。
**影响**：信息收集（是否配置管理员、是否 Redis、限流阈值），配合 M2 成为放大器；本身不致命。
**修复建议**：要求会话；或只保留 `{authenticated:boolean}`，其余字段在登录后再返回。

### S7. `/api/v1/engines` 把 `store.lastError` 暴露给任意持 Key 者
**位置**：`src/app/api/v1/engines/route.ts:33-39`；`src/lib/store.ts:276-279`（`lastError` 记录 Redis 错误文本）
**影响**：可能泄露 Redis 侧错误细节（HTTP 状态、Upstash 错误串），对内部人/Agent 属不必要暴露。
**修复建议**：公开 API 只返回 `{mode, persistent, dynamicKeys}`，`lastError` 仅管理端可见。

### S8. 会话不可吊销、`iat` 未校验、Cookie 无 `__Host-` 前缀
**位置**：`src/lib/session.ts:24-39`（只校验 `sub/v/iat 类型/exp`）、`src/lib/session.ts:47-61`（Cookie 选项）、`src/lib/session.ts:68-71`（登出只清 Cookie）
**证据**
- 用同一 `SESSION_SECRET` 自造 `iat=now+24h` 的 token → `200`（**未来签发时间被接受**，`:32-34` 未校验 `iat`）。
- 过期 token → `401`；`sub:"user"` → `401`（这两项校验正确）。
- 登出后复用登出前的旧 token → **仍 `200`**（无服务端吊销）。
- Set-Cookie 实测：`ais_session=...; Path=/; Expires=...; Max-Age=43200; Secure; HttpOnly; SameSite=lax`。
**影响**：Cookie 被窃取后，在 `ADMIN_SESSION_HOURS`（默认 12h）内无法通过「退出登录」作废；`__Host-` 前缀缺失使子域注入 Cookie 成为可能（若未来有多子域部署）。
**修复建议**：Cookie 名改为 `__Host-ais_session`（需 `Path=/`、`Secure`、无 Domain，当前条件已满足）；校验 `iat <= now + 60s`；如需可吊销，增加「会话版本号」存 Redis（改密码/登出即失效）。

### S9. 登录限流把「成功登录」和「格式错误请求」也计入配额；无 XFF 时共用 `unknown` 桶
**位置**：`src/app/api/admin/login/route.ts:30`（先限流，后校验 body）、`src/lib/http.ts:55`（缺头时返回 `"unknown"`）
**证据**：每次登录（含成功、含 `p` 格式非法）都消耗一次配额；所有无 XFF 的客户端共享 `login:unknown` 桶。
**影响**：同一 NAT 后管理员 15 分钟内成功登录 5 次即被锁；攻击者可用 5 个垃圾请求把同出口 IP 的管理员锁死 15 分钟（自伤型 DoS）。
**修复建议**：只对「校验失败」计数（成功时回退计数）；对 `unknown` 桶单独设更严格策略或直接拒绝；考虑加「已登录则跳过限流」。

### S10. API Key 过期时间更新缺少校验（`expiresAt` 任意数字，`0` 等于永不过期）
**位置**：`src/app/api/admin/keys/[id]/route.ts:29-32`；`src/lib/keys.ts:128-130`；`src/lib/keys.ts:181`（`record.expiresAt && record.expiresAt <= Date.now()`）
**证据**：`PATCH {"expiresAt": 0}` 会被写入；因为 `0` 为假值，过期判断被跳过 → 变成永不过期。负数/极大值同样被接受。
**影响**：仅管理员可触发，属正确性/审计问题：可能出现「显示已过期时间但实际永久有效」的 Key。
**修复建议**：限定 `expiresAt` 为 `null` 或 `[now, now+3650d]` 区间；过期判断改为 `record.expiresAt != null && record.expiresAt <= Date.now()`。

### S11. `lang` 参数无长度上限；限流 Redis key 含未校验的客户端字符串
**位置**：`src/lib/search/aggregate.ts:53-58`（正则允许多段，无长度限制）；`src/lib/rate-limit.ts:25`（`ais:rl:${bucket}:${windowStart}`，`bucket` 含 IP 原串）
**证据**：`normalizeLang` 只做正则匹配，未截断；`getClientIp` 返回值未校验字符/长度即拼入 Redis key。
**影响**：超长 `lang` 会拼进上游引擎 URL（受 Node URL 长度限制，影响有限）；若 XFF 可伪造，会生成无界 Redis key（内存/命令数放大）。
**修复建议**：`lang` 截断到 16 字符；IP 只保留合法字符（IPv4/IPv6 正则）并截断到 45 字符；非法则归入 `unknown`。

### S12. 认证 / CSRF / 限流路径缺少自动化测试
**位置**：`tests/`（现有 33 个用例覆盖 crypto/keys/store/env/rank/engines，`grep` 无 route handler、session、csrf 相关用例）
**影响**：本次发现的 M1/S3/S10 都属于「逻辑回归」型缺陷，没有测试兜底，后续重构易复发。
**修复建议**：补充 `verifySessionToken`（过期/未来 iat/错误 sub/篡改）、`isSameOrigin`（无 Origin、跨站、XFH 伪造）、`rateLimit`（存储异常 fail-closed）、登录路由（503/401/429 与固定延迟）等用例。

### S13. 搜索请求尾部同步等待 Redis 写入，Redis 慢时叠加延迟
**位置**：`src/lib/search/aggregate.ts:223-233`（`await cacheSet` + `await recordSearchStats`，后者 `bumpStats` 超时 3s/2.5s）
**影响**：非安全问题，但持 Key 者可放大 Redis 超时对响应时间的影响；`maxDuration=60` 下极端情况会逼近函数超时。
**修复建议**：缓存写入与统计改为 `void`（不阻塞响应）或加 `Promise.race` 短超时。

---

## 四、已确认良好的设计（简短）

1. **口令链路自洽**：浏览器 `SHA-256(password)`（`src/components/login/login-form.tsx:12-21`）→ 服务端 `scrypt(摘要)` 比对（`src/app/api/admin/login/route.ts:59-61` + `src/lib/crypto.ts:61-78`），`hash-password` 脚本同源实现（`scripts/hash-password.mjs:21-34`），实测正确摘要 `200`、错误摘要 `401`。
2. **会话加密正确**：AES-256-GCM，密钥 `SHA-256(SESSION_SECRET)`，随机 12 字节 IV + 认证标签（`src/lib/crypto.ts:94-120`）；篡改 Cookie 末位 → `401`，过期 → `401`，`sub≠admin` → `401`。
3. **Cookie 属性齐全**：`HttpOnly; Secure(prod); SameSite=Lax; Path=/; Max-Age=ADMIN_SESSION_HOURS*3600`，且 `Max-Age` 与 token `exp` 一致（`src/lib/session.ts:47-61`），实测头完全符合。
4. **SESSION_SECRET 缺失/过短行为正确**：登录返回 **503** 而非 500（实测 `session_not_configured`，含可操作提示），旧 Cookie 在密钥缺失时 fail-closed（`401`），`/login` 仍可渲染。
5. **管理端鉴权覆盖完整**：所有 `/api/admin/**` 写操作均经 `adminGuard(req,{mutation:true})`（`keys` POST、`keys/[id]` PATCH/DELETE、`engines` PUT、`test` POST），读操作也要求会话；页面 `/`、`/docs`、`/admin/*` 全部服务端重定向（实测 `/docs` → `307 /login?next=/docs`）。
6. **同源校验覆盖写操作**：`Sec-Fetch-Site: cross-site` → `403`；跨站 `Origin` → `403`；同源 `Origin` → 正常（`src/lib/http.ts:78-93`）。配合 `SameSite=Lax` 形成双层防护。
7. **管理 API 无 CORS**：实测 `/api/admin/session` 响应不含 `Access-Control-Allow-*`，跨站无法读取；`*` 仅用于公开 API/文档（`src/lib/http.ts:4-11`）。
8. **API Key 设计正确**：36 位 base62（`src/lib/crypto.ts:122-131,141-149`，熵 ≈ 209 bit）；只存 `SHA-256(plaintext)`（`src/lib/store.ts:12-24`）；明文只返回一次（`src/app/api/admin/keys/route.ts:49-59`）；列表仅展示 `sk_live_xxxx…`（`src/lib/keys.ts:41-55`）；支持停用/过期/吊销，实测停用 → `401 已被禁用`、吊销 → `401 无效`；环境变量 Key 只读（`keys/[id]/route.ts:18-22,47-51`，实测 `400 env_key_readonly`）。
9. **不接受 URL 传 Key，无残留**：`src/lib/keys.ts:146-158` 只读 `X-API-Key`/`Authorization`，注释明确说明原因；`grep -rn "api_key" src/` 无命中；实测 `?api_key=<有效 Key>` → `401 缺少 API Key`。
10. **XSS 面很小**：全仓库无 `dangerouslySetInnerHTML`/`innerHTML`/`eval`/`new Function`/`child_process`；结果以 React 文本渲染（`src/components/search/result-card.tsx:46-57`）；`href` 只能来自通过 `canonicalizeUrl`（`src/lib/search/rank.ts:35-40`，仅 http/https）与 `toAbsoluteUrl`（`src/lib/engines/parse.ts:58-69`，拒绝 `javascript:`/`data:`）的结果，聚合前还会被 `dedupeEngineResults` 过滤（`src/lib/search/aggregate.ts:65-77`）。
11. **无 SSRF 到内网**：引擎目标域名全部硬编码为公开 https（`bing.ts:73`、`duckduckgo.ts:58`、`mojeek.ts:15`、`brave.ts:26,70`、`wikipedia.ts:33`、`stackexchange.ts:28`），唯一可配置目标是服务端环境变量 `SEARXNG_URL`（`searxng.ts:30-33`），不接受用户输入；`SEARXNG_URL`/`BRAVE_API_KEY` 仅存在于服务端模块（`src/lib/env.ts:106-107`），客户端产物中无这两个字符串。
12. **Redis 命令无注入**：Upstash REST 使用 JSON 数组（`src/lib/store.ts:240-254,256-274`），键名来自 sha256/生成 id/`env_N`，无字符串拼接执行；仅 S11 提到的 IP 原串会进入 key 名。
13. **客户端无泄密**：`.next/static/**` 中未出现任何真实密钥/口令/Redis token；`ADMIN_PASSWORD`/`API_KEYS`/`KV_REST_API_*` 仅作为 UI 提示文案出现（已逐条核对上下文）；客户端组件对服务端模块全部是 `import type`（`keys-manager.tsx:6-7`、`engines-manager.tsx:5`、`result-card.tsx:3`、`search-app.tsx:9-14`），产物中无 `node:crypto`/`scrypt`/`getStore`（`getStore` 命中项为 Next 内部 `workUnitAsyncStorage.getStore()`，已核对）。
14. **部署面基础项到位**：`poweredByHeader:false`（`next.config.ts:15`，实测无 `X-Powered-By`）；HSTS/nosniff/DENY/Referrer-Policy 全站生效（实测 `/`、`/login`、`OPTIONS`）；`robots: noindex, nofollow`（`src/app/layout.tsx:12`，实测渲染出 `<meta name="robots" content="noindex, nofollow">`）；错误响应统一 5xx 泛化文案（`search-handler.ts:198-203`）。

---

## 五、可接受风险（共 9 项，需知悉）

| # | 风险 | 位置 | 说明 |
| --- | --- | --- | --- |
| A1 | 客户端摘要等价于「口令可重放」 | `login-form.tsx:12-21`、`login/route.ts:47-61` | 浏览器算 `SHA-256` 后发送，摘要本身即口令等价物。安全性不高于「明文 + TLS」，也不低于；仅在 TLS 被破或中间人可读时才有差异。属设计取舍，非缺陷。 |
| A2 | `ADMIN_PASSWORD` 明文回退 | `src/lib/env.ts:94-96`、`login/route.ts:59-61` | 实测可用（`200`）。仅影响「环境变量中存明文」，不影响登录安全强度；README 已标注不推荐生产。 |
| A3 | `randomString` 模偏差 | `src/lib/crypto.ts:128` | `bytes[i] % 58` 有轻微偏差（前 24 个字符概率略高），36 位 Key 熵仍 ≈209 bit，爆破不可行。 |
| A4 | API Key 哈希无盐 | `src/lib/crypto.ts:151-153` | Key 为高熵随机串，彩虹表/字典攻击不适用；无需加盐。 |
| A5 | 搜索缓存无用户维度 | `src/lib/search/aggregate.ts:108-130,162-178` | 缓存 key = `sha256(query+engines+lang+safe+time+page+limit)`，**不含用户/Key**。由于搜索结果本身与用户无关，不存在跨用户串数据；缓存值内含查询词，若 Redis 与其他应用共享需注意。 |
| A6 | 统计与健康检查信息量 | `src/lib/stats.ts:45-100`、`src/app/api/v1/health/route.ts:13-29` | `LOG_QUERIES` 默认 `false`（`env.ts:105`），默认不落查询词；健康检查只暴露 `version/engines/store/persistent/timestamp`。 |
| A7 | 引擎错误原文回传给调用方 | `src/lib/search/aggregate.ts:102`、`search-handler.ts:189-204` | 形如 `HTTP 403`/`请求超时（6000ms）`/`ENOTFOUND ...`，均为公开域名与状态，不含凭据；500 路径已泛化。 |
| A8 | 内存模式多实例数据不一致 | `src/lib/store.ts:107-216`、`admin/keys/route.ts:19-21` | 动态 Key/统计/限流/缓存不跨实例，README 已声明并在后台显示警告；生产建议绑定 Redis（与 M1 修复一起解决）。 |
| A9 | 无验证码/WAF/审计日志 | 全局 | 单管理员小工具定位；建议用 Vercel Deployment Protection / Cloudflare Access 兜底（README:321 已建议）。 |

---

## 六、上线前 checklist

- [ ] **M1**：登录限流在存储异常时 fail-closed（或确认已绑定 Redis + 强随机口令 + 前置访问控制）
- [ ] **M1**：确认部署环境会覆写 `X-Forwarded-For`（Vercel 默认满足；自托管需在反代显式设置）
- [ ] **M2**：为 `/api/v1/*`、`/api/admin/session` 增加前置限流；`getEngineSettings` 加进程内缓存
- [ ] 设置 `SESSION_SECRET` ≥32 字符随机串（`npm run generate-secret`），并确认不在客户端产物中出现
- [ ] 使用 `ADMIN_PASSWORD_HASH`（而非 `ADMIN_PASSWORD`），且口令 ≥16 位随机；确认 `.env.local` 中 `$` 已转义（README:73）
- [ ] 绑定 Upstash Redis（`KV_REST_API_URL`/`KV_REST_API_TOKEN`），确认 `/api/v1/health` 返回 `store:"redis", persistent:true`
- [ ] 生产环境走 HTTPS（`Secure` Cookie 生效）；确认登录后能正常跳转
- [ ] 保留 1 个 `API_KEYS` 应急 Key（Redis 故障时仍可用）
- [ ] 配置至少 2 个官方 API 引擎（`BRAVE_API_KEY` 或 `SEARXNG_URL`）作为抓取型引擎被风控时的兜底
- [ ] 关闭 `LOG_QUERIES`（默认已关），除非明确需要后台查看查询词
- [ ] **S1**：补 CSP/COOP/CORP 响应头（可与本次上线解耦，但建议尽快）
- [ ] **S3**：GET 登出分支不再清除 Cookie
- [ ] **S4/S5**：加请求体上限与引擎响应体上限
- [ ] 若对外公开部署：前置 Deployment Protection / Cloudflare Access，并开启平台级限流
- [ ] 轮换 `SESSION_SECRET` 与 `API_KEYS` 的流程已写入运维手册（改后需 Redeploy）
- [ ] 本次修复后重跑：`npx tsc --noEmit`、`npm run build`、`npm test`、生产冒烟

---

## 七、附录：验证命令与结果

### A. 静态检查

```bash
# 类型检查
node node_modules/typescript/bin/tsc --noEmit
# → 无输出，TSC_OK

# 单元测试
npm test
# → tests 33 / pass 33 / fail 0（duration ≈1.65s）
```

```bash
# 客户端产物泄密扫描（.next/static，18 个文件 / 736K）
grep -rlE 'sk_live_[A-Za-z0-9]{10,}|Bearer [A-Za-z0-9]{20,}|eyJ[A-Za-z0-9_-]{20,}' .next/static
# → 无命中（none）

for pat in SESSION_SECRET AUTH_SECRET UPSTASH scrypt "node:crypto" createHash \
           requireSessionSecret verifyPasswordHash getKeyByHash scryptSync createCipheriv; do
  grep -rl -- "$pat" .next/static
done
# → 全部无命中

grep -rl 'ADMIN_PASSWORD\|API_KEYS\|KV_REST_API' .next/static
# → 3 个 chunk 命中，逐条查看上下文均为 UI 提示文案：
#   .next/static/chunks/06ljiv9xgmlr0.js → 登录页 503 文案「请检查环境变量 ADMIN_PASSWORD_HASH / ADMIN_PASSWORD」
#   .next/static/chunks/0gxcfywfkj-7-.js → 后台提示「配置 KV_REST_API_URL / KV_REST_API_TOKEN ... 或使用 API_KEYS」
#   .next/static/chunks/2bv5e8zhm6nfs.js → 侧边栏文案「redis === i ? 'Redis 持久化' : '内存模式'」
#   → 无任何真实密钥值

grep -rl 'getStore\|node:' .next/static
# → 命中 2 处，上下文为 Next 内部实现（workUnitAsyncStorage.getStore()、{status,route,node,...}），
#   非服务端业务模块泄漏
```

```bash
# 危险 sink / URL 传 Key 残留
grep -rn "dangerouslySetInnerHTML\|innerHTML\|eval(\|new Function\|child_process\|execSync\|spawn(" src/
# → 无命中
grep -rn "api_key" src/
# → 无命中
ls src/middleware.ts src/app/middleware.ts
# → 不存在（无全局中间件，与 M2 相关）
```

### B. 黑盒验证（生产构建，`next start`，PORT=3210~3214，验证后已全部关闭）

| # | 场景 | 命令要点 | 结果 |
| --- | --- | --- | --- |
| 1 | 安全响应头 | `curl -D - /` | 307 + HSTS/nosniff/DENY/Referrer-Policy/Permissions-Policy，**无 CSP** |
| 2 | 健康检查 | `GET /api/v1/health` | `200 {"status":"ok","version":"1.0.0","engines":6,"store":"memory","persistent":false,...}` |
| 3 | 网页搜索未登录 | `GET /api/search?q=test` | `401 unauthorized` |
| 4 | 管理 API 未登录 | `GET /api/admin/keys` | `401 unauthorized` |
| 5 | 登录跨站 | POST + `Origin: https://evil.example` | `403 forbidden_origin` |
| 6 | 仅 `Sec-Fetch-Site: cross-site` | 无 Origin | `403` |
| 7 | 错误摘要 | POST 错误 64 位 hex | `401 密码错误`，耗时 ≈0.50s（含 350ms 固定延迟） |
| 8 | 正确摘要 | POST 正确 hex | `200` + `Set-Cookie: ais_session=...; Path=/; Max-Age=43200; Secure; HttpOnly; SameSite=lax` |
| 9 | 篡改 Cookie | 末位替换 | `401` |
| 10 | 写操作跨站 | 带 Cookie + 跨站 Origin | `403` |
| 11 | 写操作无 Origin（非浏览器） | 带 Cookie | `201`（设计允许，需会话） |
| 12 | 写操作同源 | 带 Cookie + 同源 Origin | `201` |
| 13 | 未登录 `/api/admin/session` | 无 Cookie | `200`，暴露 `adminConfigured/store/engines/rateLimitPerMinute`（S6/M2） |
| 14 | Agent API 缺 Key / 伪造 Key | `GET /api/v1/search` | `401 缺少 API Key` / `401 API Key 无效` |
| 15 | OPTIONS 预检 | `OPTIONS /api/v1/search` | `204` + CORS 头 |
| 16 | GET 登出 | 带 Cookie、`Sec-Fetch-Site:none` | `405` 但下发清 Cookie（S3） |
| 17 | `/docs` 未登录 | `GET /docs` | `307 → /login?next=/docs` |
| 18 | 登录限流 | 同 IP 连续 7 次错误 | 1~5 次 `401`，第 6~7 次 `429` |
| 19 | 换 `X-Forwarded-For` | 已 429 后改 IP | 恢复 `401`（**限流桶可被头部影响**，M1） |
| 20 | 伪造 `X-Forwarded-Host` | 带 Cookie + 跨站 Origin + 伪造 XFH | `201`（同源校验被绕过，S2；浏览器不可利用） |
| 21 | 过期 Token / 错误 sub / 未来 iat | 用同一 secret 自造 token | `401` / `401` / **`200`**（iat 未校验，S8） |
| 22 | 登出后复用旧 Token | 登出后重放 | **`200`**（无服务端吊销，S8） |
| 23 | Key 生命周期 | 创建 → 调用 → 停用 → 吊销 | `201` → `200`（真实搜索，引擎超时 6s）→ `401 已被禁用` → `401 无效` |
| 24 | `?api_key=` | 有效 Key 放查询串 | `401 缺少 API Key`（确认已移除） |
| 25 | 环境变量 Key 只读 | `PATCH /api/admin/keys/env_1` | `400 env_key_readonly` |
| 26 | 无 `SESSION_SECRET` | 启动后登录 | `503 session_not_configured`（**非 500**）；旧 Cookie `401`；`/login` `200` |
| 27 | 短 `SESSION_SECRET`（3 字符） | 启动后登录 | `503`「SESSION_SECRET 太短：至少需要 16 个字符」 |
| 28 | 未配置管理员口令 | 启动后登录 | `503 admin_not_configured` |
| 29 | 明文 `ADMIN_PASSWORD` 回退 | 正确摘要 | `200`（A2） |
| 30 | 5MB 请求体 | POST 登录 | `400`（0.11s，未做大小限制，S4） |
| 31 | 404/405 | `GET /api/does-not-exist`、`PUT /api/admin/login` | `404` / `405` |
| 32 | 管理 API CORS | `GET /api/admin/session` 响应头 | 无 `Access-Control-*`（良好） |
| 33 | 公开 API CORS | `GET /api/openapi.json` | `Access-Control-Allow-Origin: *`、`cache-control: public, max-age=3600` |
| 34 | robots | `GET /login` HTML | `<meta name="robots" content="noindex, nofollow">` |

### C. 环境与清理

- 所有临时服务以 `node node_modules/next/dist/bin/next start` 启动，端口 3210~3214；验证完成后已 `job_kill` 并确认 5 个端口全部不可达（`curl` 返回 `000`）。
- 临时文件（Cookie jar、构造的 token、5MB 测试体）位于 `.review-tmp/`，已删除；未触碰 `src/`、`tests/`、`README.md`、`package.json`、`.env.local`。
- 测试使用的 `SESSION_SECRET` 与 `ADMIN_PASSWORD_HASH` 仅用于本地临时进程，未写入任何文件。

---

## 八、给 Lead 的一句话摘要

> 未发现严重漏洞，鉴权/加密/Key/CSRF/渲染链路实现正确且已黑盒验证；**必须修复 2 项**——①登录限流在 Redis 故障、多实例、XFF 可伪造三种情况下会静默失效（`src/lib/store.ts:416-419` + `src/lib/rate-limit.ts:30`）；②匿名请求可无限放大 Redis 调用，配额耗尽后所有动态 Key 鉴权 fail-closed 导致全站不可用（`src/app/api/admin/session/route.ts:12-15` + `src/lib/keys.ts:178`）。若上线形态是「Vercel + Upstash + 强随机口令 + Deployment Protection」，可带风险上线并在首个迭代修复。

---

## 九、Lead 修复记录（2026-12-03，上线前）

| 编号 | 状态 | 修复内容 | 回归验证 |
| --- | --- | --- | --- |
| M1 | ✅ 已修复 | `incrWithTtl` 返回 `ok`；`rateLimit` 支持 `failClosed`；登录路由改为三层限流（实例 100/15min、IP 20/15min、Redis 5/15min）且 Redis 异常返回 `503 rate_limit_unavailable`；成功登录回退计数；`getClientIp` 只接受合法 IPv4/IPv6 字面量并截断 45 字符 | 生产构建实测：同 IP 第 6 次 `429`；4 次失败后正确密码 `200`（计数回退）；`X-Forwarded-For` 伪造字符串不再进入 Redis key |
| M2 | ✅ 已修复 | `/api/admin/session` 未登录只返回最小字段（不再读 Redis）；`getEngineSettings` 增加 30s 进程内缓存；`/api/v1/search` 前置进程内 120 次/分钟/IP 限流；无效 Key 30s 负缓存；`/api/v1/engines` 不再暴露 `store.lastError` | 匿名 session 返回 `{authenticated:false,...}`；伪造 Key 重复请求被负缓存拦截；`/api/v1/engines` 只返回 `{mode,persistent,dynamicKeys}` |
| S1 | ✅ 已修复 | 生产环境注入 CSP（`default-src 'self'`、`object-src 'none'`、`frame-ancestors 'none'` 等）与 `Cross-Origin-Opener-Policy: same-origin`；dev 不注入以免影响 HMR | 生产 `/login` 响应头实测存在 CSP/COOP |
| S2 | ✅ 已修复 | `isSameOrigin` 改用 `Host`/`nextUrl.host`，不再信任 `X-Forwarded-Host`；docs 示例域名改用 `Host` | 同源登录 `200`、跨源 `403` |
| S3 | ✅ 已修复 | `GET /api/admin/logout` 只返回 `405`，不再清 Cookie；仅 POST 登出 | 实测 `405` 且无 `Set-Cookie` |
| S4 | ✅ 已修复 | `readJsonBody` 与搜索 POST 增加 64KB 上限；超限返回 `413 payload_too_large` | 代码路径 + 类型检查 |
| S5 | ✅ 已修复 | 引擎响应流式读取并限制 2MB；`SEARXNG_URL` 校验 http/https | 单测/构建通过 |
| S6/S7 | ✅ 已修复 | 未登录 session 最小化；公开引擎接口移除 `lastError` | 见 M2 |
| S8 | ✅ 部分修复 | 会话校验增加 `iat` 未来时间（>60s）与超长有效期拒绝；Cookie 仍保留 `ais_session` 名称（未加 `__Host-`，避免本地 HTTP 开发不可用） | 新增 session 单测 6 例 |
| S9 | ✅ 已修复 | 成功登录回退 Redis 计数与本地计数 | 4 次失败 + 正确密码 `200` |
| S10 | ✅ 已修复 | `expiresAt` 只接受 null/非负数字；0/负数归一为永不过期；认证判断改为 `!= null` | 新增单测 |
| S11 | ✅ 已修复 | `lang` 截断 16 字符；IP 字面量校验与 45 字符上限 | 代码路径 |
| S12 | ✅ 已补充 | 新增 `tests/session.test.ts`（6）、`tests/rate-limit.test.ts`（3）、keys 过期归一（1），共 43 例 | `npm test` 43/43 |
| S13 | ✅ 已修复 | 缓存写入与统计并行执行 | 代码路径 |

**未在本次修复**（保留为可接受风险/后续迭代）：会话服务端吊销（需 Redis 会话版本号）、`__Host-` Cookie 前缀、引擎重定向白名单（仅做了响应体大小限制）、CSP 仍包含 `'unsafe-inline'`、自托管场景可信代理解析。

**最终验证**：`npx tsc --noEmit` exit 0；`npm run build` exit 0（Next 16.5 Turbopack，20 条路由）；`npm test` 43/43；生产构建黑盒回归通过（登录/限流/Key 生命周期/页面守卫/CSP/错误码）。
