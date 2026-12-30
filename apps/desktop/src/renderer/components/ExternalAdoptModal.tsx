import type { DiscoveredExternalInstallation, ProvenanceConfidence } from "@skill-studio/shared";
import { type ReactElement, useCallback, useEffect, useState } from "react";

interface AdoptPlanView {
  readonly installPath: string;
  readonly skillName: string;
  readonly resultingKind: "external" | "adapted";
  readonly hostTargets: Array<{ hostId: string; scope: string }>;
  readonly steps: string[];
  readonly canExecute: boolean;
  readonly blockReason: string | null;
  readonly planDigest: string;
  readonly installation: DiscoveredExternalInstallation;
}

interface UpstreamCheckView {
  readonly status: "up-to-date" | "update-available" | "check-failed";
  readonly localModified: boolean;
  readonly errorMessage: string | null;
}

const CONFIDENCE_BADGES: Readonly<
  Record<ProvenanceConfidence, { label: string; bg: string; fg: string }>
> = {
  verified: { label: "来源已核实", bg: "#dcfce7", fg: "#166534" },
  probable: { label: "线索推测（待人工确认）", bg: "#fef9c3", fg: "#854d0e" },
  unverified: { label: "来源未核实（仅名称匹配）", bg: "#fee2e2", fg: "#991b1b" },
};

const ADOPTABLE_LABELS: Readonly<
  Record<DiscoveredExternalInstallation["adoptableStatus"], string>
> = {
  eligible: "可显式接管",
  "blocked-protected": "受保护资产，禁止接管",
  "blocked-unmanaged-owner": "原管理关系无法安全解除",
  "blocked-unknown-origin": "归属无法确认，禁止接管",
};

const UPSTREAM_LABELS: Readonly<Record<UpstreamCheckView["status"], string>> = {
  "up-to-date": "已是最新",
  "update-available": "上游有更新",
  "check-failed": "检查失败",
};

const btn = {
  padding: "5px 10px",
  borderRadius: 6,
  border: "1px solid #cbd5e1",
  backgroundColor: "#ffffff",
  cursor: "pointer",
  fontSize: 12,
} as const;

export interface ExternalAdoptModalProps {
  readonly plan: AdoptPlanView;
  readonly onCancel: () => void;
  readonly onConfirm: () => Promise<void> | void;
}

/** Multi-step migration plan preview & explicit adopt confirmation dialog (T050). */
export function ExternalAdoptModal(props: ExternalAdoptModalProps): ReactElement {
  const { plan, onCancel, onConfirm } = props;
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="外部安装接管迁移计划"
      style={{
        position: "fixed",
        inset: 0,
        backgroundColor: "rgba(15, 23, 42, 0.45)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
      }}
    >
      <div
        style={{
          backgroundColor: "#ffffff",
          borderRadius: 10,
          padding: 20,
          width: 560,
          display: "flex",
          flexDirection: "column",
          gap: 10,
          fontSize: 13,
        }}
      >
        <h3 style={{ margin: 0, fontSize: 16 }}>接管迁移计划：{plan.skillName}</h3>
        <div style={{ color: "#475569", wordBreak: "break-all" }}>
          原安装位置：{plan.installPath}
        </div>
        <div>
          接管结果：
          <strong>
            {plan.resultingKind === "adapted"
              ? "检测到本地修改，将保留为本地改编资产（adapted）"
              : "内容与已核实上游一致，将纳管为第三方受管原版（external）"}
          </strong>
        </div>
        <div>
          联动宿主：{plan.hostTargets.map((t) => `${t.hostId}(${t.scope})`).join(", ") || "无"}
        </div>
        {plan.canExecute ? (
          <ol style={{ margin: 0, paddingLeft: 20 }}>
            {plan.steps.map((step) => (
              <li key={step}>{step}</li>
            ))}
          </ol>
        ) : (
          <div role="alert" style={{ color: "#b91c1c" }}>
            无法接管：{plan.blockReason}
          </div>
        )}
        <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
          <button type="button" onClick={onCancel} style={btn}>
            取消
          </button>
          {plan.canExecute ? (
            <button
              type="button"
              onClick={() => void onConfirm()}
              style={{ ...btn, backgroundColor: "#b45309", color: "#ffffff", border: "none" }}
            >
              确认显式接管
            </button>
          ) : null}
        </div>
      </div>
    </div>
  );
}

export interface ExternalInstallationsPanelProps {
  readonly searchQuery?: string;
  readonly onDataMutated?: () => Promise<void> | void;
}

/**
 * External installations panel with provenance confidence badges, authorized read-only
 * upstream check, lossless import copy and adopt plan preview (mounted in Library & Doctor views).
 */
