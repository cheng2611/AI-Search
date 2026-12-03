import { KeysManager } from "@/components/admin/keys-manager";
import { listApiKeys } from "@/lib/keys";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "API Keys",
};

export default async function AdminKeysPage() {
  const keys = await listApiKeys();
  return <KeysManager initialKeys={keys} />;
}
