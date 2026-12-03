import { APP_NAME } from "@/lib/constants";

export function Logo({ size = 34, className = "" }: { size?: number; className?: string }) {
  return (
    <span
      className={`inline-flex shrink-0 items-center justify-center overflow-hidden rounded-[10px] ${className}`}
      style={{ width: size, height: size }}
    >
      <svg viewBox="0 0 32 32" width={size} height={size} aria-label={APP_NAME} role="img">
        <defs>
          <linearGradient id="ais-logo-gradient" x1="0" y1="0" x2="32" y2="32">
            <stop offset="0%" stopColor="#6d9bff" />
            <stop offset="55%" stopColor="#4f7df0" />
            <stop offset="100%" stopColor="#2fd8c8" />
          </linearGradient>
        </defs>
        <rect width="32" height="32" rx="9" fill="url(#ais-logo-gradient)" />
        <circle cx="14" cy="14" r="5.6" fill="none" stroke="white" strokeWidth="2.1" opacity="0.95" />
        <path
          d="M18.6 18.6 23.6 23.6"
          stroke="white"
          strokeWidth="2.4"
          strokeLinecap="round"
          opacity="0.95"
        />
        <circle cx="24.4" cy="8" r="1.5" fill="white" opacity="0.85" />
      </svg>
    </span>
  );
}
