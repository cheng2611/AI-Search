import { engineBadge } from "./engine-meta";
import { Icon } from "@/components/ui/icons";
import type { FusedResult } from "@/lib/search/types";

function domainOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}

function formatDate(value?: string): string | null {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return new Intl.DateTimeFormat("zh-CN", { month: "short", day: "numeric", year: "numeric" }).format(date);
}

export function ResultCard({ result, index }: { result: FusedResult; index: number }) {
  const domain = domainOf(result.url);
  const publishedAt = formatDate(result.publishedAt);

  return (
    <article
      className="card card-hover group animate-fade-up p-4 sm:p-5"
      style={{ animationDelay: `${Math.min(index, 8) * 35}ms` }}
    >
      <div className="flex items-center gap-2 text-[11px] text-muted">
        <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-md border border-line bg-panel-2 text-[10px] font-semibold uppercase text-muted">
          {domain.charAt(0)}
        </span>
        <span className="truncate">{domain}</span>
        {publishedAt && (
          <>
            <span className="text-muted/40">·</span>
            <span className="inline-flex items-center gap-1 whitespace-nowrap">
              <Icon name="clock" size={11} />
              {publishedAt}
            </span>
          </>
        )}
      </div>

      <h3 className="mt-2 text-[15px] font-medium leading-snug sm:text-base">
        <a
          href={result.url}
          target="_blank"
          rel="noopener noreferrer"
          className="text-ink transition-colors group-hover:text-accent"
        >
          {result.title}
        </a>
      </h3>

      {result.snippet ? (
        <p className="mt-1.5 line-clamp-3 text-[13px] leading-relaxed text-muted">{result.snippet}</p>
      ) : (
        <p className="mt-1.5 text-[13px] italic text-muted/50">（该结果没有摘要）</p>
      )}

      <div className="mt-3 flex flex-wrap items-center gap-1.5">
        {result.engines.map((engine) => {
          const meta = engineBadge(engine);
          return (
            <span
              key={engine}
              className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-medium ${meta.className}`}
            >
              {meta.label}
            </span>
          );
        })}
        <span className="ml-auto font-mono text-[10px] text-muted/50">
          RRF {result.score.toFixed(3)}
        </span>
        <a
          href={result.url}
          target="_blank"
          rel="noopener noreferrer"
          className="rounded p-1 text-muted/50 transition hover:text-accent"
          aria-label="在新窗口打开"
        >
          <Icon name="external" size={13} />
        </a>
      </div>
    </article>
  );
}
