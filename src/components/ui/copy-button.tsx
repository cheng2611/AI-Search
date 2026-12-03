"use client";

import { useState } from "react";
import { Icon } from "./icons";

interface CopyButtonProps {
  value: string;
  label?: string;
  copiedLabel?: string;
  className?: string;
}

export function CopyButton({
  value,
  label = "复制",
  copiedLabel = "已复制",
  className = "btn btn-ghost btn-sm",
}: CopyButtonProps) {
  const [copied, setCopied] = useState(false);

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      // 剪贴板不可用时退化为选中文本
      const textarea = document.createElement("textarea");
      textarea.value = value;
      document.body.appendChild(textarea);
      textarea.select();
      document.execCommand("copy");
      document.body.removeChild(textarea);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    }
  }

  return (
    <button type="button" onClick={handleCopy} className={className} aria-label={label}>
      <Icon name={copied ? "check" : "copy"} size={14} />
      {copied ? copiedLabel : label}
    </button>
  );
}
