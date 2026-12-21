export interface SampleItem {
  id: string;
  label: string;
  status: "ready" | "warning";
}

export interface SampleDataset {
  source: "local-example";
  items: SampleItem[];
}

export function validateSampleDataset(input: unknown): SampleDataset {
  if (typeof input !== "object" || input === null) {
    throw new Error("示例数据必须为对象");
  }
  const candidate = input as { source?: unknown; items?: unknown };
  if (candidate.source !== "local-example") {
    throw new Error("示例数据来源必须显式标注为 local-example");
  }
  if (!Array.isArray(candidate.items)) {
    throw new Error("示例数据 items 必须为数组");
  }
  const items: SampleItem[] = candidate.items.map((raw, index) => {
    if (typeof raw !== "object" || raw === null) {
      throw new Error(`items[${index}] 必须为对象`);
    }
    const item = raw as { id?: unknown; label?: unknown; status?: unknown };
    if (typeof item.id !== "string" || typeof item.label !== "string") {
      throw new Error(`items[${index}] 缺少字符串 id 或 label`);
    }
    if (item.status !== "ready" && item.status !== "warning") {
      throw new Error(`items[${index}] status 非法`);
    }
    return { id: item.id, label: item.label, status: item.status };
  });
  return { source: "local-example", items };
}

export const LOCAL_SAMPLE_OK: SampleDataset = {
  source: "local-example",
  items: [
    { id: "sample-1", label: "工程环境检查", status: "ready" },
    { id: "sample-2", label: "静态与边界检查", status: "ready" },
    { id: "sample-3", label: "本地回滚演练", status: "warning" },
  ],
};

export async function loadLocalSample(options: {
  shouldFail: boolean;
  delayMs?: number;
  signal?: AbortSignal;
}): Promise<SampleDataset> {
  const delayMs = options.delayMs ?? 120;
  await new Promise<void>((resolve, reject) => {
    if (options.signal?.aborted) {
      reject(new DOMException("请求已取消", "AbortError"));
      return;
    }
    const timer = setTimeout(resolve, delayMs);
    options.signal?.addEventListener(
      "abort",
      () => {
        clearTimeout(timer);
        reject(new DOMException("请求已取消", "AbortError"));
      },
      { once: true },
    );
  });

  if (options.shouldFail) {
    throw new Error("本地示例模拟异常：可点击重试恢复");
  }

  return validateSampleDataset(LOCAL_SAMPLE_OK);
}
