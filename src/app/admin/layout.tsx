import { redirect } from "next/navigation";
import { AdminNav } from "@/components/admin/admin-nav";
import { getEnv } from "@/lib/env";
import { getAdminSession } from "@/lib/session";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "管理后台",
};

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const session = await getAdminSession();
  if (!session) redirect("/login?next=/admin");

  const env = getEnv();

  return (
    <div className="min-h-dvh lg:grid lg:grid-cols-[252px_1fr]">
      <AdminNav siteName={env.siteName} sessionExpiresAt={session.exp} />
      <div className="min-w-0">
        <main className="mx-auto max-w-5xl px-4 py-7 sm:px-6 lg:px-8 lg:py-10">{children}</main>
      </div>
    </div>
  );
}
