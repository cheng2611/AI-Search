import { redirect } from "next/navigation";
import { LoginForm } from "@/components/login/login-form";
import { Logo } from "@/components/ui/logo";
import { APP_NAME } from "@/lib/constants";
import { getEnv, isAdminConfigured } from "@/lib/env";
import { getAdminSession } from "@/lib/session";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "登录",
};

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string }>;
}) {
  const session = await getAdminSession();
  if (session) redirect("/");

  const { next } = await searchParams;
  const safeNext = next && next.startsWith("/") && !next.startsWith("//") ? next : "/";
  const configured = isAdminConfigured();
  const env = getEnv();

  return (
    <div className="relative flex min-h-dvh items-center justify-center overflow-hidden px-4 py-12">
      <div
        aria-hidden
        className="pointer-events-none absolute -left-40 top-[-10rem] h-[28rem] w-[28rem] rounded-full bg-accent/20 blur-[120px]"
      />
      <div
        aria-hidden
        className="pointer-events-none absolute -right-32 bottom-[-12rem] h-[26rem] w-[26rem] rounded-full bg-accent-2/10 blur-[120px]"
      />

      <div className="relative w-full max-w-[26rem]">
        <div className="mb-8 flex flex-col items-center text-center">
          <Logo size={52} className="shadow-[0_20px_50px_-20px_rgba(91,140,255,0.8)]" />
          <h1 className="mt-5 text-2xl font-semibold tracking-tight">
            {APP_NAME}
            <span className="ml-2 align-middle text-xs font-normal text-muted">控制台</span>
          </h1>
          <p className="mt-2 text-sm text-muted">
            聚合多引擎搜索 · 面向 Agent 的 web_search API
          </p>
        </div>

        <div className="card p-6 shadow-[0_30px_80px_-40px_rgba(0,0,0,0.9)]">
          <LoginForm
            nextPath={safeNext}
            adminConfigured={configured}
            sessionHours={env.adminSessionHours}
          />
        </div>

        <div className="mt-6 space-y-2 text-center text-[11px] leading-relaxed text-muted/70">
          <p className="flex items-center justify-center gap-1.5">
            <span className="inline-block h-1.5 w-1.5 rounded-full bg-accent-2/80" />
            密码在浏览器端完成 SHA-256，服务端仅保存 scrypt 哈希
          </p>
          <p>会话 Cookie 使用 AES-256-GCM 加密 · HttpOnly · SameSite=Lax</p>
          <p>
            Agent 接入请使用{" "}
            <a className="text-accent/80 hover:text-accent" href="/api/openapi.json" target="_blank" rel="noreferrer">
              OpenAPI 规范
            </a>
          </p>
        </div>
      </div>
    </div>
  );
}
