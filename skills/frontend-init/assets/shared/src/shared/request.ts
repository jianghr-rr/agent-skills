export type RequestErrorKind = "timeout" | "cancelled" | "invalid-response" | "network" | "http";

export class RequestFailure extends Error {
  readonly kind: RequestErrorKind;
  readonly status?: number;
  readonly traceId?: string;

  constructor(
    kind: RequestErrorKind,
    message: string,
    options?: { status?: number; traceId?: string },
  ) {
    super(message);
    this.name = "RequestFailure";
    this.kind = kind;
    this.status = options?.status;
    this.traceId = options?.traceId;
  }
}

export interface RequestOptions {
  timeoutMs?: number;
  signal?: AbortSignal;
  traceId?: string;
}

/**
 * Framework-agnostic fetch wrapper supporting timeout, cancellation, and error classification.
 * Never retries non-idempotent mutations automatically.
 */
export async function fetchJsonWithGuard<T>(
  url: string,
  parse: (input: unknown) => T,
  options: RequestOptions = {},
): Promise<T> {
  const timeoutMs = options.timeoutMs ?? 8000;
  const controller = new AbortController();
  let timedOut = false;

  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);

  const onExternalAbort = () => {
    controller.abort();
  };

  if (options.signal) {
    if (options.signal.aborted) {
      clearTimeout(timer);
      throw new RequestFailure("cancelled", "请求已取消");
    }
    options.signal.addEventListener("abort", onExternalAbort, { once: true });
  }

  try {
    const headers: Record<string, string> = {};
    if (options.traceId) {
      headers["x-trace-id"] = options.traceId;
    }

    const response = await fetch(url, { method: "GET", headers, signal: controller.signal });
    const traceId = response.headers.get("x-trace-id") ?? options.traceId;

    if (!response.ok) {
      throw new RequestFailure("http", `请求失败（HTTP ${response.status}）`, {
        status: response.status,
        traceId,
      });
    }

    let raw: unknown;
    try {
      raw = await response.json();
    } catch {
      throw new RequestFailure("invalid-response", "响应不是合法 JSON", { traceId });
    }

    try {
      return parse(raw);
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      throw new RequestFailure("invalid-response", `响应校验失败: ${detail}`, { traceId });
    }
  } catch (error) {
    if (error instanceof RequestFailure) {
      throw error;
    }
    if (timedOut) {
      throw new RequestFailure("timeout", `请求超时（>${timeoutMs}ms）`);
    }
    if (options.signal?.aborted) {
      throw new RequestFailure("cancelled", "请求已取消");
    }
    const message = error instanceof Error ? error.message : String(error);
    throw new RequestFailure("network", `网络异常: ${message}`);
  } finally {
    clearTimeout(timer);
    if (options.signal) {
      options.signal.removeEventListener("abort", onExternalAbort);
    }
  }
}

/**
 * Ensures stale responses from earlier requests never overwrite newer UI state.
 */
export function createLatestRequestTracker() {
  let latestId = 0;
  return {
    next(): number {
      latestId += 1;
      return latestId;
    },
    isLatest(id: number): boolean {
      return id === latestId;
    },
  };
}
