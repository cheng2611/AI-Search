import { redirect } from "next/navigation";
import { SearchApp } from "@/components/search/search-app";
import { getEnv } from "@/lib/env";
import { listEngineMeta } from "@/lib/engines";
import { getAdminSession } from "@/lib/session";
import { getEngineSettings } from "@/lib/settings";

export const dynamic = "force-dynamic";

export default async function HomePage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string | string[] }>;
}) {
  const session = await getAdminSession();
  if (!session) redirect("/login?next=/");

  const params = await searchParams;
  const rawQuery = Array.isArray(params.q) ? params.q[0] : params.q;
  const initialQuery = typeof rawQuery === "string" ? rawQuery.slice(0, 400) : "";

  const [settings, engines, env] = await Promise.all([
    getEngineSettings(),
    Promise.resolve(listEngineMeta()),
    Promise.resolve(getEnv()),
  ]);

  return (
    <SearchApp
      initialQuery={initialQuery}
      engines={engines}
      enabledEngines={settings.enabled}
      siteName={env.siteName}
    />
  );
}
