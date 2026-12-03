import type { SearchResponsePayload } from "./search/types";

/** 把搜索结果序列化为 Markdown，方便直接喂给 LLM / Agent */
export function toMarkdown(payload: SearchResponsePayload): string {
  const lines: string[] = [];
  lines.push(`# 搜索结果：${payload.query}`);
  lines.push("");

  if (payload.results.length === 0) {
    lines.push("_没有找到相关结果。_");
    lines.push("");
  }

  payload.results.forEach((result, index) => {
    lines.push(`${index + 1}. [${result.title}](${result.url})`);
    if (result.snippet) {
      lines.push(`   ${result.snippet}`);
    }
    const engines = result.engines.join(", ");
    lines.push(`   - 来源引擎：${engines} · 相关度：${result.score.toFixed(4)}`);
    lines.push("");
  });

  const engineSummary = payload.engines
    .map((engine) => `${engine.id}:${engine.status}(${engine.count})`)
    .join(", ");
  lines.push(
    `---\n_共 ${payload.meta.total} 条结果，耗时 ${payload.meta.tookMs}ms，引擎状态：${engineSummary}_`,
  );

  return lines.join("\n");
}

/** 纯文本格式，适合直接塞进上下文窗口 */
export function toPlainText(payload: SearchResponsePayload): string {
  const lines: string[] = [`搜索结果：${payload.query}`, ""];
  payload.results.forEach((result, index) => {
    lines.push(`${index + 1}. ${result.title}`);
    lines.push(`   ${result.url}`);
    if (result.snippet) lines.push(`   ${result.snippet}`);
  });
  return lines.join("\n");
}

/* -------------------------------------------------------------------------- */
/*                            DSH provider 归一化格式                          */
/* -------------------------------------------------------------------------- */

/**
 * 与 DSH `WebSearchSource` / `WebSearchResult` 对齐的结构：
 *   interface WebSearchSource { url; title?; snippet?; summary?; publishedAt? }
 *   interface WebSearchResult { content?; sources[]; truncated }
 *
 * DSH 的 provider 插件可以直接把本响应作为 `search()` 的返回值，
 * 不需要在 DSH 端再做字段映射；`dsh-tool-web` 会负责渲染成模型文本。
 */
export interface DshSearchSource {
  url: string;
  title?: string;
  snippet?: string;
  summary?: string;
  publishedAt?: string;
}

export interface DshSearchResult {
  content?: string;
  sources: DshSearchSource[];
  truncated: boolean;
}

export function toDshResult(payload: SearchResponsePayload): DshSearchResult {
  return {
    // 本服务不生成摘要答案；DSH 的 content 是可选字段，省略即可
    sources: payload.results.map((result) => {
      const source: DshSearchSource = { url: result.url };
      if (result.title) source.title = result.title;
      if (result.snippet) source.snippet = result.snippet;
      if (result.summary) source.summary = result.summary;
      if (result.publishedAt) source.publishedAt = result.publishedAt;
      return source;
    }),
    // 截断由 DSH seam 根据 maxResults 统一处理，provider 侧返回 false
    truncated: false,
  };
}
