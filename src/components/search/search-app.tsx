"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { Logo } from "@/components/ui/logo";
import { Icon } from "@/components/ui/icons";
import { ResultCard } from "./result-card";
import { engineBadge } from "./engine-meta";
import type {
  EngineOption,
  EngineRunStatus,
  FusedResult,
  SearchResponsePayload,
} from "@/lib/search/types";

interface SearchAppProps {
  initialQuery: string;
  engines: EngineOption[];
  enabledEngines: string[];
  siteName: string;
}

type Status = "idle" | "loading" | "error";
type TimeRange = "" | "day" | "week" | "month" | "year";

const RECENT_KEY = "ais_recent_searches";
const MAX_RECENT = 6;

const STATUS_STYLES: Record<EngineRunStatus, string> = {
  ok: "border-emerald-400/30 bg-emerald-400/10 text-emerald-300",
  empty: "border-line bg-white/[0.02] text-muted",
  timeout: "border-amber-400/30 bg-amber-400/10 text-amber-300",
  blocked: "border-rose-400/30 bg-rose-400/10 text-rose-300",
  error: "border-rose-400/30 bg-rose-400/10 text-rose-300",
};

const STATUS_LABELS: Record<EngineRunStatus, string> = {
  ok: "正常",
  empty: "无结果",
  timeout: "超时",
  blocked: "被拦截",
  error: "失败",
};

function sameEngineSet(left: string[], right: string[]): boolean {
  if (left.length !== right.length) return false;
  const set = new Set(left);
  return right.every((id) => set.has(id));
}

