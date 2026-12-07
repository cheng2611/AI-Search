import { EngineError } from "./types";

export const DESKTOP_UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/133.0.0.0 Safari/537.36";

export const BOT_UA = "AI-SearchBot/1.0 (meta search aggregator; +https://github.com/ai-search)";

export const MOBILE_UA =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1";

export interface FetchOptions {
  method?: "GET" | "POST";
  body?: string | URLSearchParams;
  headers?: Record<string, string>;
  timeoutMs: number;
  signal?: AbortSignal;
}

export interface FetchTextResult {
  status: number;
  body: string;
  finalUrl: string;
}

const MAX_ENGINE_RESPONSE_BYTES = 2 * 1024 * 1024;

async function readLimitedBody(response: Response, maxBytes: number): Promise<string> {
  const declared = Number(response.headers.get("content-length") ?? "");
  if (Number.isFinite(declared) && declared > maxBytes) {
    throw new EngineError("parse", "上游响应体过大");
  }

  if (!response.body) return "";

  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel().catch(() => undefined);
        throw new EngineError("parse", "上游响应体过大");
      }
      chunks.push(value);
    }
  } finally {
    try {
      reader.releaseLock();
    } catch {
      // 已 cancel 时忽略
    }
  }

  const merged = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder().decode(merged);
}

/**
 * 带超时与错误归类的文本抓取。
 * 引擎层不直接调用 fetch，便于统一处理超时、403/429（风控）与网络错误。
 */
export async function fetchText(url: string, options: FetchOptions): Promise<FetchTextResult> {
  if (options.signal?.aborted) {
    throw new EngineError("timeout", "请求已取消");
  }

  const controller = new AbortController();
  const timeoutMs = Math.max(1000, options.timeoutMs);
  const timer = setTimeout(() => {
    controller.abort(new Error("engine-timeout"));
  }, timeoutMs);

  const onExternalAbort = () => controller.abort(new Error("request-aborted"));
  options.signal?.addEventListener("abort", onExternalAbort, { once: true });

  try {
    const response = await fetch(url, {
      method: options.method ?? "GET",
      headers: {
        "user-agent": DESKTOP_UA,
        accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        "accept-language": "zh-CN,zh;q=0.9,en;q=0.8",
        ...options.headers,
      },
      body: options.body,
      redirect: "follow",
      cache: "no-store",
      signal: controller.signal,
    });

    const body = await readLimitedBody(response, MAX_ENGINE_RESPONSE_BYTES);

    if (!response.ok) {
      const code = response.status === 403 || response.status === 429 ? "blocked" : "http";
      throw new EngineError(code, `HTTP ${response.status}`);
    }

    return { status: response.status, body, finalUrl: response.url || url };
  } catch (error) {
    if (error instanceof EngineError) throw error;
    if (controller.signal.aborted) {
      throw new EngineError("timeout", `请求超时（${timeoutMs}ms）`);
    }
    throw new EngineError(
      "network",
      error instanceof Error ? error.message : "网络请求失败",
    );
  } finally {
    clearTimeout(timer);
    options.signal?.removeEventListener("abort", onExternalAbort);
  }
}
