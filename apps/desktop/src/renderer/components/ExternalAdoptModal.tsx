import type {
  DiscoveredExternalInstallation,
  ProvenanceConfidence,
  SkillAuditReport,
} from "@skill-studio/shared";
import { type ReactElement, useCallback, useEffect, useState } from "react";
import { type SemanticBadgeTone, StatusBadge } from "./StudioIcons";
import { TechnicalDetailsDisclosure } from "./TechnicalDetailsDisclosure";

interface AdoptPlanView {
  readonly installPath: string;
  readonly skillName: string;
  readonly resultingKind: "external" | "adapted";
  readonly hostTargets: Array<{ hostId: string; scope: string }>;
  readonly steps: string[];
  readonly canExecute: boolean;
  readonly blockReason: string | null;
  readonly audit?: SkillAuditReport;
  readonly requiresSecurityAcknowledgement?: boolean;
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
  eligible: "可安全纳管",
  "blocked-protected": "开发工具自带技能，不纳管",
  "blocked-unmanaged-owner": "原有连接归属不明，暂不接管",
  "blocked-unknown-origin": "来源未核实，仅支持复制副本",
};

const ENTRY_KIND_LABELS: Readonly<Record<string, string>> = {
  "external-directory": "电脑原有文件夹",
  "external-symlink": "电脑原有快捷连接",
  "broken-external-symlink": "原文件已丢失的连接",
};

const UPSTREAM_LABELS: Readonly<Record<UpstreamCheckView["status"], string>> = {
  "up-to-date": "已是最新",
  "update-available": "上游有新版本",
  "check-failed": "检查失败",
};

export interface ExternalAdoptModalProps {
  readonly plan: AdoptPlanView;
  readonly onCancel: () => void;
  readonly onConfirm: (acknowledgeSecurityRisks: boolean) => Promise<void> | void;
}

