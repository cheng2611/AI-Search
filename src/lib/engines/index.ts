import { getEnv } from "../env";
import { sogou } from "./sogou";
import { so360 } from "./so360";
import { baidu } from "./baidu";
import { wikipedia } from "./wikipedia";
import { stackexchange } from "./stackexchange";
import type { Engine } from "./types";

export const ENGINES: Engine[] = [
  sogou,
  so360,
  baidu,
  wikipedia,
  stackexchange,
];

export function getEngine(id: string): Engine | undefined {
  return ENGINES.find((engine) => engine.id === id);
}

export function isEngineAvailable(_engine: Engine): boolean {
  return true;
}

export function engineMode(engine: Engine): "html" | "api" | "upstream" {
  return engine.mode;
}

export interface EngineMetaView {
  id: string;
  name: string;
  homepage: string;
  description: string;
  categories: string[];
  mode: "html" | "api" | "upstream";
  requiresEnv?: string;
  available: boolean;
  defaultEnabled: boolean;
}

export function defaultEngineIds(): string[] {
  return ENGINES.filter((engine) => engine.defaultEnabled).map((engine) => engine.id);
}

export function listEngineMeta(): EngineMetaView[] {
  return ENGINES.map((engine) => ({
    id: engine.id,
    name: engine.name,
    homepage: engine.homepage,
    description: engine.description,
    categories: engine.categories,
    mode: engineMode(engine),
    requiresEnv: engine.requiresEnv,
    available: isEngineAvailable(engine),
    defaultEnabled: engine.defaultEnabled,
  }));
}

/** 校验并解析用户请求的引擎；返回去重后的可用引擎实例 */
export function resolveEngines(ids: string[]): Engine[] {
  const seen = new Set<string>();
  const engines: Engine[] = [];
  for (const id of ids) {
    const normalized = id.trim().toLowerCase();
    if (!normalized || seen.has(normalized)) continue;
    const engine = getEngine(normalized);
    if (!engine) continue;
    seen.add(normalized);
    engines.push(engine);
  }
  return engines;
}

export function knownEngineIds(): string[] {
  return ENGINES.map((engine) => engine.id);
}
