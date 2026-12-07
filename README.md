# AI Search

> SearXNG 风格的聚合搜索引擎：多引擎并行检索 + RRF 融合去重，对外提供 Agent 可直接接入的 `web_search` API（API Key 鉴权），对内提供管理员密码登录的网页搜索、管理后台与接口文档。

- 技术栈：Next.js 16 App Router · React 19 · TypeScript 5.9 · Tailwind CSS 4 · Node ≥ 20.9
- 部署形态：Vercel Serverless（搜索路由 `maxDuration = 60`）或任意 Node 主机
- 存储：**无数据库 / 无 Redis / 无 KV**，API Key 与引擎配置全部来自环境变量
- 测试：`npm test`（59 例）

## 特性

- **16 个引擎（默认启用 12 个）**：`duckduckgo`、`bing`、`mojeek`、`sogou`、`so360`、`baidu`、`yandex`、`google`、`yahoo`、`startpage`、`qwant`、`ecosia`、`brave`、`wikipedia`、`stackexchange`、`searxng`（上游）。
- **并行 + 融合**：`Promise.all` 并行抓取，单引擎独立超时（默认 6s）；URL 规范化去重后按 RRF 排序，并做域名多样性限制（同站最多 2 条）与无词面交集结果过滤。
- **部分失败可用**：每个引擎的 `status`（`ok`/`empty`/`timeout`/`blocked`/`error`）与耗时随响应返回，`meta.degraded` 标记降级，单引擎失败不会 5xx。
- **结果质量门禁**：同域名最多 2 条；与查询无词面交集的结果丢弃；某引擎整批结果词覆盖率低于 `ENGINE_RELEVANCE_THRESHOLD` 时整批丢弃（拦截 Bing 对数据中心 IP 返回的无关推荐）。
- **四种输出**：`format=json|markdown|text|dsh`，其中 `dsh` 直接返回 DSH provider 归一化结构。
- **双通道鉴权**：Agent 用环境变量 API Key（仅请求头）；网页端「浏览器 SHA-256 → 服务端 scrypt」登录，会话 Cookie 为 AES-256-GCM。
- **零外部依赖**：搜索缓存与限流均为进程内实现；不需要部署 Redis，也不需要维护数据库。
- **安全默认**：HttpOnly / SameSite=Lax / 生产 Secure Cookie、登录限流、写操作同源校验、HSTS / CSP / COOP、Key 仅存于环境变量。

## 架构

```text
Agent / 脚本                         浏览器（管理员）
   │ X-API-Key / Bearer（仅请求头）      │ Cookie: ais_session
   ▼                                    ▼
Next.js 16 App Router（Node runtime，Turbopack 构建）
   ├─ /api/v1/search ── API Key 鉴权 + 每 Key 限流 ┐
   ├─ /api/search    ── 管理员会话 + 每 IP 限流    ├──► runSearch()
   ├─ /api/admin/*   ── 会话校验 + 写操作同源校验   ┘        │
   └─ /api/v1/health、/api/openapi.json（公开）              ▼
                        引擎适配器并行（Promise.all，单引擎超时）
              duckduckgo · bing · mojeek · sogou · so360 · baidu · yandex · google · yahoo · startpage · qwant · ecosia
              brave · wikipedia · stackexchange · searxng
                                                             │
                                                             ▼
                        URL 规范化去重 → RRF 融合（k=60）
                                                             ▼
                 json | markdown | text + meta(tookMs/cached/degraded/failedEngines)

旁路：进程内搜索缓存（默认 60s，最多 300 条） + 进程内限流（不跨实例）
配置：API_KEYS / SEARCH_ENGINES / ADMIN_PASSWORD_HASH / SESSION_SECRET 等环境变量
```

请求路径：鉴权 → 限流 → 参数校验 → 读缓存 → 引擎并行 → 去重融合 → 写缓存 → 序列化。

## 快速开始

前置：Node.js ≥ 20.9（跑测试需 ≥ 22.18）。

```bash
npm install
npm run hash-password -- "你的密码"     # 生成 ADMIN_PASSWORD_HASH（密码至少 8 位）
npm run generate-secret                 # 生成 SESSION_SECRET
```

写入 `.env.local`（**哈希中的 `$` 必须转义成 `\$`**，原因见下方说明）：

```dotenv
ADMIN_PASSWORD_HASH="scrypt\$16384\$8\$1\$<salt>\$<hash>"
SESSION_SECRET="<generate-secret 的输出>"
API_KEYS="sk_live_local_dev_xxx"
```