export function ExternalInstallationsPanel(props: ExternalInstallationsPanelProps): ReactElement {
  const { searchQuery = "", onDataMutated } = props;
  const [items, setItems] = useState<DiscoveredExternalInstallation[]>([]);
  const [checks, setChecks] = useState<Record<string, UpstreamCheckView>>({});
  const [plan, setPlan] = useState<AdoptPlanView | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const resp = await window.skillStudio.invoke<DiscoveredExternalInstallation[]>(
      "external:list",
      { allTargets: true },
    );
    if (resp.ok && resp.data) {
      setItems(resp.data);
    } else {
      setError(resp.error?.message ?? "读取外部安装列表失败");
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function handleCheck(installPath: string): Promise<void> {
    setError(null);
    const resp = await window.skillStudio.invoke<UpstreamCheckView>(
      "external:checkUpstreamReadonly",
      { installPath },
    );
    if (!resp.ok || !resp.data) {
      setError(resp.error?.message ?? "只读检查更新失败");
      return;
    }
    const data = resp.data;
    setChecks((prev) => ({ ...prev, [installPath]: data }));
  }

  async function handleImport(item: DiscoveredExternalInstallation): Promise<void> {
    setError(null);
    const resp = await window.skillStudio.invoke<{ asset: { assetId: string; kind: string } }>(
      "external:importCopy",
      { installPath: item.installPath },
    );
    if (!resp.ok || !resp.data) {
      setError(resp.error?.message ?? "导入独立副本失败");
      return;
    }
    setMessage(
      `已导入独立副本：${item.detectedSkillName}（${resp.data.asset.kind}），原安装保持不变`,
    );
    await onDataMutated?.();
  }

  async function handlePlanAdopt(item: DiscoveredExternalInstallation): Promise<void> {
    setError(null);
    const resp = await window.skillStudio.invoke<AdoptPlanView>("external:planAdopt", {
      installPath: item.installPath,
    });
    if (!resp.ok || !resp.data) {
      setError(resp.error?.message ?? "生成接管计划失败");
      return;
    }
    setPlan(resp.data);
  }

  async function handleConfirmAdopt(): Promise<void> {
    if (!plan) return;
    setError(null);
    const resp = await window.skillStudio.invoke<{ asset: { kind: string } }>(
      "external:executeAdopt",
      { installPath: plan.installPath, planDigest: plan.planDigest },
    );
    if (!resp.ok || !resp.data) {
      setError(resp.error?.message ?? "接管失败（原现场已自动还原）");
      setPlan(null);
      await load();
      return;
    }
    setMessage(`已完成显式接管：${plan.skillName}（${resp.data.asset.kind}）`);
    setPlan(null);
    await load();
    await onDataMutated?.();
  }

  const q = searchQuery.trim().toLowerCase();
  const visible = q ? items.filter((i) => i.detectedSkillName.toLowerCase().includes(q)) : items;

  return (
    <section
      aria-label="未接管外部安装列表"
      style={{
        backgroundColor: "#ffffff",
        border: "1px solid #e2e8f0",
        borderRadius: 10,
        padding: 16,
        display: "flex",
        flexDirection: "column",
        gap: 10,
      }}
    >
      <h2 style={{ margin: 0, fontSize: 16 }}>
        外部已安装 Skill（只读发现 · 共 {visible.length} 项）
      </h2>
      {error ? (
        <div role="alert" style={{ color: "#b91c1c", fontSize: 13 }}>
          {error}
        </div>
      ) : null}
      {message ? (
        <output style={{ display: "block", color: "#15803d", fontSize: 13 }}>{message}</output>
      ) : null}
      {visible.length === 0 ? (
        <p style={{ margin: 0, color: "#64748b", fontSize: 14 }}>未检出匹配的外部未接管安装。</p>
      ) : (
        visible.map((item) => {
          const badge = CONFIDENCE_BADGES[item.provenanceConfidence];
          const check = checks[item.installPath];
          return (
            <article
              key={item.installPath}
              aria-label={`外部安装 ${item.detectedSkillName}`}
              style={{ border: "1px solid #e2e8f0", borderRadius: 8, padding: 10, fontSize: 13 }}
            >
              <div style={{ display: "flex", justifyContent: "space-between", gap: 8 }}>
                <strong>{item.detectedSkillName}</strong>
                <span
                  style={{
                    padding: "2px 8px",
                    borderRadius: 999,
                    backgroundColor: badge.bg,
                    color: badge.fg,
                    fontSize: 11,
                    fontWeight: 600,
                  }}
                >
                  {badge.label}
                </span>
              </div>
              <div style={{ color: "#64748b", wordBreak: "break-all", marginTop: 4 }}>
                {item.installPath}（{item.entryKind}）·{" "}
                {item.hostTargets.map((t) => t.hostId).join(", ")}
              </div>
              <ul style={{ margin: "4px 0", paddingLeft: 18, color: "#334155" }}>
                {item.provenanceEvidence.map((e) => (
                  <li key={e}>{e}</li>
                ))}
              </ul>
              <div style={{ color: "#475569" }}>
                接管准入：{ADOPTABLE_LABELS[item.adoptableStatus]}
                {item.hasLocalModifications ? " · 检测到本地修改" : ""}
              </div>
              {check ? (
                <div style={{ marginTop: 4 }}>
                  只读检查结果：{UPSTREAM_LABELS[check.status]}
                  {check.errorMessage ? `（${check.errorMessage}）` : ""}
                </div>
              ) : null}
              <div style={{ display: "flex", gap: 6, marginTop: 8 }}>
                {item.provenanceConfidence === "verified" ? (
                  <button
                    type="button"
                    style={btn}
                    onClick={() => void handleCheck(item.installPath)}
                  >
                    只读检查更新
                  </button>
                ) : null}
                {item.adoptableStatus !== "blocked-protected" &&
                item.entryKind !== "broken-external-symlink" ? (
                  <button type="button" style={btn} onClick={() => void handleImport(item)}>
                    导入独立副本
                  </button>
                ) : null}
                {item.adoptableStatus === "eligible" ? (
                  <button type="button" style={btn} onClick={() => void handlePlanAdopt(item)}>
                    预览并接管...
                  </button>
                ) : null}
              </div>
            </article>
          );
        })
      )}
      {plan ? (
        <ExternalAdoptModal
          plan={plan}
          onCancel={() => setPlan(null)}
          onConfirm={handleConfirmAdopt}
        />
      ) : null}
    </section>
  );
}
