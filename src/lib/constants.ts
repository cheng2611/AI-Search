/**
 * 全局常量。注意：NEXT_PUBLIC_* 变量会在构建期内联到客户端包中。
 */

export const APP_NAME = process.env.NEXT_PUBLIC_APP_NAME?.trim() || "AI Search";
export const APP_VERSION = "1.0.0";

export const SESSION_COOKIE = "ais_session";

export const API_KEY_PREFIX = "sk_live";
export const API_KEY_SCOPES = ["search"] as const;
export type ApiKeyScope = (typeof API_KEY_SCOPES)[number];

/** Reciprocal Rank Fusion 常数，越大越平滑 */
export const RRF_K = 60;

export const MAX_QUERY_LENGTH = 400;
export const MAX_RESULTS_PER_PAGE = 30;
export const DEFAULT_RESULTS_PER_PAGE = 10;
export const MAX_PAGE = 10;
