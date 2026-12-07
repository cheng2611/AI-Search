import type { EngineResult } from "../engines/types";

/** 客户端可用的引擎元信息（不含服务端实现） */
export interface EngineOption {
  id: string;
  name: string;
  description: string;
  homepage: string;
  categories: string[];
  mode: string;
  available: boolean;
  defaultEnabled: boolean;
  requiresEnv?: string;
}

/** 融合后的单条结果（客户端与服务端共用，勿在此文件引入 node 内置模块） */
export interface FusedResult extends EngineResult {
  engines: string[];
  score: number;
  /** 服务端抓取正文后的较长摘录（仅 format=dsh 等按需场景填充） */
  summary?: string;
}

export type EngineRunStatus = "ok" | "empty" | "timeout" | "blocked" | "error";

export interface EngineRun {
  id: string;
  name: string;
  status: EngineRunStatus;
  count: number;
  tookMs: number;
  /** 因与查询无任何词面交集而被过滤掉的结果数 */
  filtered?: number;
  error?: string;
}

export interface SearchMeta {
  requestId: string;
  tookMs: number;
  total: number;
  page: number;
  limit: number;
  cached: boolean;
  degraded: boolean;
  failedEngines: string[];
  enginesRequested: string[];
  timestamp: number;
  version: string;
}

export interface SearchResponsePayload {
  query: string;
  results: FusedResult[];
  engines: EngineRun[];
  meta: SearchMeta;
}