一条命令追加（自动转义）：

```bash
npm run hash-password -- "你的密码" 2>/dev/null | grep '^ADMIN_PASSWORD_HASH' | sed 's/\$/\\$/g' >> .env.local
npm run generate-secret 2>/dev/null | grep '^SESSION_SECRET' >> .env.local
```

启动并验证：

```bash
npm run dev        # http://localhost:3000
curl -s http://localhost:3000/api/v1/health
# {"status":"ok","version":"1.0.0","engines":6,"timestamp":...}

curl -s "http://localhost:3000/api/v1/search?q=next.js&limit=3" \
  -H "X-API-Key: sk_live_local_dev_xxx"
```

未登录访问 `/`、`/admin`、`/docs` 会跳转 `/login?next=...`；登录后即可搜索与管理。

> **为什么要转义 `$`**：Next.js 加载 `.env*` 时会做 dotenv 变量展开，`scrypt$16384$8$1$<salt>$<hash>` 里的 `$16384` 会被当成变量替换为空串，哈希被破坏，登录永远提示「密码错误」。写成 `\$` 后会被还原为 `$`。**Vercel 控制台的环境变量不做展开，粘贴原始值（不要带反斜杠）**。
>
> 单引号包裹**不能**阻止展开；Windows PowerShell 用户请在编辑器中手动把 `$` 替换为 `\$`。

## 环境变量

所有变量在请求期读取（进程内缓存），不在构建期抛错——缺密钥时 `next build` 仍会成功，问题在请求时以明确错误暴露。

| 变量 | 必填 | 默认值 | 说明 |
| --- | --- | --- | --- |
| `ADMIN_PASSWORD_HASH` | **必填**（与 `ADMIN_PASSWORD` 二选一） | — | `scrypt$N$r$p$salt$hash`，由 `npm run hash-password` 生成 |
| `ADMIN_PASSWORD` | 备选（仅本地调试） | — | 明文；服务端用 `SHA-256(明文)` 与浏览器摘要比对 |
| `SESSION_SECRET` | **必填**（登录需要） | — | ≥ 16 字符（建议 32+），AES-256-GCM 会话密钥；别名 `AUTH_SECRET` |
| `API_KEYS` | **必填**（Agent 接入） | 空 | 逗号/空格/换行分隔，多个 Agent 建议一 Key 一个；修改后需 Redeploy |
| `SEARCH_ENGINES` | 可选 | `sogou,so360,baidu,bing,google,yahoo,startpage,qwant,ecosia,yandex,wikipedia,stackexchange` | 默认启用引擎；修改后需 Redeploy |
| `ENGINE_RELEVANCE_THRESHOLD` | 可选 | `0.8` | 引擎整批结果词覆盖率低于该值时整批丢弃，0.5–1.0 |
| `SEARXNG_ENGINES` | 可选 | 空 | 只请求 SearXNG 实例中的指定引擎，如 `yandex,google,brave` |
| `DEFAULT_LANGUAGE` | 可选 | `zh-CN` | BCP-47，影响 DDG 区域 / Bing 语言 / Wikipedia 语言站 |
| `ENGINE_TIMEOUT_MS` | 可选 | `6000` | 单引擎超时，1000–20000（越界钳制） |
| `SEARCH_CACHE_TTL` | 可选 | `60` | 进程内结果缓存秒数，0–3600；`0` 关闭 |
| `SUMMARY_TOP_N` | 可选 | `5` | `format=dsh` 时抓取正文的结果数，1–10 |
| `SUMMARY_MAX_CHARS` | 可选 | `600` | 每条 `summary` 字符上限，200–1200 |
| `SUMMARY_TIMEOUT_MS` | 可选 | `2500` | 单页抓取超时（毫秒），800–6000 |
| `RATE_LIMIT_PER_MINUTE` | 可选 | `30` | 每 API Key 每分钟请求上限，1–600（进程内计数） |
| `ADMIN_SESSION_HOURS` | 可选 | `12` | 管理员会话有效期（小时），1–168 |
| `BRAVE_API_KEY` | 可选 | — | 配置后 `brave` 走官方 API；还需加入 `SEARCH_ENGINES` |
| `SEARXNG_URL` | 可选 | — | 启用 `searxng` 上游；还需加入 `SEARCH_ENGINES` |
| `SITE_NAME` | 可选 | `AI Search` | 页面/后台显示名 |

