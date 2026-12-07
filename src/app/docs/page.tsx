import Link from "next/link";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { CodeTabs } from "@/components/docs/code-tabs";
import { CopyButton } from "@/components/ui/copy-button";
import { Icon } from "@/components/ui/icons";
import { Logo } from "@/components/ui/logo";
import { APP_VERSION } from "@/lib/constants";
import { getEnv } from "@/lib/env";
import { getAdminSession } from "@/lib/session";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "API 文档",
};

const PARAMS: { name: string; type: string; required: boolean; description: string }[] = [
  { name: "q", type: "string", required: true, description: "查询词，最长 400 字符" },
  { name: "limit", type: "number", required: false, description: "返回条数 1-30，默认 10" },
  { name: "page", type: "number", required: false, description: "页码 1-10，默认 1（按引擎分页）" },
  {
    name: "engines",
    type: "string",
    required: false,
    description: "逗号分隔的引擎列表，all 表示全部；不传则用后台默认配置",
  },
  { name: "lang", type: "string", required: false, description: "语言/地区，如 zh-CN、en-US，默认取 DEFAULT_LANGUAGE" },
  { name: "safesearch", type: "number", required: false, description: "0 关闭 / 1 中等 / 2 严格，默认 1" },
  { name: "time_range", type: "string", required: false, description: "day | week | month | year" },
  { name: "format", type: "string", required: false, description: "json（默认）| markdown | text | dsh（DSH provider 归一化格式）" },
  { name: "no_cache", type: "boolean", required: false, description: "跳过 60 秒结果缓存" },
];

const ERRORS: { status: string; code: string; description: string }[] = [
  { status: "400", code: "invalid_query", description: "缺少查询词或参数非法（查询词最长 400 字符）" },
  { status: "400", code: "no_engines", description: "请求的引擎全部被后台停用或未配置" },
  { status: "400", code: "invalid_request", description: "POST 请求体不是合法 JSON 对象" },
  { status: "413", code: "payload_too_large", description: "请求体超过 64KB" },
  { status: "401", code: "unauthorized", description: "缺少 / 无效 / 过期 / 被禁用的 API Key" },
  { status: "403", code: "forbidden_origin", description: "管理端写操作同源校验失败（仅后台接口）" },
  { status: "429", code: "rate_limited", description: "超过每 Key 每分钟请求上限，响应带 Retry-After" },
  { status: "500", code: "internal_error", description: "服务内部异常，可重试" },
  { status: "503", code: "admin_not_configured / session_not_configured", description: "未配置管理员密码，或 SESSION_SECRET 缺失/过短（仅登录接口）" },
];

