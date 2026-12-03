"use client";

import { useState, type FormEvent } from "react";
import { Icon } from "@/components/ui/icons";

interface LoginFormProps {
  nextPath: string;
  adminConfigured: boolean;
  sessionHours: number;
}

async function sha256Hex(value: string): Promise<string> {
  if (!globalThis.crypto?.subtle) {
    throw new Error("当前环境不支持 WebCrypto，请通过 HTTPS 或 localhost 访问");
  }
  const data = new TextEncoder().encode(value);
  const digest = await globalThis.crypto.subtle.digest("SHA-256", data);
  return Array.from(new Uint8Array(digest))
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

export function LoginForm({ nextPath, adminConfigured, sessionHours }: LoginFormProps) {
  const [password, setPassword] = useState("");
  const [visible, setVisible] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!password || loading) return;

    setLoading(true);
    setError(null);

    try {
      const digest = await sha256Hex(password);
      const response = await fetch("/api/admin/login", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ p: digest }),
      });

      if (!response.ok) {
        const payload = (await response.json().catch(() => null)) as
          | { error?: { message?: string; code?: string } }
          | null;
        if (response.status === 429) {
          setError("尝试次数过多，请 15 分钟后再试");
        } else if (response.status === 503) {
          setError("管理员密码尚未配置，请检查环境变量 ADMIN_PASSWORD_HASH / ADMIN_PASSWORD");
        } else {
          setError(payload?.error?.message ?? "登录失败，请稍后重试");
        }
        setLoading(false);
        return;
      }

      // 全量跳转，确保携带新的加密 Cookie 重新渲染服务端组件
      window.location.assign(nextPath);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "登录失败，请稍后重试");
      setLoading(false);
    }
  }

  if (!adminConfigured) {
    return (
      <div className="space-y-4">
        <div className="flex items-start gap-2.5 rounded-xl border border-warn/30 bg-warn/10 p-3 text-xs leading-relaxed text-warn">
          <Icon name="alert" size={16} className="mt-0.5 shrink-0" />
          <div>
            <p className="font-medium">管理员密码未配置</p>
            <p className="mt-1 text-warn/80">
              请在环境变量中设置 <code className="font-mono">ADMIN_PASSWORD_HASH</code>（推荐）或{" "}
              <code className="font-mono">ADMIN_PASSWORD</code>，然后重新部署。
            </p>
          </div>
        </div>
        <pre className="code-block text-[11px]">npm run hash-password -- &quot;你的密码&quot;</pre>
      </div>
    );
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <div>
        <label htmlFor="admin-password" className="mb-2 block text-xs font-medium text-muted">
          管理员密码
        </label>
        <div className="relative">
          <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted/70">
            <Icon name="lock" size={16} />
          </span>
          <input
            id="admin-password"
            type={visible ? "text" : "password"}
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            placeholder="输入管理员密码"
            autoComplete="current-password"
            autoFocus
            className="input pl-9 pr-10"
            disabled={loading}
          />
          <button
            type="button"
            onClick={() => setVisible((value) => !value)}
            className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-md p-1 text-muted/70 transition hover:text-ink"
            aria-label={visible ? "隐藏密码" : "显示密码"}
          >
            <Icon name={visible ? "eye-off" : "eye"} size={16} />
          </button>
        </div>
      </div>

      {error && (
        <div className="flex items-start gap-2 rounded-lg border border-danger/30 bg-danger/10 p-2.5 text-xs text-danger">
          <Icon name="alert" size={14} className="mt-0.5 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      <button type="submit" className="btn btn-primary w-full" disabled={loading || !password}>
        {loading ? (
          <>
            <Icon name="loader" size={16} className="animate-spin" />
            正在验证…
          </>
        ) : (
          <>
            登录控制台
            <Icon name="arrow-right" size={16} />
          </>
        )}
      </button>

      <p className="text-center text-[11px] text-muted/60">
        会话有效期 {sessionHours} 小时 · 退出后需重新验证
      </p>
    </form>
  );
}