补充：空字符串等同未配置；布尔只认 `1/true/yes/on`；数值非法或越界会被钳制。另有构建期内联变量 `NEXT_PUBLIC_APP_NAME`（默认 `AI Search`，只影响 `<title>`，需重新构建）。优先级：`SESSION_SECRET` > `AUTH_SECRET`；`ADMIN_PASSWORD_HASH` > `ADMIN_PASSWORD`。

## Vercel 部署

1. **导入仓库**：Vercel → Add New → Project → 选择 Git 仓库 → Import。Framework Preset 自动识别 Next.js，Install `npm install`、Build `npm run build`、Output `.next` 保持默认。
2. **Node 版本**：Project Settings → General → Node.js Version 选 `22.x`（要求 ≥ 20.9）。
3. **环境变量**（Settings → Environment Variables，Production 与 Preview 都配）：
   - `ADMIN_PASSWORD_HASH`：`npm run hash-password` 的**原始输出**（`$` 不转义、不带外层引号）
   - `SESSION_SECRET`：`npm run generate-secret` 的输出
   - `API_KEYS`：至少 1 个，格式 `sk_live_xxx`；多个用逗号/换行分隔
   - 可选：`SEARCH_ENGINES`、`DEFAULT_LANGUAGE`、`RATE_LIMIT_PER_MINUTE`、`BRAVE_API_KEY`、`SEARXNG_URL`、`SITE_NAME`
4. **部署**：不需要 Redis/KV/数据库。点 Deploy 后访问 `/login`，登录后到 `/admin` 检查配置。
5. **修改配置**：环境变量修改后必须 **Redeploy**；`API_KEYS` / `SEARCH_ENGINES` 都是部署级配置。

注意事项：