export default async function DocsPage() {
  const session = await getAdminSession();
  if (!session) redirect("/login?next=/docs");

  const headerList = await headers();
  // 使用平台/浏览器设置的 Host 生成示例域名，避免 X-Forwarded-Host 被污染
  const host = headerList.get("host") ?? "localhost:3000";
  const proto = headerList.get("x-forwarded-proto") ?? (host.startsWith("localhost") ? "http" : "https");
  const origin = `${proto}://${host}`;
  const env = getEnv();
  const rateLimit = env.rateLimitPerMinute;

  const curl = `curl -s "${origin}/api/v1/search?q=next.js%20app%20router&limit=5" \\
  -H "X-API-Key: sk_live_xxx"`;

  const javascript = `const res = await fetch("${origin}/api/v1/search?q=next.js&limit=5", {
  headers: { "X-API-Key": process.env.AI_SEARCH_KEY },
});
const data = await res.json();
for (const item of data.results) {
  console.log(item.title, item.url);
}`;

  const python = `import os, requests

res = requests.get(
    "${origin}/api/v1/search",
    params={"q": "next.js", "limit": 5, "format": "json"},
    headers={"X-API-Key": os.environ["AI_SEARCH_KEY"]},
    timeout=30,
)
res.raise_for_status()
data = res.json()
print(data["results"][0]["title"])`;

  const markdown = `curl -s "${origin}/api/v1/search?q=rust%20async&format=markdown" \\
  -H "Authorization: Bearer sk_live_xxx"`;

  const toolSchema = `{
  "type": "function",
  "function": {
    "name": "web_search",
    "description": "Search the web through the self-hosted meta search aggregator",
    "parameters": {
      "type": "object",
      "properties": {
        "query": { "type": "string", "description": "Search query" },
        "limit": { "type": "integer", "minimum": 1, "maximum": 20 }
      },
      "required": ["query"]
    }
  }
}`;

  const responseExample = `{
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
    { "id": "bing", "name": "Bing", "status": "ok", "count": 10, "tookMs": 412 },
    { "id": "mojeek", "name": "Mojeek", "status": "blocked", "count": 0, "tookMs": 180, "error": "HTTP 403" }
  ],
  "meta": {
    "requestId": "req_9f2c...",
    "tookMs": 640,
    "total": 10,
    "page": 1,
    "limit": 10,
    "cached": false,
    "degraded": true
  }
}`;

  return (
    <div className="min-h-dvh">
      <header className="sticky top-0 z-30 border-b border-line/70 bg-canvas/80 backdrop-blur-xl">
        <div className="mx-auto flex h-16 max-w-5xl items-center gap-3 px-4 sm:px-6">
          <Link href="/" className="flex items-center gap-2.5">
            <Logo size={32} />
            <span className="text-sm font-semibold tracking-tight">{env.siteName}</span>
          </Link>
          <span className="chip cursor-default text-[10px]">v{APP_VERSION}</span>
          <nav className="ml-auto flex items-center gap-1">
            <Link href="/admin" className="btn btn-ghost btn-sm">
              <Icon name="dashboard" size={14} />
              <span className="hidden sm:inline">后台</span>
            </Link>
            <Link href="/" className="btn btn-ghost btn-sm">
              <Icon name="search" size={14} />
              <span className="hidden sm:inline">搜索</span>
            </Link>
          </nav>
        </div>
      </header>

      <main className="mx-auto max-w-5xl space-y-5 px-4 py-8 sm:px-6 lg:py-10">
        <header>
          <h1 className="text-2xl font-semibold tracking-tight">API 文档</h1>
          <p className="mt-1 text-sm text-muted">
            面向 Agent 的聚合搜索接口：一次请求并行查询多个引擎，去重后按 RRF 融合排序。
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <a href="/api/openapi.json" target="_blank" rel="noreferrer" className="btn btn-ghost btn-sm">
              <Icon name="code" size={14} />
              OpenAPI 规范
            </a>
            <a href="/api/v1/health" target="_blank" rel="noreferrer" className="btn btn-ghost btn-sm">
              <Icon name="shield-check" size={14} />
              健康检查
            </a>
            <CopyButton value={`${origin}/api/v1/search`} label="复制 Endpoint" className="btn btn-ghost btn-sm" />
          </div>
        </header>

        <section className="card p-5">
          <div className="flex items-center gap-2">
            <span className="flex h-6 w-6 items-center justify-center rounded-md bg-accent/15 text-[11px] font-semibold text-accent">
              1
            </span>
            <h2 className="text-sm font-medium">认证</h2>
          </div>
          <p className="mt-2 text-xs leading-relaxed text-muted">
            所有搜索请求都需要 API Key。支持两种传递方式（二选一）：
          </p>
          <div className="mt-3 grid gap-2 sm:grid-cols-2">
            <div className="rounded-lg border border-line bg-white/[0.02] p-3">
              <p className="text-[10px] uppercase tracking-wider text-muted/60">Header</p>
              <code className="mt-1 block font-mono text-[11px] text-accent-2">X-API-Key: sk_live_xxx</code>
            </div>
            <div className="rounded-lg border border-line bg-white/[0.02] p-3">
              <p className="text-[10px] uppercase tracking-wider text-muted/60">Bearer</p>
              <code className="mt-1 block font-mono text-[11px] text-accent-2">
                Authorization: Bearer sk_live_xxx
              </code>
            </div>
          </div>
          <p className="mt-3 text-[11px] text-muted/70">
            Key 通过环境变量 <code className="font-mono">API_KEYS</code> 配置（多个用逗号/换行分隔），
            修改后需在 Vercel 重新部署；可在{" "}
            <Link href="/admin/keys" className="text-accent hover:underline">
              管理后台 → API Keys
            </Link>{" "}
            查看掩码列表。
          </p>
        </section>

        <section className="card p-5">
          <div className="flex items-center gap-2">
            <span className="flex h-6 w-6 items-center justify-center rounded-md bg-accent/15 text-[11px] font-semibold text-accent">
              2
            </span>
            <h2 className="text-sm font-medium">搜索接口</h2>
            <span className="chip cursor-default text-[10px]">GET /api/v1/search</span>
          </div>

          <div className="mt-3 overflow-x-auto">
            <table className="w-full min-w-[34rem] text-left text-xs">
              <thead className="text-[10px] uppercase tracking-wider text-muted/60">
                <tr>
                  <th className="pb-2 font-medium">参数</th>
                  <th className="pb-2 font-medium">类型</th>
                  <th className="pb-2 font-medium">必填</th>
                  <th className="pb-2 font-medium">说明</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line/70 text-muted">
                {PARAMS.map((param) => (
                  <tr key={param.name}>
                    <td className="py-2 font-mono text-[11px] text-ink/90">{param.name}</td>
                    <td className="py-2 font-mono text-[10px] text-muted/70">{param.type}</td>
                    <td className="py-2">{param.required ? "是" : "否"}</td>
                    <td className="py-2">{param.description}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="mt-4">
            <CodeTabs
              tabs={[
                { id: "curl", label: "curl", code: curl },
                { id: "js", label: "JavaScript", code: javascript },
                { id: "py", label: "Python", code: python },
                { id: "md", label: "Markdown 输出", code: markdown },
              ]}
            />
          </div>

          <p className="mt-3 text-[11px] text-muted/70">
            也支持 <code className="font-mono">POST /api/v1/search</code>，以 JSON 请求体传参（适合长查询词）：
          </p>
          <pre className="code-block mt-2 text-[11px]">{`curl -s -X POST "${origin}/api/v1/search" \\
  -H "X-API-Key: sk_live_xxx" \\
  -H "Content-Type: application/json" \\
  -d '{"q":"vector database","limit":5,"engines":["bing","wikipedia"]}'`}</pre>
        </section>

        <section className="card p-5">
          <div className="flex items-center gap-2">
            <span className="flex h-6 w-6 items-center justify-center rounded-md bg-accent/15 text-[11px] font-semibold text-accent">
              3
            </span>
            <h2 className="text-sm font-medium">响应结构</h2>
            <span className="chip cursor-default text-[10px]">application/json</span>
          </div>
          <pre className="code-block mt-3 text-[11px]">{responseExample}</pre>
          <div className="mt-4 rounded-lg border border-accent/20 bg-accent/[0.05] p-3">
            <p className="text-[11px] font-medium text-ink">DSH 适配：format=dsh</p>
            <p className="mt-1 text-[11px] leading-relaxed text-muted">
              返回 DSH <code className="font-mono">WebSearchResult</code> 结构{" "}
              <code className="font-mono">{"{ sources: [{ url, title?, snippet?, summary?, publishedAt? }], truncated }"}</code>
              ；服务端会抓取 Top 5 结果页正文，为每条来源补充约 600 字符的{" "}
              <code className="font-mono">summary</code>（失败回退 snippet），DSH provider 插件可直接透传。
            </p>
            <pre className="code-block mt-2 text-[10.5px]">{`curl -s "${origin}/api/v1/search?q=next.js&limit=5&format=dsh" \
  -H "X-API-Key: sk_live_xxx"`}</pre>
          </div>

          <ul className="mt-3 space-y-1 text-[11px] leading-relaxed text-muted">
            <li>
              <code className="font-mono text-ink/80">results[].engines</code>：该结果被哪些引擎命中，多引擎命中通常更可信。
            </li>
            <li>
              <code className="font-mono text-ink/80">results[].score</code>：RRF 融合分，仅用于同一响应内排序。
            </li>
            <li>
              <code className="font-mono text-ink/80">meta.degraded</code>：为 true 表示有引擎超时/被拦截，结果仍可用。
            </li>
          </ul>
        </section>

        <section className="card p-5">
          <div className="flex items-center gap-2">
            <span className="flex h-6 w-6 items-center justify-center rounded-md bg-accent/15 text-[11px] font-semibold text-accent">
              4
            </span>
            <h2 className="text-sm font-medium">接入 Agent / Function Calling</h2>
          </div>
          <p className="mt-2 text-xs leading-relaxed text-muted">
            把接口包装成工具定义即可。推荐让模型只传 query 与 limit，引擎选择交给服务端配置：
          </p>
          <pre className="code-block mt-3 text-[11px]">{toolSchema}</pre>
          <p className="mt-3 text-[11px] text-muted/70">
            若模型上下文有限，可直接请求 <code className="font-mono">format=markdown</code>，
            响应即为带标题、链接、摘要的 Markdown 文本，省去二次解析。
          </p>
        </section>

        <section className="card p-5">
          <div className="flex items-center gap-2">
            <span className="flex h-6 w-6 items-center justify-center rounded-md bg-accent/15 text-[11px] font-semibold text-accent">
              5
            </span>
            <h2 className="text-sm font-medium">限流与错误</h2>
          </div>
          <p className="mt-2 text-xs leading-relaxed text-muted">
            默认每个 API Key 每分钟 {rateLimit} 次请求（<code className="font-mono">RATE_LIMIT_PER_MINUTE</code>{" "}
            可调）。响应头包含 <code className="font-mono">X-RateLimit-Limit</code> /{" "}
            <code className="font-mono">X-RateLimit-Remaining</code> /{" "}
            <code className="font-mono">X-RateLimit-Reset</code>；超限返回 429 与{" "}
            <code className="font-mono">Retry-After</code>。
          </p>
          <div className="mt-3 overflow-x-auto">
            <table className="w-full min-w-[30rem] text-left text-xs">
              <thead className="text-[10px] uppercase tracking-wider text-muted/60">
                <tr>
                  <th className="pb-2 font-medium">状态码</th>
                  <th className="pb-2 font-medium">code</th>
                  <th className="pb-2 font-medium">说明</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line/70 text-muted">
                {ERRORS.map((item) => (
                  <tr key={`${item.status}-${item.code}`}>
                    <td className="py-2 font-mono text-[11px] text-ink/80">{item.status}</td>
                    <td className="py-2 font-mono text-[11px]">{item.code}</td>
                    <td className="py-2">{item.description}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <section className="card p-5">
          <div className="flex items-center gap-2">
            <span className="flex h-6 w-6 items-center justify-center rounded-md bg-accent/15 text-[11px] font-semibold text-accent">
              6
            </span>
            <h2 className="text-sm font-medium">引擎说明</h2>
          </div>
          <ul className="mt-3 space-y-2 text-[11px] leading-relaxed text-muted">
            <li>
              <span className="text-ink">DuckDuckGo / Bing / Mojeek</span>：网页端点抓取，无需 Key；
              在 Vercel / EdgeOne 等数据中心 IP 上可能被风控（403、超时或返回无关推荐），服务端会过滤/整批丢弃。
            </li>
            <li>
              <span className="text-ink">搜狗 / 360 搜索</span>：国内出口更可用的中文网页源，适合中文查询；
              英文技术查询仍建议保留 Stack Overflow / Wikipedia。
            </li>
            <li>
              <span className="text-ink">百度 / 搜狗 / 360</span>：国内出口可用的中文网页源；数据中心 IP 可能触发安全验证。
            </li>
            <li>
              <span className="text-ink">Google / Yahoo / Startpage / Qwant / Ecosia / Yandex</span>：按出口网络情况可能可用或 blocked；服务端会逐个标记状态。
            </li>
            <li>
              <span className="text-ink">Brave</span>：配置 <code className="font-mono">BRAVE_API_KEY</code>{" "}
              后走官方 API，稳定性最好；未配置时退化为网页抓取。
            </li>
            <li>
              <span className="text-ink">Wikipedia / Stack Overflow</span>：官方 API，最稳定，适合知识型查询。
            </li>
            <li>
              <span className="text-ink">SearXNG 上游</span>：配置 <code className="font-mono">SEARXNG_URL</code>{" "}
              后可把请求转发到自建实例（需开启 json 输出），作为兜底。
            </li>
          </ul>
        </section>

        <p className="pb-6 text-center text-[10px] text-muted/50">
          {env.siteName} v{APP_VERSION} · 所有接口均为自托管，搜索数据不经过第三方聚合服务
        </p>
      </main>
    </div>
  );
}
