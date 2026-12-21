import { useCallback, useEffect, useRef, useState } from "react";
import { createLatestRequestTracker } from "../../shared/request.js";
import { loadLocalSample, type SampleDataset } from "../../shared/sample-data.js";

export function SampleCard() {
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");
  const [dataset, setDataset] = useState<SampleDataset | null>(null);
  const [errorMessage, setErrorMessage] = useState<string>("");
  const trackerRef = useRef(createLatestRequestTracker());

  const runLoad = useCallback((shouldFail: boolean) => {
    const id = trackerRef.current.next();
    const controller = new AbortController();
    setStatus("loading");
    setErrorMessage("");

    loadLocalSample({ shouldFail, signal: controller.signal })
      .then((data) => {
        if (!trackerRef.current.isLatest(id)) return;
        setDataset(data);
        setStatus("ready");
      })
      .catch((error: unknown) => {
        if (!trackerRef.current.isLatest(id)) return;
        setErrorMessage(error instanceof Error ? error.message : String(error));
        setStatus("error");
      });

    return () => controller.abort();
  }, []);

  useEffect(() => runLoad(false), [runLoad]);

  return (
    <section
      aria-label="本地示例数据"
      style={{ border: "1px solid var(--fi-border)", padding: 16 }}
    >
      <p style={{ color: "var(--fi-muted)", marginTop: 0 }}>数据来源：本地示例（无需后端）</p>
      {status === "loading" && <p role="status">加载中...</p>}
      {status === "error" && (
        <div role="alert">
          <p style={{ color: "var(--fi-danger)" }}>{errorMessage}</p>
          <button type="button" onClick={() => runLoad(false)}>
            重试加载
          </button>
        </div>
      )}
      {status === "ready" && dataset && (
        <div>
          <ul>
            {dataset.items.map((item) => (
              <li key={item.id}>
                {item.label}（{item.status}）
              </li>
            ))}
          </ul>
          <button type="button" onClick={() => runLoad(true)}>
            模拟异常
          </button>
        </div>
      )}
    </section>
  );
}
