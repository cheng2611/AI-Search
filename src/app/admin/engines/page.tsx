import { EnginesManager } from "@/components/admin/engines-manager";
import { listEngineMeta } from "@/lib/engines";
import { getEngineSettings } from "@/lib/settings";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "搜索引擎",
};

export default function AdminEnginesPage() {
  const engines = listEngineMeta();
  const settings = getEngineSettings();
  return <EnginesManager engines={engines} enabled={settings.enabled} />;
}
