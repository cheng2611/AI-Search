import { getEnv } from "../env";
import { duckduckgo } from "./duckduckgo";
import { bing } from "./bing";
import { mojeek } from "./mojeek";
import { sogou } from "./sogou";
import { so360 } from "./so360";
import { baidu } from "./baidu";
import { yandex } from "./yandex";
import { google } from "./google";
import { yahoo } from "./yahoo";
import { startpage } from "./startpage";
import { qwant } from "./qwant";
import { ecosia } from "./ecosia";
import { brave } from "./brave";
import { wikipedia } from "./wikipedia";
import { stackexchange } from "./stackexchange";
import { searxng } from "./searxng";
import type { Engine } from "./types";

export const ENGINES: Engine[] = [
  duckduckgo,
  bing,
  mojeek,
  sogou,
  so360,
  baidu,
  yandex,
  google,
  yahoo,
  startpage,
  qwant,
  ecosia,
  brave,
  wikipedia,
  stackexchange,
  searxng,
];

export function getEngine(id: string): Engine | undefined {
  return ENGINES.find((engine) => engine.id === id);
}

export function isEngineAvailable(engine: Engine): boolean {
  if (engine.id === "searxng") return Boolean(getEnv().searxngUrl);
  return true;
}

export function engineMode(engine: Engine): "html" | "api" | "upstream" {
  if (engine.id === "brave") return getEnv().braveApiKey ? "api" : "html";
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
  const env = getEnv();
  return ENGINES.filter((engine) => {
    if (!isEngineAvailable(engine)) return false;
    if (engine.id === "brave") return Boolean(env.braveApiKey);
    if (engine.id === "searxng") return Boolean(env.searxngUrl);
    return engine.defaultEnabled;
  }).map((engine) => engine.id);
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
    if (!engine || !isEngineAvailable(engine)) continue;
    seen.add(normalized);
    engines.push(engine);
  }
  return engines;
}

export function knownEngineIds(): string[] {
  return ENGINES.map((engine) => engine.id);
}
