"use client";

import { useState } from "react";
import { CopyButton } from "@/components/ui/copy-button";
import { Icon } from "@/components/ui/icons";
import type { EngineMetaView } from "@/lib/engines";

interface EnginesManagerProps {
  engines: EngineMetaView[];
  enabled: string[];
}

interface TestResult {
  status: string;
  count: number;
  tookMs: number;
  error?: string;
}

const STATUS_TEXT: Record<string, string> = {
  ok: "正常",
  empty: "无结果",
  timeout: "超时",
  blocked: "被拦截",
  error: "失败",
  loading: "测试中",
};

export function EnginesManager({ engines, enabled }: EnginesManagerProps) {
  const [testQuery, setTestQuery] = useState("next.js");
  const [testing, setTesting] = useState<Record<string, "loading" | TestResult>>({});

  const availableCount = engines.filter((engine) => engine.available).length;
  const envLine = `SEARCH_ENGINES="${enabled.join(",")}"`;

  async function handleTest(engineId: string) {
    if (testing[engineId] === "loading") return;
    setTesting((previous) => ({ ...previous, [engineId]: "loading" }));
    try {
      const response = await fetch("/api/admin/test", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ query: testQuery.trim() || "next.js", engines: [engineId] }),
      });
      const payload = (await response.json().catch(() => null)) as
        | {
            engines?: { id: string; status: string; count: number; tookMs: number; error?: string }[];
            error?: { message?: string };
          }
        | null;
      const run = payload?.engines?.find((item) => item.id === engineId);
      if (!response.ok || !run) {
        setTesting((previous) => ({
          ...previous,
          [engineId]: {
            status: "error",
            count: 0,
            tookMs: 0,
            error: payload?.error?.message ?? "测试失败",
          },
        }));
        return;
      }
      setTesting((previous) => ({
        ...previous,
        [engineId]: { status: run.status, count: run.count, tookMs: run.tookMs, error: run.error },
      }));
    } catch {
      setTesting((previous) => ({
        ...previous,
        [engineId]: { status: "error", count: 0, tookMs: 0, error: "网络错误" },
      }));
    }
  }

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">搜索引擎</h1>
          <p className="mt-1 text-sm text-muted">
            引擎开关由 <code className="font-mono">SEARCH_ENGINES</code> 环境变量控制，修改后需
            Redeploy；本页可做连通性测试。
          </p>
        </div>
        <span className="chip cursor-default">
          {enabled.length} / {availableCount} 个启用
        </span>
      </header>

      <div className="flex items-start gap-2.5 rounded-xl border border-accent/25 bg-accent/[0.06] p-3.5 text-xs leading-relaxed text-muted">
        <Icon name="sliders" size={16} className="mt-0.5 shrink-0 text-accent" />
        <div>
          <p className="font-medium text-ink">当前启用列表</p>
          <p className="mt-1">
            未包含在 <code className="font-mono text-accent/90">SEARCH_ENGINES</code> 中的引擎不会参与默认聚合，
            Agent 显式请求时也会被过滤。修改后需在 Vercel Redeploy。
          </p>
        </div>
      </div>

      <section className="card p-4">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-medium">环境变量</h2>
          <CopyButton value={envLine} label="复制" />
        </div>
        <pre className="code-block mt-2 text-[11px]">{envLine}</pre>
      </section>

      <section className="card flex flex-col gap-2 p-4 sm:flex-row sm:items-center">
        <div className="flex items-center gap-2 text-xs text-muted">
          <Icon name="terminal" size={15} className="text-accent" />
          测试关键词
        </div>
        <input
          value={testQuery}
          onChange={(event) => setTestQuery(event.target.value)}
          className="input sm:max-w-xs"
          placeholder="next.js"
          maxLength={80}
        />
        <span className="text-[10px] text-muted/60">
          点击各引擎的「测试」按钮，会用该关键词发起一次真实请求（不受启用列表限制）
        </span>
      </section>

      <div className="grid gap-3 md:grid-cols-2">
        {engines.map((engine) => {
          const isEnabled = enabled.includes(engine.id);
          const result = testing[engine.id];
          const resultObject = result && result !== "loading" ? result : null;
          const statusColor =
            result === "loading"
              ? "text-muted"
              : resultObject?.status === "ok"
                ? "text-accent-2"
                : resultObject
                  ? "text-warn"
                  : "text-muted/60";

          return (
            <div
              key={engine.id}
              className={`card p-4 transition ${isEnabled ? "border-accent/25" : ""} ${
                !engine.available ? "opacity-60" : ""
              }`}
            >
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-sm font-medium text-ink">{engine.name}</h3>
                    <span className="rounded border border-line px-1.5 py-0.5 text-[9px] uppercase tracking-wide text-muted/60">
                      {engine.mode}
                    </span>
                    {!engine.available && (
                      <span className="rounded border border-warn/30 bg-warn/10 px-1.5 py-0.5 text-[9px] text-warn">
                        未配置
                      </span>
                    )}
                  </div>
                  <p className="mt-1.5 text-[11px] leading-relaxed text-muted">{engine.description}</p>
                  {engine.requiresEnv && !engine.available && (
                    <p className="mt-1 font-mono text-[10px] text-warn/80">需要 {engine.requiresEnv}</p>
                  )}
                </div>

                <span
                  className={`inline-flex shrink-0 items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] ${
                    isEnabled
                      ? "border-accent-2/30 bg-accent-2/10 text-accent-2"
                      : "border-line bg-white/[0.02] text-muted/60"
                  }`}
                >
                  <span className={`h-1.5 w-1.5 rounded-full ${isEnabled ? "bg-accent-2" : "bg-muted/40"}`} />
                  {isEnabled ? "启用" : "停用"}
                </span>
              </div>

              <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-line/70 pt-3">
                <a
                  href={engine.homepage}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-[10px] text-muted/60 transition hover:text-ink"
                >
                  <Icon name="external" size={11} />
                  {new URL(engine.homepage).hostname}
                </a>

                <div className="flex items-center gap-2">
                  {result && (
                    <span className={`font-mono text-[10px] ${statusColor}`}>
                      {result === "loading"
                        ? "测试中…"
                        : `${STATUS_TEXT[resultObject?.status ?? ""] ?? resultObject?.status} · ${resultObject?.count ?? 0} 条 · ${resultObject?.tookMs ?? 0}ms`}
                    </span>
                  )}
                  <button
                    type="button"
                    onClick={() => handleTest(engine.id)}
                    className="btn btn-ghost btn-sm"
                    disabled={!engine.available || result === "loading"}
                  >
                    {result === "loading" ? (
                      <Icon name="loader" size={12} className="animate-spin" />
                    ) : (
                      <Icon name="refresh" size={12} />
                    )}
                    测试
                  </button>
                </div>
              </div>

              {resultObject?.error && (
                <p className="mt-2 rounded border border-danger/20 bg-danger/5 px-2 py-1.5 text-[10px] text-danger/80">
                  {resultObject.error}
                </p>
              )}
            </div>
          );
        })}
      </div>

      <p className="text-[11px] leading-relaxed text-muted/60">
        已启用 {enabled.length} / {availableCount} 个可用引擎。未配置的引擎（如 SearXNG
        上游）需要先设置对应环境变量；修改 SEARCH_ENGINES 后需 Redeploy。
      </p>
    </div>
  );
}
