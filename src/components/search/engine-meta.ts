export interface EngineBadgeMeta {
  label: string;
  className: string;
}

export const ENGINE_BADGES: Record<string, EngineBadgeMeta> = {
  sogou: {
    label: "搜狗",
    className: "border-orange-400/30 bg-orange-400/10 text-orange-200",
  },
  so360: {
    label: "360 搜索",
    className: "border-emerald-400/30 bg-emerald-400/10 text-emerald-200",
  },
  baidu: {
    label: "百度",
    className: "border-sky-400/30 bg-sky-400/10 text-sky-200",
  },
  wikipedia: {
    label: "Wikipedia",
    className: "border-slate-300/30 bg-slate-300/10 text-slate-200",
  },
  stackexchange: {
    label: "Stack Overflow",
    className: "border-amber-400/30 bg-amber-400/10 text-amber-200",
  },
};

export function engineBadge(id: string): EngineBadgeMeta {
  return ENGINE_BADGES[id] ?? { label: id, className: "border-line bg-white/5 text-muted" };
}
