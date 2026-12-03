import Link from "next/link";
import { Icon, type IconName } from "@/components/ui/icons";
import { CopyButton } from "@/components/ui/copy-button";
import { getEnv, isAdminConfigured } from "@/lib/env";
import { listEngineMeta } from "@/lib/engines";
import { listApiKeys } from "@/lib/keys";
import { getEngineSettings } from "@/lib/settings";

export const dynamic = "force-dynamic";

function StatCard({
  label,
  value,
  hint,
  icon,
}: {
  label: string;
  value: string | number;
  hint: string;
  icon: IconName;
}) {
  return (
    <div className="card p-4">
      <div className="flex items-center justify-between">
        <span className="text-[11px] uppercase tracking-wider text-muted">{label}</span>
        <span className="flex h-7 w-7 items-center justify-center rounded-lg border border-line bg-white/[0.02] text-muted">
          <Icon name={icon} size={14} />
        </span>
      </div>
      <p className="mt-3 text-2xl font-semibold tracking-tight">{value}</p>
      <p className="mt-1 text-[11px] text-muted/60">{hint}</p>
    </div>
  );
}

export default async function AdminOverviewPage() {
  const [keys, engines] = await Promise.all([listApiKeys(), Promise.resolve(listEngineMeta())]);
  const settings = getEngineSettings();
  const env = getEnv();

  const availableCount = engines.filter((engine) => engine.available).length;
  const enabledCount = settings.enabled.length;
  const sessionConfigured = Boolean(env.sessionSecret);

  const curlSnippet = `curl -s "https://<your-domain>/api/v1/search?q=next.js&limit=5" \\
  -H "X-API-Key: sk_live_xxx"`;

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">概览</h1>
          <p className="mt-1 text-sm text-muted">聚合搜索运行状态与配置检查</p>
        </div>
        <div className="flex gap-2">
          <Link href="/docs" className="btn btn-ghost btn-sm">
            <Icon name="book" size={14} />
            接口文档
          </Link>
          <Link href="/" className="btn btn-primary btn-sm">
            <Icon name="search" size={14} />
            去搜索
          </Link>
        </div>
      </header>

      <div className="flex items-start gap-2.5 rounded-xl border border-accent/25 bg-accent/[0.06] p-3.5 text-xs leading-relaxed text-muted">
        <Icon name="database" size={16} className="mt-0.5 shrink-0 text-accent" />
        <div>
          <p className="font-medium text-ink">当前为环境变量模式（无 Redis / KV）</p>
          <p className="mt-1">
            API Key 由 <code className="font-mono text-accent/90">API_KEYS</code> 注入，引擎开关由{" "}
            <code className="font-mono text-accent/90">SEARCH_ENGINES</code> 注入；修改后需要在 Vercel
            重新部署（Redeploy）才会生效。搜索结果缓存与限流为进程内实现，不跨实例共享。
          </p>
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          label="启用的引擎"
          value={`${enabledCount} / ${availableCount}`}
          hint="SEARCH_ENGINES / 可用引擎"
          icon="sliders"
        />
        <StatCard label="API Keys" value={keys.length} hint="来自 API_KEYS 环境变量" icon="key" />
        <StatCard
          label="每 Key 限流"
          value={`${env.rateLimitPerMinute}/min`}
          hint="RATE_LIMIT_PER_MINUTE"
          icon="shield"
        />
        <StatCard
          label="管理员会话"
          value={`${env.adminSessionHours}h`}
          hint={sessionConfigured ? "SESSION_SECRET 已配置" : "缺少 SESSION_SECRET"}
          icon="lock"
        />
      </div>

      <section className="grid gap-4 lg:grid-cols-[1.5fr_1fr]">
        <div className="card p-5">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-sm font-medium">引擎状态</h2>
              <p className="mt-1 text-[11px] text-muted">
                {enabledCount} 个引擎参与默认聚合，可在“搜索引擎”页做连通性测试
              </p>
            </div>
            <Link href="/admin/engines" className="btn btn-ghost btn-sm">
              <Icon name="sliders" size={13} />
              查看
            </Link>
          </div>

          <div className="mt-4 overflow-x-auto">
            <table className="w-full min-w-[28rem] text-left text-xs">
              <thead>
                <tr className="text-[10px] uppercase tracking-wider text-muted/60">
                  <th className="pb-2 font-medium">引擎</th>
                  <th className="pb-2 font-medium">模式</th>
                  <th className="pb-2 font-medium">可用性</th>
                  <th className="pb-2 font-medium">聚合</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line/70">
                {engines.map((engine) => {
                  const enabled = settings.enabled.includes(engine.id);
                  return (
                    <tr key={engine.id} className="text-muted">
                      <td className="py-2.5 text-ink">{engine.name}</td>
                      <td className="py-2.5">
                        <span className="rounded border border-line px-1 py-0.5 text-[9px] uppercase text-muted/60">
                          {engine.mode}
                        </span>
                      </td>
                      <td className="py-2.5">
                        {engine.available ? (
                          <span className="text-accent-2">可用</span>
                        ) : (
                          <span className="text-muted/50">未配置</span>
                        )}
                      </td>
                      <td className="py-2.5">
                        {enabled ? (
                          <span className="inline-flex items-center gap-1 text-accent-2">
                            <span className="h-1.5 w-1.5 rounded-full bg-accent-2" />
                            启用
                          </span>
                        ) : (
                          <span className="text-muted/60">停用</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>

        <div className="card p-5">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-medium">快速接入</h2>
            <CopyButton value={curlSnippet} />
          </div>
          <p className="mt-1 text-[11px] leading-relaxed text-muted">
            在 Agent / 脚本中携带 API Key 调用聚合搜索接口，返回统一的 JSON。
          </p>
          <pre className="code-block mt-3 text-[11px]">{curlSnippet}</pre>
          <div className="mt-3 flex flex-wrap gap-1.5 text-[10px] text-muted/70">
            <span className="chip cursor-default">GET /api/v1/search</span>
            <span className="chip cursor-default">X-API-Key</span>
            <span className="chip cursor-default">{env.rateLimitPerMinute} 次 / 分钟 / Key</span>
          </div>
          <div className="mt-4 space-y-2 border-t border-line pt-3 text-xs">
            <Link href="/admin/keys" className="flex items-center justify-between text-muted transition hover:text-ink">
              查看 API Keys
              <Icon name="arrow-right" size={14} />
            </Link>
            <Link href="/admin/engines" className="flex items-center justify-between text-muted transition hover:text-ink">
              查看引擎配置
              <Icon name="arrow-right" size={14} />
            </Link>
          </div>
        </div>
      </section>

      <section className="card p-5">
        <h2 className="text-sm font-medium">部署检查</h2>
        <div className="mt-3 grid gap-2 sm:grid-cols-2">
          {[
            {
              label: "管理员密码",
              ok: isAdminConfigured(),
              hint: "ADMIN_PASSWORD_HASH / ADMIN_PASSWORD",
            },
            {
              label: "会话密钥",
              ok: sessionConfigured,
              hint: "SESSION_SECRET（至少 16 字符）",
            },
            {
              label: "Agent API Key",
              ok: keys.length > 0,
              hint: "API_KEYS（逗号 / 换行分隔）",
            },
            {
              label: "引擎配置",
              ok: enabledCount > 0,
              hint: "SEARCH_ENGINES",
            },
          ].map((item) => (
            <div
              key={item.label}
              className="flex items-center gap-2 rounded-lg border border-line bg-white/[0.015] px-3 py-2.5 text-[11px]"
            >
              <span
                className={`flex h-5 w-5 items-center justify-center rounded-full ${
                  item.ok ? "bg-accent-2/15 text-accent-2" : "bg-warn/15 text-warn"
                }`}
              >
                <Icon name={item.ok ? "check" : "alert"} size={12} />
              </span>
              <div className="min-w-0">
                <p className="text-ink">{item.label}</p>
                <p className="truncate font-mono text-[10px] text-muted/60">{item.hint}</p>
              </div>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
