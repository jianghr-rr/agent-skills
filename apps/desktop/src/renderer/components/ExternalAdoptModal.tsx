import type { DiscoveredExternalInstallation, ProvenanceConfidence } from "@skill-studio/shared";
import { type ReactElement, useCallback, useEffect, useState } from "react";
import { type SemanticBadgeTone, StatusBadge } from "./StudioIcons";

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

const CONFIDENCE_META: Readonly<
  Record<ProvenanceConfidence, { label: string; tone: SemanticBadgeTone }>
> = {
  verified: { label: "来源已核实", tone: "success" },
  probable: { label: "线索推测（待人工确认）", tone: "warning" },
  unverified: { label: "来源未核实（仅名称匹配）", tone: "danger" },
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

export interface ExternalAdoptModalProps {
  readonly plan: AdoptPlanView;
  readonly onCancel: () => void;
  readonly onConfirm: () => Promise<void> | void;
}

/** Multi-step migration plan preview & explicit adopt confirmation dialog. */
export function ExternalAdoptModal(props: ExternalAdoptModalProps): ReactElement {
  const { plan, onCancel, onConfirm } = props;
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="外部安装接管迁移计划"
      className="ag-modal-backdrop"
    >
      <div className="ag-modal">
        <h3 className="ag-modal__title">
          接管迁移计划：<code>{plan.skillName}</code>
        </h3>
        <div className="ag-muted ag-break-all">
          原安装位置：<code>{plan.installPath}</code>
        </div>
        <div className="ag-subcard">
          <div>
            接管结果：
            <strong>
              {plan.resultingKind === "adapted"
                ? "检测到本地修改，将保留为本地改编资产（adapted）"
                : "内容与已核实上游一致，将纳管为第三方受管原版（external）"}
            </strong>
          </div>
          <div className="ag-muted">
            联动宿主：
            <code>{plan.hostTargets.map((t) => `${t.hostId}(${t.scope})`).join(", ") || "无"}</code>
          </div>
        </div>
        {plan.canExecute ? (
          <ol className="ag-secondary" style={{ margin: 0, paddingLeft: 20 }}>
            {plan.steps.map((step) => (
              <li key={step} style={{ marginBottom: 4 }}>
                {step}
              </li>
            ))}
          </ol>
        ) : (
          <div role="alert" className="ag-banner ag-banner--danger">
            <span>无法接管：{plan.blockReason}</span>
          </div>
        )}
        <div className="ag-modal__footer">
          <button type="button" onClick={onCancel} className="ag-btn">
            取消
          </button>
          {plan.canExecute ? (
            <button
              type="button"
              onClick={() => void onConfirm()}
              className="ag-btn ag-btn--warning"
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
    <section aria-label="未接管外部安装列表" className="ag-card">
      <h2 className="ag-section-title">外部已安装 Skill（只读发现 · 共 {visible.length} 项）</h2>
      {error ? (
        <div role="alert" className="ag-banner ag-banner--danger">
          <span>{error}</span>
        </div>
      ) : null}
      {message ? <output className="ag-banner ag-banner--success">{message}</output> : null}

      {visible.length === 0 ? (
        <p className="ag-muted" style={{ margin: 0 }}>
          未检出匹配的外部未接管安装。
        </p>
      ) : (
        <div className="ag-stack-sm">
          {visible.map((item) => {
            const badge = CONFIDENCE_META[item.provenanceConfidence];
            const check = checks[item.installPath];
            return (
              <article
                key={item.installPath}
                aria-label={`外部安装 ${item.detectedSkillName}`}
                className="ag-subcard"
              >
                <div className="ag-row-between">
                  <strong className="ag-mono" style={{ fontSize: 13.5 }}>
                    {item.detectedSkillName}
                  </strong>
                  <StatusBadge tone={badge.tone}>{badge.label}</StatusBadge>
                </div>
                <div className="ag-muted ag-break-all">
                  <code>{item.installPath}</code>（{item.entryKind}）·{" "}
                  {item.hostTargets.map((t) => t.hostId).join(", ")}
                </div>
                <ul className="ag-secondary" style={{ margin: "2px 0", paddingLeft: 18 }}>
                  {item.provenanceEvidence.map((e) => (
                    <li key={e}>{e}</li>
                  ))}
                </ul>
                <div className="ag-row">
                  <StatusBadge
                    tone={item.adoptableStatus === "eligible" ? "primary" : "neutral"}
                    dot={false}
                  >
                    接管准入：{ADOPTABLE_LABELS[item.adoptableStatus]}
                  </StatusBadge>
                  {item.hasLocalModifications ? (
                    <StatusBadge tone="warning">检测到本地修改</StatusBadge>
                  ) : null}
                </div>
                {check ? (
                  <div className="ag-secondary" style={{ fontSize: 12.5 }}>
                    只读检查结果：{UPSTREAM_LABELS[check.status]}
                    {check.errorMessage ? `（${check.errorMessage}）` : ""}
                  </div>
                ) : null}
                <div className="ag-row" style={{ paddingTop: 2 }}>
                  {item.provenanceConfidence === "verified" ? (
                    <button
                      type="button"
                      className="ag-btn ag-btn--sm"
                      onClick={() => void handleCheck(item.installPath)}
                    >
                      只读检查更新
                    </button>
                  ) : null}
                  {item.adoptableStatus !== "blocked-protected" &&
                  item.entryKind !== "broken-external-symlink" ? (
                    <button
                      type="button"
                      className="ag-btn ag-btn--sm"
                      onClick={() => void handleImport(item)}
                    >
                      导入独立副本
                    </button>
                  ) : null}
                  {item.adoptableStatus === "eligible" ? (
                    <button
                      type="button"
                      className="ag-btn ag-btn--sm ag-btn--soft"
                      onClick={() => void handlePlanAdopt(item)}
                    >
                      预览并接管...
                    </button>
                  ) : null}
                </div>
              </article>
            );
          })}
        </div>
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