- 改 `SESSION_SECRET` 会让所有管理员会话失效。
- Vercel 上 `NODE_ENV=production`，Cookie 带 `Secure`，必须走 HTTPS（默认提供）。
- `.env.local` 不会上传，变量都要在控制台配置。
- 抓取型引擎可能被数据中心 IP 风控，见 [搜索引擎与风控](#搜索引擎与风控)。
- 可用 Deployment Protection / Cloudflare Access 保护 `/login`、`/admin`、`/api/admin/*`。

## API 使用

### 鉴权

API Key **只接受请求头**，两种写法等价：

```http
X-API-Key: sk_live_xxxxxxxx
Authorization: Bearer sk_live_xxxxxxxx
```

不支持 `?api_key=` 查询参数（避免密钥进入访问日志、代理日志与 `Referer`）。Key 来源：环境变量 `API_KEYS`（逗号/空格/换行分隔）。鉴权失败返回 `401` 并带 `WWW-Authenticate: Bearer realm="ai-search", header="X-API-Key"`。

### 接口一览

| 方法 | 路径 | 鉴权 | 说明 |
| --- | --- | --- | --- |
| `GET`/`POST` | `/api/v1/search` | API Key | 聚合搜索（Agent 接口） |
| `GET`/`POST` | `/api/search` | 管理员会话 | 网页端搜索，每 IP 60 次/分钟 |
| `GET` | `/api/v1/engines` | API Key | 引擎列表、可用/启用状态 |
| `GET` | `/api/v1/health` | 无 | 健康检查（版本、可用引擎数） |
| `GET` | `/api/openapi.json` | 无 | OpenAPI 3.1 规范（`servers` 为当前 origin） |

管理端接口：`/api/admin/login`、`logout`、`session`、`keys`（GET）、`engines`（GET）、`test`（POST）；写操作额外要求同源。

### 参数（GET 查询串 / POST JSON）

| 参数 | 类型 | 默认 | 说明 |
| --- | --- | --- | --- |
| `q` | string | — | **必填**，查询词，最长 400 字符（别名 `query`） |
| `limit` | integer | `10` | 返回条数 1–30（别名 `num`） |
| `page` | integer | `1` | 页码 1–10，按引擎分页（别名 `pageno`） |
| `engines` | string | `SEARCH_ENGINES` | 逗号分隔，`all` = 全部已启用引擎（别名 `engine`）。**只在已启用引擎中筛选**：未启用的会被忽略，全部不可用返回 `400 no_engines`；后台「测试」不受限制 |
| `lang` | string | `DEFAULT_LANGUAGE` | BCP-47（别名 `language`），格式非法回退默认值 |
| `safesearch` | integer | `1` | `0` 关闭 / `1` 中等 / `2` 严格（别名 `safe_search`，也接受 `off`/`moderate`/`strict`） |
| `time_range` | string | 不限 | `day`/`week`/`month`/`year`（别名 `timeRange`、`freshness`） |
| `format` | string | `json` | `json`/`markdown`（`md`）/`text`（`txt`、`plain`）/`dsh`（DSH provider 归一化） |
| `no_cache` | boolean | `false` | 跳过**读取**进程内缓存（本次结果仍会刷新缓存） |

POST 请求体字段与查询参数一致，`engines` 可传字符串或字符串数组；同时存在时请求体字段优先。

### 示例

```bash
# GET
curl -s "https://your-domain/api/v1/search?q=next.js%20app%20router&limit=5" \
  -H "X-API-Key: sk_live_xxx"

# POST（结构化传参）
curl -s -X POST "https://your-domain/api/v1/search" \
  -H "X-API-Key: sk_live_xxx" -H "Content-Type: application/json" \
  -d '{"q":"vector database","limit":5,"engines":["bing","wikipedia"]}'

# Markdown 输出（直接喂给 LLM）
curl -s "https://your-domain/api/v1/search?q=rust%20async&format=markdown" \
  -H "Authorization: Bearer sk_live_xxx"
```

```ts
const res = await fetch("https://your-domain/api/v1/search?q=next.js&limit=5",
  { headers: { "X-API-Key": process.env.AI_SEARCH_KEY! } });
const data = await res.json();   // results / engines / meta
```

```python
import os, requests
res = requests.get("https://your-domain/api/v1/search", params={"q": "next.js", "limit": 5},
                   headers={"X-API-Key": os.environ["AI_SEARCH_KEY"]}, timeout=30)
```

### 响应（JSON）

```json
{
  "query": "next.js app router",
  "results": [
    {
      "title": "App Router | Next.js",
      "url": "https://nextjs.org/docs/app",
      "snippet": "The App Router uses React Server Components ...",
      "engines": ["bing", "duckduckgo"],
      "score": 0.0321
    }
  ],
  "engines": [
    { "id": "bing", "name": "Bing", "status": "ok", "count": 10, "tookMs": 388 },
    { "id": "mojeek", "name": "Mojeek", "status": "blocked", "count": 0, "tookMs": 180, "error": "HTTP 403" }
  ],
  "meta": {
    "requestId": "req_9f2c4a1b7d3e5f60", "tookMs": 640, "total": 10,
    "page": 1, "limit": 10, "cached": false, "degraded": true,
    "failedEngines": ["mojeek"], "enginesRequested": ["bing", "mojeek"],
    "timestamp": 1764729600000, "version": "1.0.0"
  }
}
```

- `results[].score`：RRF 融合分，只用于同一响应内排序；`engines` 表示被哪些引擎命中。
- `meta.cached`：命中进程内缓存时为 `true`（`tookMs` 为首次抓取耗时）；`meta.degraded`/`failedEngines`：有引擎失败时标记，结果仍可用。
- `X-Request-Id` 响应头回传请求 ID（客户端传入 ≤64 字符时原样回传）。

### DSH 适配（format=dsh）

DSH 的 `web_search` 工具通过 provider 插件取数，provider 的返回值是归一化结构：

```ts
// dsh-web 的 WebSearchResult
{
  content?: string,
  sources: { url: string; title?: string; snippet?: string; summary?: string; publishedAt?: string }[],
  truncated: boolean
}
```

本服务加 `format=dsh` 后直接返回该结构，DSH provider 插件可以原样透传，不需要在 DSH 端做字段映射：

```json
{
  "sources": [
    {
      "url": "https://nextjs.org/docs/app",
      "title": "App Router | Next.js",
      "snippet": "The App Router uses React Server Components ...",
      "publishedAt": "2025-12-01T10:00:00.000Z"
    }
  ],
  "truncated": false
}
```

- `summary` 来自服务端抓取的 Top N 结果页正文（默认 Top 5、每条 600 字符、单页 2.5s 超时）；抓取失败/非 HTML/超时会自动回退为引擎 snippet。
- `content` 省略：本服务不生成综合答案；DSH 的 `content` 是可选字段，工具层仍会渲染 `Sources:` 列表。
- `truncated` 固定为 `false`：截断由 DSH 的 seam 按 `maxResults` 统一处理。
- DSH provider 插件只需把 `WebSearchRequest.query` / `maxResults` 映射到本接口的 `q` / `limit`，并携带 `X-API-Key`。
- 可通过 `SUMMARY_TOP_N` / `SUMMARY_MAX_CHARS` / `SUMMARY_TIMEOUT_MS` 调整；摘要按 URL 缓存 10 分钟，不跨实例。

对比本机 Tavily：DSH 的 Tavily provider 会把 Tavily 原始响应 `{answer?, results:[{title,url,content,published_date}]}` 映射成上面的 `{content?, sources, truncated}`；`format=dsh` 直接产出同一层结构，因此 DSH 侧看到的结果格式与使用 Tavily 时一致。

### Markdown / 纯文本

`format=markdown`（`text/markdown; charset=utf-8`）：

```markdown
# 搜索结果：test

1. [Speedtest by Ookla](https://www.speedtest.net/)
   测速工具……
   - 来源引擎：bing · 相关度：0.0224

---
_共 1 条结果，耗时 6002ms，引擎状态：duckduckgo:error(0), bing:ok(10), mojeek:blocked(0)_
```

`format=text`（`text/plain; charset=utf-8`）为无 Markdown 标记的纯文本列表。两者均带 `cache-control: no-store` 与 `X-Request-Id`、`X-RateLimit-*` 头。

### 错误码

```json
{ "error": { "code": "unauthorized", "message": "缺少 API Key：请通过 X-API-Key 或 Authorization: Bearer <key> 传递" },
  "meta": { "timestamp": 1764729600000, "requestId": "req_..." } }
```

| 状态 | `code` | 场景 |
| --- | --- | --- |
| 400 | `invalid_query` | 查询词为空或超过 400 字符 |
| 400 | `no_engines` | 请求的引擎全部未启用/未配置 |
| 400 | `invalid_request` | POST 请求体不是合法 JSON |
| 413 | `payload_too_large` | 请求体超过 64KB |
| 401 | `unauthorized` | Key 缺失 / 无效 |
| 403 | `forbidden_origin` | 管理端写操作同源校验失败 |
| 429 | `rate_limited` | 超过配额，带 `Retry-After` |
| 500 | `internal_error` | 服务内部异常 |
| 503 | `admin_not_configured` / `session_not_configured` | 未配置管理员密码 / `SESSION_SECRET` 缺失或过短（仅登录接口） |

### 限流

| 场景 | 桶 | 默认配额 |
| --- | --- | --- |
| Agent 搜索 | `key:<keyId>` | `RATE_LIMIT_PER_MINUTE`（30）次/分钟 |
| 网页端搜索 | `web:<ip>` | 60 次/分钟 |
| 后台调试 | `admin-test:<ip>` | 20 次/分钟 |
| 管理员登录 | `login:<ip>` | 5 次/15 分钟（另有实例级 100 次/15 分钟总闸） |

固定窗口、**进程内**计数；响应头 `X-RateLimit-Limit`、`X-RateLimit-Remaining`、`X-RateLimit-Reset`，超限返回 `429` + `Retry-After`。多实例部署时每个实例独立计数，实际配额约为「实例数 × 配置值」。

### CORS 与 OpenAPI

搜索接口返回 `Access-Control-Allow-Origin: *`，允许 `Content-Type, Authorization, X-API-Key, X-Request-Id`，暴露 `X-Request-Id`、`X-RateLimit-*`、`Retry-After`，`OPTIONS` 返回 `204`。`/api/openapi.json` 提供 OpenAPI 3.1 规范，可直接导入 Postman / Apifox / 代码生成器。

## 管理后台

| 页面 | 功能 |
| --- | --- |
| `/login` | 密码 → 浏览器 SHA-256 → `POST /api/admin/login`；每 IP 15 分钟 5 次；失败固定延迟 350ms；未配置密码显示提示 |
| `/` | 搜索页：引擎 chips、安全搜索/时间范围/每页条数筛选、分页（最多 10 页）、最近搜索（localStorage 6 条）、`/` 快捷键聚焦 |
| `/admin` | 配置概览、部署检查、引擎状态、快速接入 curl |
| `/admin/keys` | 只读展示环境变量 Key 的掩码、来源、权限；提供新增/轮换操作说明 |
| `/admin/engines` | 只读展示 `SEARCH_ENGINES` 启用列表、引擎可用性与连通性测试 |
| `/docs` | 鉴权、参数表、curl/JS/Python/Markdown 示例、响应结构、Function Calling 示例、错误码、引擎说明 |

## API Key 管理（环境变量模式）

本版本刻意不引入 Redis/KV：API Key 只来自 `API_KEYS` 环境变量，管理后台只读展示掩码。

| 能力 | 环境变量模式 |
| --- | --- |
| 多个 Key | ✅ 逗号/空格/换行分隔 |
| 每个 Agent 独立 Key | ✅ 建议这样做 |
| 按 Key 限流 | ✅ 进程内计数 |
| 后台生成 / 停用 / 吊销 | ❌ 需修改环境变量并 Redeploy |
| 按 Key 用量统计 | ❌ 不提供 |
| 持久化 | ✅ 环境变量由 Vercel 管理 |
| 部署成本 | ✅ 零额外服务 |

**新增 / 轮换步骤**：

1. 生成随机 Key，例如：`node -e "console.log('sk_live_'+require('crypto').randomBytes(24).toString('base64url'))"`；
2. 在 Vercel → Settings → Environment Variables 编辑 `API_KEYS`；
3. 保存后 Redeploy；
4. 把新 Key 分发给 Agent，从变量中移除旧 Key 并再次 Redeploy 即完成吊销。

**取舍**：环境变量模式简单、零依赖，但没有按 Key 的统计与单独吊销；如果后续需要这些能力，再引入 Upstash Redis 等外部存储并扩展 `src/lib/keys.ts` 即可。

## 安全设计

**登录链路**：浏览器 WebCrypto 计算 `SHA-256(密码)` → 只发送 64 位十六进制摘要 → 服务端 `verifyPasswordHash` 解析 `scrypt$N$r$p$salt$hash`（`N=16384, r=8, p=1, keylen=32`，16 字节随机盐，参数越界直接拒绝）→ `timingSafeEqual` 比对 → 失败固定延迟 350ms → 成功签发会话。明文密码不出浏览器、不落库、不进日志。

**会话 Cookie**：`ais_session`，值 `v1.<iv>.<tag>.<ciphertext>`，密钥为 `SHA-256(SESSION_SECRET)`，AES-256-GCM（12 字节随机 IV，认证标签防篡改）；载荷 `{sub:"admin", iat, exp, v:1}`；`HttpOnly`、`SameSite=Lax`、`Path=/`、`Max-Age = ADMIN_SESSION_HOURS × 3600`，`Secure` 仅在 `NODE_ENV=production` 开启。轮换 `SESSION_SECRET` = 全量登出。

**API Key**：只存于环境变量；请求头定时安全比较；后台仅展示前 12 位掩码；不接受 URL 查询参数传 Key。

**限流与 CSRF**：按 Key / IP 的进程内固定窗口限流；登录接口有每 IP 5 次/15 分钟 + 实例级 100 次/15 分钟双闸；管理端写操作校验 `Sec-Fetch-Site` 与 `Origin` 同源，配合 `SameSite=Lax`；登出只接受 `POST`。

**安全响应头**（`next.config.ts`，全站生效）：`Strict-Transport-Security: max-age=31536000; includeSubDomains`、生产环境 `Content-Security-Policy`（`default-src 'self'`、`object-src 'none'`、`frame-ancestors 'none'` 等）与 `Cross-Origin-Opener-Policy: same-origin`、`X-Content-Type-Options: nosniff`、`X-Frame-Options: DENY`、`Referrer-Policy: strict-origin-when-cross-origin`、`Permissions-Policy: camera=(), microphone=(), geolocation=()`、`X-DNS-Prefetch-Control: off`。

页面 `metadata` 设置 `robots: noindex, nofollow`；`X-Powered-By` 已关闭。

**已知限制**：单管理员（无多用户/角色/审计）；会话无法单独吊销（轮换 `SESSION_SECRET` 全量失效）；API Key 无法在后台单独吊销，只能改环境变量 + Redeploy；限流为进程内计数，多实例部署时实际配额会放大，且依赖 `x-forwarded-for`（需可信代理，Vercel 由平台覆写）；无验证码/WAF；抓取型引擎受目标站点条款与风控约束。

**加固建议**：前置 Cloudflare Access / Vercel Deployment Protection；`SESSION_SECRET` ≥32 字符并定期轮换；为每个 Agent 分配独立 Key；监控引擎成功率；强制 HTTPS。

## 搜索引擎与风控

| id | 名称 | 模式 | 需要变量 | 默认启用 | 说明 |
| --- | --- | --- | --- | --- | --- |
| `duckduckgo` | DuckDuckGo | `html` | — | ✅ | 抓取 `html.duckduckgo.com`，按 `lang` 选区域 |
| `bing` | Bing | `html` | — | ✅ | 抓取 `www.bing.com/search` 的 RSS 输出；数据中心 IP 可能返回脏数据，由整批相关性门禁丢弃 |
| `mojeek` | Mojeek | `html` | — | ✅ | 独立索引；部分数据中心出口会被 403/风控 |
| `sogou` | 搜狗 | `html` | — | ✅ | 抓取 `www.sogou.com/web`，国内出口可用，中文内容覆盖较好 |
| `so360` | 360 搜索 | `html` | — | ✅ | 抓取 `m.so.com/s` 移动版，国内出口可用 |
| `baidu` | 百度 | `html` | — | ✅ | 抓取 `www.baidu.com/s`，国内出口可用；数据中心 IP 可能触发安全验证 |
| `yandex` | Yandex | `html` | — | ✅ | 抓取 `yandex.com/search`；海外出口可能可用 |
| `google` | Google | `html` | — | ✅ | 抓取 `google.com/search`；部分出口要求 JS/同意页，可能 blocked |
| `yahoo` | Yahoo | `html` | — | ✅ | 抓取 `search.yahoo.com`；部分出口 500/风控 |
| `startpage` | Startpage | `html` | — | ✅ | 抓取 `startpage.com`；Anubis 挑战可能 blocked |
| `qwant` | Qwant | `api` | — | ✅ | 调用 Qwant JSON API；数据中心 IP 可能 403 |
| `ecosia` | Ecosia | `html` | — | ✅ | 抓取 `ecosia.org`；可能被 Firewall 403 |
| `brave` | Brave Search | `html`→`api` | `BRAVE_API_KEY`（可选） | ❌ | 未配 Key 时抓网页（易被风控），配 Key 后走官方 API；需加入 `SEARCH_ENGINES` |
| `wikipedia` | Wikipedia | `api` | — | ✅ | MediaWiki 官方 API，按 `lang` 选语言站，最稳定 |
| `stackexchange` | Stack Overflow | `api` | — | ✅ | Stack Exchange 官方 API 2.3，配额按 IP |
| `searxng` | SearXNG 上游 | `upstream` | `SEARXNG_URL` | ❌ | 转发到自建实例 `/search?format=json`；需加入 `SEARCH_ENGINES` |

引擎状态：`ok`（有结果）、`empty`（成功但无结果）、`timeout`（超时）、`blocked`（HTTP 403/429 或验证码页）、`error`（网络/解析失败，或整批结果相关性过低被丢弃）。

**SearXNG 可用引擎**：官方当前支持 **261 个引擎，默认启用 80 个**（见 [Configured Engines](https://docs.searxng.org/user/configured_engines.html)）。通用 web 类包括 `bing`、`brave`、`duckduckgo`、`google`、`qwant`、`yahoo`、`yandex`、`yep`、`baidu`、`360search`、`sogou`、`quark`、`startpage`、`seznam`、`naver` 等；`yandex` 默认是 `disabled: true`，需要在自建实例的 `settings.yml` 里启用，并用 `SEARXNG_ENGINES=yandex,...` 让本服务只请求它。SearXNG 实例必须开启 `formats: [html, json]`。

**Vercel / EdgeOne 数据中心 IP 被风控**：抓取型引擎可能 403/429、返回验证码页，或返回与查询无关的推荐结果。服务端会过滤与查询没有任何词面交集的结果，并限制同站结果数量，但仍可能出现「结果偏少 / 只剩 Stack Overflow」；表现为 `degraded: true`、多个引擎 `blocked` 或 `filtered` 计数。应对：① 配 `BRAVE_API_KEY` 走官方 API（最省事）；② 自建 SearXNG 并配 `SEARXNG_URL`（用自己 VPS 出网，最可控）；③ 保留官方 API 引擎冗余；④ 调小 `ENGINE_TIMEOUT_MS`、增大 `SEARCH_CACHE_TTL`；⑤ 高稳定要求改 VPS 自托管。`blocked` 属正常现象——设计上就是多引擎冗余、部分失败仍可用。

## 项目结构

```text
src/app/         page.tsx（搜索）· login · docs · admin/{概览,keys,engines}
src/app/api/     v1/{search,engines,health} · search · suggest · openapi.json · admin/*
src/components/  admin · docs · login · search · ui
src/lib/         api/ · engines/（7 个适配器）· search/（aggregate,rank）
                 crypto · env · session · session-token · keys · settings
                 cache · rate-limit · http · format · openapi · constants
scripts/         hash-password.mjs · generate-secret.mjs
tests/           register.mjs · ts-loader.mjs · *.test.ts
根目录           .env.example · next.config.ts · package.json · tsconfig.json
```

## 脚本与测试

| 命令 | 作用 |
| --- | --- |
| `npm run dev` / `npm run build` / `npm run start` | 开发 / 生产构建 / 运行生产构建 |
| `npm run typecheck` | `tsc --noEmit` |
| `npm test` | 运行 `tests/*.test.ts`（59 例） |
| `npm run hash-password -- "密码"` | 生成 `ADMIN_PASSWORD_HASH`（TTY 下可交互隐藏输入） |
| `npm run generate-secret` | 生成 `SESSION_SECRET` |

测试用 Node 原生 TypeScript 类型剥离 + `tests/register.mjs` 注册的 ESM resolve hook（`tests/ts-loader.mjs` 处理无扩展名导入），**无需 vitest / tsx**；需 Node ≥ 22.18（Node 24 验证通过），`engines: >=20.9` 只针对应用运行。覆盖 crypto 5、engines 12、env 7、keys 4、rank 6、session 6、rate-limit 3、cache 3、dsh 2、page-summary 4、aggregate 7 共 59 例，不访问网络。

构建用 Next 16 默认 Turbopack；`next.config.ts` 配安全响应头与 `poweredByHeader`，`maxDuration = 60` 写在搜索/测试路由。

## 常见问题

**Q：登录一直提示「密码错误」？** 先查 `.env.local` 里的 `$` 是否转义（Next.js 会展开 `$VAR`，`scrypt$16384...` 会被破坏）：`node -e 'require("@next/env").loadEnvConfig(process.cwd(), true); console.log(process.env.ADMIN_PASSWORD_HASH)'`，输出应以 `scrypt$16384$8$1$` 开头。其他原因：密码输入不一致、改了变量没重启、密码少于 8 位。若提示「管理员密码未配置」（`503 admin_not_configured`），说明两个密码变量都没读到。

**Q：登录成功仍反复跳回 `/login`？** `SESSION_SECRET` 缺失或短于 16 字符（登录返回 `503 session_not_configured`）；非 HTTPS/localhost 导致 `Secure` Cookie 被丢弃；反向代理未透传 Cookie/Host；或刚轮换了 `SESSION_SECRET`。

**Q：API 返回 401？** Key 拼写/多余空白；`API_KEYS` 修改后没有 Redeploy；多个 Key 之间缺少逗号/换行；或把网页会话 Cookie 当 API Key 用（两者鉴权独立）。

**Q：API 返回 429？** 超过 `RATE_LIMIT_PER_MINUTE`（默认 30/分钟/Key），或网页端 60/分钟/IP、后台测试 20/分钟/IP。按 `Retry-After` 退避。多实例部署时实际配额会按实例数放大。

**Q：结果为空 / `degraded: true`？** 到 `/admin/engines` 逐个「测试」：`blocked` 是 IP 风控（见上一节），`timeout` 调大超时或减少引擎，`error` 多为网络或页面结构变化；`400 no_engines` 表示请求的引擎未包含在 `SEARCH_ENGINES` 中或缺少对应环境变量。

**Q：后台为什么不能生成/吊销 Key？** 本版本刻意不接 Redis/KV，Key 只来自 `API_KEYS` 环境变量；新增/轮换需修改环境变量并 Redeploy，后台只做只读展示。

**Q：为什么没有搜索量统计？** 统计需要跨实例持久化存储；环境变量模式不引入数据库。如需要，可后续接 Upstash Redis 扩展。

**Q：改了环境变量/引擎开关没生效？** 本地重启 `npm run dev`；Vercel 必须 Redeploy。`SEARCH_ENGINES` 是部署级配置，后台不可修改。

**Q：登录页报「当前环境不支持 WebCrypto」？** 浏览器只在安全上下文（HTTPS 或 localhost）暴露 `crypto.subtle`，局域网 IP + HTTP 会报错；改用 localhost 或 HTTPS。

## 许可证

[MIT](./LICENSE) © 2026 AI Search contributors

本项目仅提供搜索聚合能力，不对第三方搜索引擎返回内容的准确性、合法性负责；使用抓取型引擎时请遵守目标站点服务条款与当地法律法规。
