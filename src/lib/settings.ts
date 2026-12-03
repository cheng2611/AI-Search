import { getEnv } from "./env";
import { defaultEngineIds, listEngineMeta } from "./engines";

export interface EngineSettingsView {
  enabled: string[];
  source: "env";
  updatedAt: null;
}

function availableIds(): Set<string> {
  return new Set(
    listEngineMeta()
      .filter((engine) => engine.available)
      .map((engine) => engine.id),
  );
}

/**
 * 引擎启用列表只来自 `SEARCH_ENGINES` 环境变量（无持久化配置）。
 * 未配置时回退到内置默认列表；不可用引擎（缺少对应 env）会被过滤。
 */
export function getEngineSettings(): EngineSettingsView {
  const available = availableIds();
  const configured = getEnv().defaultEngines.filter((id) => available.has(id));

  return {
    enabled: configured.length > 0 ? configured : defaultEngineIds(),
    source: "env",
    updatedAt: null,
  };
}
