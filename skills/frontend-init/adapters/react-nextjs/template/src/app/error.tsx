"use client";

import { useEffect } from "react";
import { recordLocalEvent } from "@/shared/observability";

interface ErrorPageProps {
  error: Error & { digest?: string };
  reset: () => void;
}

export default function AppError({ error, reset }: ErrorPageProps) {
  useEffect(() => {
    recordLocalEvent({
      eventType: "render-error",
      status: error.digest ?? "client-error",
    });
  }, [error]);

  return (
    <main style={{ padding: "2rem", maxWidth: "40rem", margin: "0 auto" }}>
      <h1>页面渲染异常</h1>
      <p>应用遇到意外错误，已记录脱敏本地事件。请尝试恢复或返回首页。</p>
      <div style={{ display: "flex", gap: "0.75rem", marginTop: "1rem" }}>
        <button type="button" onClick={reset}>
          重试恢复
        </button>
        <a href="/">返回首页</a>
      </div>
    </main>
  );
}
