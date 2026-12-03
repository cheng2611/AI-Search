export type EngineCategory = "web" | "news" | "it" | "reference";

/** 0 = 关闭，1 = 中等，2 = 严格 */
export type SafeSearch = 0 | 1 | 2;

export type TimeRange = "day" | "week" | "month" | "year";

export interface SearchContext {
  query: string;
  lang: string;
  safeSearch: SafeSearch;
  timeRange?: TimeRange;
  page: number;
  /** 该引擎期望返回的结果条数 */
  limit: number;
  timeoutMs: number;
  signal?: AbortSignal;
}

export interface EngineResult {
  title: string;
  url: string;
  snippet: string;
  publishedAt?: string;
}

export type EngineErrorCode =
  | "timeout"
  | "blocked"
  | "http"
  | "network"
  | "parse"
  | "config"
  | "unknown";

export class EngineError extends Error {
  readonly code: EngineErrorCode;

  constructor(code: EngineErrorCode, message: string) {
    super(message);
    this.name = "EngineError";
    this.code = code;
  }
}

export interface EngineMeta {
  id: string;
  name: string;
  homepage: string;
  description: string;
  categories: EngineCategory[];
  defaultEnabled: boolean;
  /** 需要的环境变量，用于后台提示 */
  requiresEnv?: string;
  mode: "html" | "api" | "upstream";
}

export interface Engine extends EngineMeta {
  search(ctx: SearchContext): Promise<EngineResult[]>;
}