/** Multi-step migration plan preview & explicit adopt confirmation dialog. */
export function ExternalAdoptModal(props: ExternalAdoptModalProps): ReactElement {
  const { plan, onCancel, onConfirm } = props;
  const [ackRiskChecked, setAckRiskChecked] = useState(false);

  const needsSecurityAck =
    Boolean(plan.requiresSecurityAcknowledgement) || plan.audit?.highestLevel === "security";
  const hasFatal = plan.audit?.highestLevel === "fatal";
  const canConfirmNow = !hasFatal && (plan.canExecute || (needsSecurityAck && ackRiskChecked));

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="外部安装接管迁移计划"
      className="ag-modal-backdrop"
    >
      <div className="ag-modal">
        <h3 className="ag-modal__title">
          纳管电脑原有技能：<code>{plan.skillName}</code>
        </h3>

        <div className="ag-subcard">
          <div>
            纳管后类型：
            <strong>
              {plan.resultingKind === "adapted"
                ? "检测到本地修改，将保存为“我的修改版”（可自由编辑）"
                : "与原始来源一致，将保存为“收藏原版”（只读保护）"}
            </strong>
          </div>
          <div className="ag-muted">
            关联工具：
            <code>{plan.hostTargets.map((t) => `${t.hostId}(${t.scope})`).join(", ") || "无"}</code>
          </div>
        </div>

        {plan.audit && plan.audit.issues.length > 0 ? (
          <div
            className={
              plan.audit.highestLevel === "fatal" || plan.audit.highestLevel === "security"
                ? "ag-banner ag-banner--danger ag-banner--stack"
                : "ag-banner ag-banner--warning ag-banner--stack"
            }
          >
            <strong>入库安全与质量体检结果：</strong>
            <ul style={{ margin: 0, paddingLeft: 18, fontSize: 12.5 }}>
              {plan.audit.issues.map((issue) => (
                <li key={`${issue.ruleId}:${issue.file}:${issue.line ?? 0}:${issue.message}`}>
                  <strong>{issue.title}</strong>（<code>{issue.file}</code>）：{issue.message}
                </li>
              ))}
            </ul>
          </div>
        ) : null}

        {needsSecurityAck && !hasFatal ? (
          <label
            className="ag-banner ag-banner--danger"
            style={{ cursor: "pointer", justifyContent: "flex-start" }}
          >
            <input
              type="checkbox"
              aria-label="我已知悉上述安全风险，仅作为只读内容收藏"
              checked={ackRiskChecked}
              onChange={(e) => setAckRiskChecked(e.target.checked)}
            />
            <span>我已知悉上述安全风险，确认仍将其纳管进技能库</span>
          </label>
        ) : null}

        {plan.steps.length > 0 && (plan.canExecute || needsSecurityAck) ? (
          <ol className="ag-secondary" style={{ margin: 0, paddingLeft: 20 }}>
            {plan.steps.map((step) => (
              <li key={step} style={{ marginBottom: 4 }}>
                {step}
              </li>
            ))}
          </ol>
        ) : !plan.canExecute ? (
          <div role="alert" className="ag-banner ag-banner--danger">
            <span>无法纳管：{plan.blockReason}</span>
          </div>
        ) : null}

        <TechnicalDetailsDisclosure
          items={[
            { label: "原技能文件夹位置", value: plan.installPath },
            {
              label: "回退保护机制",
              value: "迁移前自动备份至 adopt-rollback 临时保护区，失败零损失还原",
            },
          ]}
        />

        <div className="ag-modal__footer">
          <button type="button" onClick={onCancel} className="ag-btn">
            取消
          </button>
          {canConfirmNow ? (
            <button
              type="button"
              onClick={() => void onConfirm(ackRiskChecked)}
              className="ag-btn ag-btn--warning"
            >
              确认纳管到我的技能库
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
  const [pendingImportRiskItem, setPendingImportRiskItem] =
    useState<DiscoveredExternalInstallation | null>(null);
  const [importRiskDetails, setImportRiskDetails] = useState<string>("");
  const [importRiskAck, setImportRiskAck] = useState(false);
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
      setError(resp.error?.message ?? "读取电脑原有技能列表失败");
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
      setError(resp.error?.message ?? "检查更新失败");
      return;
    }
    const data = resp.data;
    setChecks((prev) => ({ ...prev, [installPath]: data }));
  }

  async function handleImport(
    item: DiscoveredExternalInstallation,
    acknowledgeSecurityRisks = false,
  ): Promise<void> {
    setError(null);
    const resp = await window.skillStudio.invoke<{ asset: { assetId: string; kind: string } }>(
      "external:importCopy",
      { installPath: item.installPath, acknowledgeSecurityRisks },
    );
    if (!resp.ok || !resp.data) {
      if (
        resp.error?.details?.requiresSecurityAcknowledgement === true ||
        resp.error?.details?.reason === "SECURITY_RISK_CONFIRMATION_REQUIRED"
      ) {
        setPendingImportRiskItem(item);
        setImportRiskDetails(resp.error.message);
        setImportRiskAck(false);
        return;
      }
      setError(resp.error?.message ?? "复制副本到技能库失败");
      return;
    }
    setPendingImportRiskItem(null);
    setImportRiskAck(false);
    const kindLabel = resp.data.asset.kind === "adapted" ? "我的修改版" : "收藏原版";
    setMessage(
      `已复制副本到我的技能库：${item.detectedSkillName}（${kindLabel}），原文件夹保持不变`,
    );
    await onDataMutated?.();
  }

  async function handlePlanAdopt(item: DiscoveredExternalInstallation): Promise<void> {
    setError(null);
    const resp = await window.skillStudio.invoke<AdoptPlanView>("external:planAdopt", {
      installPath: item.installPath,
    });
    if (!resp.ok || !resp.data) {
      setError(resp.error?.message ?? "生成纳管预览失败");
      return;
    }
    setPlan(resp.data);
  }

  async function handleConfirmAdopt(acknowledgeSecurityRisks: boolean): Promise<void> {
    if (!plan) return;
    setError(null);
    let planDigestToUse = plan.planDigest;
    if (acknowledgeSecurityRisks && plan.requiresSecurityAcknowledgement) {
      const rePlan = await window.skillStudio.invoke<AdoptPlanView>("external:planAdopt", {
        installPath: plan.installPath,
        acknowledgeSecurityRisks: true,
      });
      if (!rePlan.ok || !rePlan.data) {
        setError(rePlan.error?.message ?? "更新安全确认状态失败");
        return;
      }
      planDigestToUse = rePlan.data.planDigest;
    }
    const resp = await window.skillStudio.invoke<{ asset: { kind: string } }>(
      "external:executeAdopt",
      {
        installPath: plan.installPath,
        planDigest: planDigestToUse,
        acknowledgeSecurityRisks,
      },
    );
    if (!resp.ok || !resp.data) {
      setError(resp.error?.message ?? "纳管失败（原文件夹已自动还原）");
      setPlan(null);
      await load();
      return;
    }
    const kindLabel = resp.data.asset.kind === "adapted" ? "我的修改版" : "收藏原版";
    setMessage(`已完成纳管：${plan.skillName}（${kindLabel}）`);
    setPlan(null);
    await load();
    await onDataMutated?.();
  }

  const q = searchQuery.trim().toLowerCase();
  const visible = q ? items.filter((i) => i.detectedSkillName.toLowerCase().includes(q)) : items;

  return (
    <section aria-label="未接管外部安装列表" className="ag-card">
      <h2 className="ag-section-title">
        电脑里原有的外部技能（只读发现 · 共 {visible.length} 项）
      </h2>
      {error ? (
        <div role="alert" className="ag-banner ag-banner--danger">
          <span>{error}</span>
        </div>
      ) : null}
      {message ? <output className="ag-banner ag-banner--success">{message}</output> : null}

      {pendingImportRiskItem ? (
        <div role="alert" className="ag-banner ag-banner--danger ag-banner--stack">
          <strong>安全风险提醒：{pendingImportRiskItem.detectedSkillName}</strong>
          <div style={{ fontSize: 12.5 }}>{importRiskDetails}</div>
          <label className="ag-checkbox-label" style={{ color: "var(--ag-fg)" }}>
            <input
              type="checkbox"
              checked={importRiskAck}
              onChange={(e) => setImportRiskAck(e.target.checked)}
            />
            <span>我已知悉上述安全风险，仅作为只读参考复制进技能库</span>
          </label>
          <div className="ag-row">
            <button
              type="button"
              disabled={!importRiskAck}
              onClick={() => void handleImport(pendingImportRiskItem, true)}
              className="ag-btn ag-btn--warning ag-btn--sm"
            >
              确认复制进技能库
            </button>
            <button
              type="button"
              onClick={() => setPendingImportRiskItem(null)}
              className="ag-btn ag-btn--sm"
            >
              取消
            </button>
          </div>
        </div>
      ) : null}

      {visible.length === 0 ? (
        <p className="ag-muted" style={{ margin: 0 }}>
          未发现未纳管的电脑原有外部技能。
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
                <div className="ag-muted">
                  {ENTRY_KIND_LABELS[item.entryKind] ?? item.entryKind} · 所在工具：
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
                    纳管状态：{ADOPTABLE_LABELS[item.adoptableStatus]}
                  </StatusBadge>
                  {item.hasLocalModifications ? (
                    <StatusBadge tone="warning">检测到本地修改</StatusBadge>
                  ) : null}
                </div>
                {check ? (
                  <div className="ag-secondary" style={{ fontSize: 12.5 }}>
                    检查更新结果：{UPSTREAM_LABELS[check.status]}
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
                      检查上游更新
                    </button>
                  ) : null}
                  {item.adoptableStatus !== "blocked-protected" &&
                  item.entryKind !== "broken-external-symlink" ? (
                    <button
                      type="button"
                      className="ag-btn ag-btn--sm"
                      onClick={() => void handleImport(item)}
                    >
                      复制副本到技能库
                    </button>
                  ) : null}
                  {item.adoptableStatus === "eligible" ? (
                    <button
                      type="button"
                      className="ag-btn ag-btn--sm ag-btn--soft"
                      onClick={() => void handlePlanAdopt(item)}
                    >
                      预览并纳管...
                    </button>
                  ) : null}
                </div>
                <TechnicalDetailsDisclosure
                  items={[{ label: "所在文件夹路径", value: item.installPath }]}
                />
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
