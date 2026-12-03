"use client";

import { useState } from "react";
import { CopyButton } from "@/components/ui/copy-button";

export interface CodeTab {
  id: string;
  label: string;
  code: string;
}

export function CodeTabs({ tabs }: { tabs: CodeTab[] }) {
  const [active, setActive] = useState(tabs[0]?.id ?? "");
  const current = tabs.find((tab) => tab.id === active) ?? tabs[0];

  return (
    <div className="overflow-hidden rounded-xl border border-line bg-[#060a12]">
      <div className="flex items-center justify-between gap-2 border-b border-line px-3 py-2">
        <div className="flex items-center gap-1">
          {tabs.map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActive(tab.id)}
              className={`rounded-md px-2.5 py-1 text-[11px] transition ${
                tab.id === current?.id
                  ? "bg-white/[0.06] text-ink"
                  : "text-muted/60 hover:text-muted"
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
        {current && <CopyButton value={current.code} className="btn btn-ghost btn-sm" />}
      </div>
      <pre className="code-block border-0 bg-transparent text-[11.5px]">{current?.code ?? ""}</pre>
    </div>
  );
}