export function SearchApp({ initialQuery, engines, enabledEngines, siteName }: SearchAppProps) {
  const available = engines.filter((engine) => engine.available);
  const defaultSelection = enabledEngines.filter((id) => available.some((engine) => engine.id === id));
  const effectiveDefault = defaultSelection.length > 0 ? defaultSelection : available.map((engine) => engine.id);

  const [input, setInput] = useState(initialQuery);
  const [query, setQuery] = useState(initialQuery);
  const [selectedEngines, setSelectedEngines] = useState<string[]>(effectiveDefault);
  const [safeSearch, setSafeSearch] = useState(1);
  const [timeRange, setTimeRange] = useState<TimeRange>("");
  const [limit, setLimit] = useState(10);
  const [page, setPage] = useState(1);
  const [data, setData] = useState<SearchResponsePayload | null>(null);
  const [status, setStatus] = useState<Status>(initialQuery ? "loading" : "idle");
  const [error, setError] = useState<string | null>(null);
  const [showFilters, setShowFilters] = useState(false);
  const [recent, setRecent] = useState<string[]>([]);
  const [loggingOut, setLoggingOut] = useState(false);

  const inputRef = useRef<HTMLInputElement>(null);
  const abortRef = useRef<AbortController | null>(null);
  const didInitRef = useRef(false);

  useEffect(() => {
    try {
      const stored = JSON.parse(window.localStorage.getItem(RECENT_KEY) ?? "[]") as unknown;
      if (Array.isArray(stored)) {
        setRecent(stored.filter((item): item is string => typeof item === "string").slice(0, MAX_RECENT));
      }
    } catch {
      // 忽略损坏的本地缓存
    }
  }, []);

  useEffect(() => {
    function onKeyDown(event: globalThis.KeyboardEvent) {
      const target = event.target as HTMLElement | null;
      const tag = target?.tagName;
      if (event.key === "/" && tag !== "INPUT" && tag !== "TEXTAREA" && tag !== "SELECT") {
        event.preventDefault();
        inputRef.current?.focus();
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  useEffect(() => {
    if (didInitRef.current) return;
    didInitRef.current = true;
    if (initialQuery.trim()) {
      void performSearch({ q: initialQuery.trim(), page: 1 });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function remember(value: string) {
    setRecent((previous) => {
      const next = [value, ...previous.filter((item) => item !== value)].slice(0, MAX_RECENT);
      try {
        window.localStorage.setItem(RECENT_KEY, JSON.stringify(next));
      } catch {
        // 忽略存储失败
      }
      return next;
    });
  }

  function updateUrl(value: string) {
    try {
      const url = new URL(window.location.href);
      if (value) url.searchParams.set("q", value);
      else url.searchParams.delete("q");
      window.history.replaceState(null, "", url.toString());
    } catch {
      // 忽略
    }
  }

  async function performSearch(params: {
    q: string;
    page?: number;
    engines?: string[];
    safe?: number;
    time?: TimeRange;
    size?: number;
  }) {
    const trimmed = params.q.trim();
    if (!trimmed) return;

    const nextPage = params.page ?? 1;
    const nextLimit = params.size ?? limit;
    const nextSafe = params.safe ?? safeSearch;
    const nextTime = params.time ?? timeRange;
    const nextEngines = params.engines ?? selectedEngines;

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setStatus("loading");
    setError(null);
    setQuery(trimmed);
    setPage(nextPage);

    const search = new URLSearchParams({
      q: trimmed,
      page: String(nextPage),
      limit: String(nextLimit),
      safesearch: String(nextSafe),
    });
    if (nextTime) search.set("time_range", nextTime);
    if (nextEngines.length > 0 && !sameEngineSet(nextEngines, effectiveDefault)) {
      search.set("engines", nextEngines.join(","));
    }

    try {
      const response = await fetch(`/api/search?${search.toString()}`, {
        signal: controller.signal,
        headers: { accept: "application/json" },
      });

      if (response.status === 401) {
        window.location.assign(`/login?next=${encodeURIComponent("/")}`);
        return;
      }

      const payload = (await response.json().catch(() => null)) as
        | SearchResponsePayload
        | { error?: { message?: string } }
        | null;

      if (!response.ok || !payload || !("results" in payload)) {
        const message =
          payload && "error" in payload && payload.error?.message
            ? payload.error.message
            : `搜索失败（HTTP ${response.status}）`;
        setError(message);
        setStatus("error");
        return;
      }

      setData(payload);
      setStatus("idle");
    } catch (caught) {
      if (caught instanceof DOMException && caught.name === "AbortError") return;
      if (caught instanceof Error && caught.name === "AbortError") return;
      setError(caught instanceof Error ? caught.message : "网络错误，请稍后重试");
      setStatus("error");
    }
  }

  function runQuery(value: string) {
    const trimmed = value.trim();
    if (!trimmed) return;
    setInput(trimmed);
    updateUrl(trimmed);
    remember(trimmed);
    void performSearch({ q: trimmed, page: 1 });
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    runQuery(input);
  }

  function handleEngineToggle(id: string) {
    const next = selectedEngines.includes(id)
      ? selectedEngines.filter((engineId) => engineId !== id)
      : [...selectedEngines, id];
    if (next.length === 0) return;
    setSelectedEngines(next);
    if (query) void performSearch({ q: query, page: 1, engines: next });
  }

  function handleSafeSearch(value: number) {
    setSafeSearch(value);
    if (query) void performSearch({ q: query, page: 1, safe: value });
  }

  function handleTimeRange(value: TimeRange) {
    setTimeRange(value);
    if (query) void performSearch({ q: query, page: 1, time: value });
  }

  function handleLimit(value: number) {
    setLimit(value);
    if (query) void performSearch({ q: query, page: 1, size: value });
  }

  function goToPage(nextPage: number) {
    if (nextPage < 1 || !query) return;
    void performSearch({ q: query, page: nextPage });
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  async function handleLogout() {
    setLoggingOut(true);
    try {
      await fetch("/api/admin/logout", { method: "POST" });
    } finally {
      window.location.assign("/login");
    }
  }

  const isLoading = status === "loading";
  const showHero = !data && !isLoading && status !== "error";
  const filterCount =
    (safeSearch !== 1 ? 1 : 0) +
    (timeRange ? 1 : 0) +
    (limit !== 10 ? 1 : 0) +
    (sameEngineSet(selectedEngines, effectiveDefault) ? 0 : 1);

  const searchBox = (
    <form onSubmit={handleSubmit} className="relative">
      <span className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-muted/70">
        <Icon name="search" size={20} />
      </span>
      <input
        ref={inputRef}
        value={input}
        onChange={(event) => setInput(event.target.value)}
        placeholder="搜索任何内容…"
        aria-label="搜索"
        className="h-14 w-full rounded-2xl border border-line bg-panel/80 pl-12 pr-[6.5rem] text-[15px] text-ink shadow-[0_18px_50px_-30px_rgba(0,0,0,0.9)] outline-none backdrop-blur transition placeholder:text-muted/50 focus:border-accent/60 focus:ring-4 focus:ring-accent/10 sm:pr-32"
        autoComplete="off"
        spellCheck={false}
      />
      <div className="absolute right-2 top-2 flex items-center gap-1.5">
        <kbd className="hidden rounded-md border border-line bg-white/[0.03] px-1.5 py-0.5 font-mono text-[10px] text-muted/60 sm:block">
          /
        </kbd>
        <button type="submit" className="btn btn-primary h-10 px-4" disabled={isLoading}>
          {isLoading ? <Icon name="loader" size={16} className="animate-spin" /> : "搜索"}
        </button>
      </div>
    </form>
  );

  const engineChips = (
    <div className="flex flex-wrap items-center gap-1.5">
      {available.map((engine) => {
        const active = selectedEngines.includes(engine.id);
        const badge = engineBadge(engine.id);
        return (
          <button
            key={engine.id}
            type="button"
            onClick={() => handleEngineToggle(engine.id)}
            className={`chip ${active ? "chip-active" : ""}`}
            title={engine.description}
            aria-pressed={active}
          >
            <span className={`h-1.5 w-1.5 rounded-full ${active ? "bg-accent" : "bg-muted/40"}`} />
            {badge.label}
          </button>
        );
      })}
      <button
        type="button"
        onClick={() => setShowFilters((value) => !value)}
        className={`chip ${showFilters ? "chip-active" : ""}`}
      >
        <Icon name="sliders" size={12} />
        筛选
        {filterCount > 0 && (
          <span className="rounded-full bg-accent px-1.5 text-[10px] font-semibold text-white">
            {filterCount}
          </span>
        )}
      </button>
    </div>
  );

  const advancedFilters = showFilters && (
    <div className="mt-3 grid w-full gap-3 rounded-xl border border-line bg-panel/60 p-3 sm:grid-cols-3">
      <label className="block text-[11px] text-muted">
        安全搜索
        <select
          value={safeSearch}
          onChange={(event) => handleSafeSearch(Number(event.target.value))}
          className="input mt-1.5"
        >
          <option value={0}>关闭</option>
          <option value={1}>中等（默认）</option>
          <option value={2}>严格</option>
        </select>
      </label>
      <label className="block text-[11px] text-muted">
        时间范围
        <select
          value={timeRange}
          onChange={(event) => handleTimeRange(event.target.value as TimeRange)}
          className="input mt-1.5"
        >
          <option value="">不限</option>
          <option value="day">一天内</option>
          <option value="week">一周内</option>
          <option value="month">一月内</option>
          <option value="year">一年内</option>
        </select>
      </label>
      <label className="block text-[11px] text-muted">
        每页结果
        <select
          value={limit}
          onChange={(event) => handleLimit(Number(event.target.value))}
          className="input mt-1.5"
        >
          <option value={10}>10 条</option>
          <option value={20}>20 条</option>
          <option value={30}>30 条</option>
        </select>
      </label>
    </div>
  );

  return (
    <div className="min-h-dvh">
      <header className="sticky top-0 z-30 border-b border-line/70 bg-canvas/80 backdrop-blur-xl">
        <div className="mx-auto flex h-16 max-w-5xl items-center gap-3 px-4 sm:px-6">
          <Link href="/" className="flex items-center gap-2.5">
            <Logo size={32} />
            <span className="text-sm font-semibold tracking-tight">{siteName}</span>
          </Link>
          <span className="hidden rounded-full border border-line bg-white/[0.02] px-2 py-0.5 text-[10px] text-muted sm:inline">
            meta search
          </span>
          <nav className="ml-auto flex items-center gap-1">
            <Link href="/docs" className="btn btn-ghost btn-sm" title="接口文档">
              <Icon name="book" size={14} />
              <span className="hidden sm:inline">文档</span>
            </Link>
            <Link href="/admin" className="btn btn-ghost btn-sm" title="管理后台">
              <Icon name="dashboard" size={14} />
              <span className="hidden sm:inline">后台</span>
            </Link>
            <button
              type="button"
              onClick={handleLogout}
              className="btn btn-ghost btn-sm"
              disabled={loggingOut}
              title="退出登录"
            >
              <Icon name="logout" size={14} />
              <span className="hidden sm:inline">退出</span>
            </button>
          </nav>
        </div>
      </header>

      {showHero ? (
        <main className="mx-auto flex min-h-[calc(100dvh-4rem)] max-w-3xl flex-col items-center justify-center px-4 pb-20">
          <div className="animate-fade-up inline-flex items-center gap-2 rounded-full border border-line bg-white/[0.02] px-3 py-1 text-[11px] text-muted">
            <Icon name="sparkles" size={13} className="text-accent-2" />
            多引擎并行 · RRF 融合去重 · Agent API 就绪
          </div>

          <h1 className="animate-fade-up mt-6 text-center text-4xl font-semibold tracking-tight sm:text-5xl">
            <span className="text-gradient">一次搜索</span>
            <span className="text-ink">，聚合全网</span>
          </h1>
          <p className="animate-fade-up mt-4 max-w-xl text-center text-sm leading-relaxed text-muted sm:text-base">
            {available.map((engine) => engineBadge(engine.id).label).join(" · ")}
            <br className="hidden sm:block" />
            并行检索，结果去重后按相关度统一排序。
          </p>

          <div className="animate-fade-up mt-8 w-full">{searchBox}</div>

          <div className="animate-fade-up mt-4 flex w-full flex-wrap items-center justify-center gap-1.5">
            {engineChips}
          </div>

          {advancedFilters}

          {recent.length > 0 && (
            <div className="animate-fade-up mt-10 w-full">
              <div className="flex items-center justify-between text-[11px] text-muted">
                <span>最近搜索</span>
                <button
                  type="button"
                  className="transition hover:text-ink"
                  onClick={() => {
                    setRecent([]);
                    window.localStorage.removeItem(RECENT_KEY);
                  }}
                >
                  清空
                </button>
              </div>
              <div className="mt-3 flex flex-wrap gap-1.5">
                {recent.map((item) => (
                  <button
                    key={item}
                    type="button"
                    className="chip"
                    onClick={() => runQuery(item)}
                  >
                    <Icon name="clock" size={11} />
                    {item}
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="animate-fade-up mt-14 w-full rounded-xl border border-line bg-white/[0.015] p-4 text-center">
            <p className="text-[11px] text-muted">
              Agent 接入：<code className="font-mono text-accent/90">GET /api/v1/search</code> ·
              请求头 <code className="font-mono text-accent/90">X-API-Key</code> ·{" "}
              <Link href="/docs" className="text-accent hover:underline">
                查看文档
              </Link>
            </p>
          </div>
        </main>
      ) : (
        <main className="mx-auto max-w-4xl px-4 pb-16 sm:px-6">
          <div className="sticky top-16 z-20 -mx-4 border-b border-line/50 bg-canvas/85 px-4 py-3 backdrop-blur-xl sm:-mx-6 sm:px-6">
            {searchBox}
            <div className="mt-2.5">{engineChips}</div>
            {advancedFilters}
          </div>

          {isLoading && (
            <div className="mt-6 space-y-3">
              <div className="flex items-center gap-2 text-xs text-muted">
                <Icon name="loader" size={14} className="animate-spin" />
                正在并行查询 {selectedEngines.length} 个引擎…
              </div>
              {[0, 1, 2, 3].map((item) => (
                <div key={item} className="card animate-shimmer p-5">
                  <div className="h-2.5 w-28 rounded bg-line" />
                  <div className="mt-3 h-4 w-3/4 rounded bg-line" />
                  <div className="mt-2 h-3 w-full rounded bg-line/70" />
                  <div className="mt-1.5 h-3 w-5/6 rounded bg-line/70" />
                </div>
              ))}
            </div>
          )}

          {!isLoading && status === "error" && (
            <div className="card mt-6 flex flex-col items-center gap-3 p-10 text-center">
              <span className="flex h-12 w-12 items-center justify-center rounded-full border border-danger/30 bg-danger/10 text-danger">
                <Icon name="alert" size={22} />
              </span>
              <p className="text-sm text-ink">搜索失败</p>
              <p className="max-w-md text-xs text-muted">{error}</p>
              <button
                type="button"
                className="btn btn-ghost btn-sm mt-1"
                onClick={() => performSearch({ q: query, page })}
              >
                <Icon name="refresh" size={14} />
                重试
              </button>
            </div>
          )}

          {!isLoading && data && (
            <>
              <div className="mt-5 flex flex-wrap items-center gap-x-2.5 gap-y-1.5 text-[11px] text-muted">
                <span className="text-ink/90">“{data.query}” 的搜索结果</span>
                <span className="text-muted/40">·</span>
                <span>{data.meta.total} 条</span>
                <span className="text-muted/40">·</span>
                <span>{data.meta.tookMs}ms</span>
                {data.meta.cached && (
                  <span className="rounded-full border border-accent-2/30 bg-accent-2/10 px-2 py-0.5 text-accent-2">
                    缓存命中
                  </span>
                )}
                {data.meta.degraded && (
                  <span className="rounded-full border border-warn/30 bg-warn/10 px-2 py-0.5 text-warn">
                    部分引擎不可用
                  </span>
                )}
              </div>

              <div className="mt-4 space-y-3">
                {data.results.map((result: FusedResult, index: number) => (
                  <ResultCard key={`${result.url}-${index}`} result={result} index={index} />
                ))}
              </div>

              {data.results.length === 0 && (
                <div className="card mt-4 flex flex-col items-center gap-3 p-12 text-center">
                  <span className="flex h-12 w-12 items-center justify-center rounded-full border border-line bg-white/[0.02] text-muted">
                    <Icon name="search-x" size={22} />
                  </span>
                  <p className="text-sm text-ink">没有找到相关结果</p>
                  <p className="max-w-md text-xs leading-relaxed text-muted">
                    试试更换关键词、放宽筛选条件，或在管理后台检查引擎状态（部分引擎可能被风控拦截）。
                  </p>
                </div>
              )}

              <div className="mt-6 card p-4">
                <div className="flex items-center justify-between">
                  <h2 className="text-[11px] font-medium uppercase tracking-wider text-muted">
                    引擎状态
                  </h2>
                  <span className="text-[10px] text-muted/60">
                    {data.meta.enginesRequested.length} 个引擎参与本次检索
                  </span>
                </div>
                <div className="mt-3 flex flex-wrap gap-1.5">
                  {data.engines.map((engine) => (
                    <span
                      key={engine.id}
                      title={engine.error ?? `${engine.count} 条结果${engine.filtered ? `，已过滤 ${engine.filtered} 条无关结果` : ""}`}
                      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] ${STATUS_STYLES[engine.status]}`}
                    >
                      <span className="font-medium">{engineBadge(engine.id).label}</span>
                      <span className="opacity-70">
                        {engine.status === "empty" && engine.filtered
                          ? "无关结果已过滤"
                          : STATUS_LABELS[engine.status]}{" "}
                        · {engine.tookMs}ms
                      </span>
                    </span>
                  ))}
                </div>
              </div>

              {(page > 1 || data.results.length >= data.meta.limit) && (
                <div className="mt-8 flex items-center justify-between">
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    disabled={page <= 1}
                    onClick={() => goToPage(page - 1)}
                  >
                    <Icon name="chevron-left" size={14} />
                    上一页
                  </button>
                  <span className="text-[11px] text-muted">第 {page} 页</span>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    disabled={data.results.length < data.meta.limit || page >= 10}
                    onClick={() => goToPage(page + 1)}
                  >
                    下一页
                    <Icon name="chevron-right" size={14} />
                  </button>
                </div>
              )}
            </>
          )}
        </main>
      )}
    </div>
  );
}
