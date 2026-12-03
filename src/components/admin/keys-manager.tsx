"use client";

import { CopyButton } from "@/components/ui/copy-button";
import { Icon } from "@/components/ui/icons";
import type { ApiKeyView } from "@/lib/keys";

interface KeysManagerProps {
  initialKeys: ApiKeyView[];
}

const ENV_EXAMPLE = `# Vercel → Settings → Environment Variables
API_KEYS="sk_live_agent_a_xxx,sk_live_agent_b_xxx"`;

export function KeysManager({ initialKeys }: KeysManagerProps) {
  const keys = initialKeys;

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">API Keys</h1>
          <p className="mt-1 text-sm text-muted">
            API Key 通过环境变量注入；后台只展示掩码，不提供动态生成或吊销。
          </p>
        </div>
        <span className="chip cursor-default">{keys.length} 个环境变量 Key</span>
      </header>

      <div className="flex items-start gap-2.5 rounded-xl border border-accent/25 bg-accent/[0.06] p-3.5 text-xs leading-relaxed text-muted">
        <Icon name="database" size={16} className="mt-0.5 shrink-0 text-accent" />
        <div>
          <p className="font-medium text-ink">环境变量模式</p>
          <p className="mt-1">
            修改 <code className="font-mono text-accent/90">API_KEYS</code> 后需要在 Vercel
            重新部署（Redeploy）才会生效。新增/轮换 Key 的方式是：更新环境变量 → Redeploy →
            把新 Key 分发给 Agent，并停用旧 Key。
          </p>
        </div>
      </div>

      <section className="card overflow-hidden">
        <div className="flex items-center justify-between border-b border-line px-5 py-4">
          <h2 className="text-sm font-medium">当前生效的 Key</h2>
          <span className="text-[10px] text-muted/60">仅显示掩码 · 明文只在 Vercel 环境变量中</span>
        </div>

        {keys.length === 0 ? (
          <div className="flex flex-col items-center gap-2 px-5 py-14 text-center">
            <span className="flex h-11 w-11 items-center justify-center rounded-full border border-warn/30 bg-warn/10 text-warn">
              <Icon name="key" size={20} />
            </span>
            <p className="text-sm text-ink">尚未配置 API_KEYS</p>
            <p className="max-w-sm text-xs leading-relaxed text-muted">
              在 Vercel 环境变量中添加 <code className="font-mono">API_KEYS</code>，多个 Key
              用逗号或换行分隔，然后 Redeploy。
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[34rem] text-left text-xs">
              <thead className="bg-white/[0.015] text-[10px] uppercase tracking-wider text-muted/60">
                <tr>
                  <th className="px-5 py-2.5 font-medium">名称</th>
                  <th className="px-3 py-2.5 font-medium">Key（掩码）</th>
                  <th className="px-3 py-2.5 font-medium">来源</th>
                  <th className="px-3 py-2.5 font-medium">状态</th>
                  <th className="px-5 py-2.5 font-medium">权限</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line/70">
                {keys.map((key) => (
                  <tr key={key.id} className="text-muted">
                    <td className="px-5 py-3 text-[13px] text-ink">{key.name}</td>
                    <td className="px-3 py-3 font-mono text-[11px] text-muted/80">{key.prefix}</td>
                    <td className="px-3 py-3">
                      <span className="inline-flex rounded-full border border-line bg-white/[0.02] px-2 py-0.5 text-[10px]">
                        环境变量
                      </span>
                    </td>
                    <td className="px-3 py-3">
                      <span className="inline-flex items-center gap-1 text-[11px] text-accent-2">
                        <span className="h-1.5 w-1.5 rounded-full bg-accent-2" />
                        启用
                      </span>
                    </td>
                    <td className="px-5 py-3 font-mono text-[10px]">{key.scopes.join(", ")}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="card p-5">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-medium">新增 / 轮换 Key</h2>
          <CopyButton value={ENV_EXAMPLE} label="复制示例" />
        </div>
        <ol className="mt-3 space-y-2 text-xs leading-relaxed text-muted">
          <li>1. 在 Vercel → Project Settings → Environment Variables 中编辑 `API_KEYS`；</li>
          <li>2. 多个 Key 用英文逗号或换行分隔，建议每个 Agent 一个独立 Key；</li>
          <li>3. 保存后执行 Redeploy，新 Key 立即生效；旧 Key 从变量中移除即失效；</li>
          <li>4. 本应用不保存 Key 明文，后台只能看到前 12 位掩码，请自行妥善保管。</li>
        </ol>
        <pre className="code-block mt-3 text-[11px]">{ENV_EXAMPLE}</pre>
      </section>

      <p className="text-[11px] leading-relaxed text-muted/60">
        提示：环境变量模式没有按 Key 的用量统计与单独吊销能力；如需这些能力，需要引入外部持久化存储
        （例如 Upstash Redis 等）并自行扩展。
      </p>
    </div>
  );
}
