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
  eligible: "可安全接入管理",
  "blocked-protected": "开发工具自带技能，不直接接管",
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
          交由技能库统一管理：<code>{plan.skillName}</code>
        </h3>

        <div className="ag-subcard">
          <div>
            接入后类型：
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
            <span>我已知悉上述安全风险，确认仍将其接入技能库管理</span>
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
            <span>无法接入管理：{plan.blockReason}</span>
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
              确认交由技能库管理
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
  const [pendingImportRiskSkillName, setPendingImportRiskSkillName] = useState<string | undefined>(
    undefined,
  );
  const [pendingForkItem, setPendingForkItem] = useState<DiscoveredExternalInstallation | null>(
    null,
  );
  const [forkSkillNameInput, setForkSkillNameInput] = useState<string>("");
  const [forkNameError, setForkNameError] = useState<string | null>(null);
  const [pendingRemoveBrokenItem, setPendingRemoveBrokenItem] =
    useState<DiscoveredExternalInstallation | null>(null);
  const [pendingRemoveExternalItem, setPendingRemoveExternalItem] =
    useState<DiscoveredExternalInstallation | null>(null);
  const [removingPath, setRemovingPath] = useState<string | null>(null);
  const [importRiskDetails, setImportRiskDetails] = useState<string>("");
  const [importRiskAck, setImportRiskAck] = useState(false);
  const [importingPath, setImportingPath] = useState<string | null>(null);
  const [itemFeedback, setItemFeedback] = useState<
    Record<string, { readonly tone: "success" | "danger"; readonly text: string }>
  >({});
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
    overrideSkillName?: string,
  ): Promise<void> {
    setError(null);
    setMessage(null);
    setImportingPath(item.installPath);
    try {
      const resp = await window.skillStudio.invoke<{
        asset: { assetId: string; kind: string; skillName: string };
      }>("external:importCopy", {
        installPath: item.installPath,
        ...(overrideSkillName ? { skillName: overrideSkillName } : {}),
        acknowledgeSecurityRisks,
      });
      if (!resp.ok || !resp.data) {
        if (
          resp.error?.details?.requiresSecurityAcknowledgement === true ||
          resp.error?.details?.reason === "SECURITY_RISK_CONFIRMATION_REQUIRED"
        ) {
          setPendingForkItem(null);
          setPendingImportRiskItem(item);
          setPendingImportRiskSkillName(overrideSkillName);
          setImportRiskDetails(resp.error.message);
          setImportRiskAck(false);
          return;
        }
        const errText = resp.error?.message ?? "复制副本到技能库失败";
        if (pendingForkItem) {
          setForkNameError(errText);
        }
        setError(errText);
        setItemFeedback((prev) => ({
          ...prev,
          [item.installPath]: { tone: "danger", text: errText },
        }));
        return;
      }
      setPendingForkItem(null);
      setForkNameError(null);
      setPendingImportRiskItem(null);
      setPendingImportRiskSkillName(undefined);
      setImportRiskAck(false);
      const kindLabel = resp.data.asset.kind === "adapted" ? "我的修改版" : "收藏原版";
      const finalName = resp.data.asset.skillName || overrideSkillName || item.detectedSkillName;
      const okText = `已复制副本到我的技能库：${finalName}（${kindLabel}），原文件夹保持不变`;
      setMessage(okText);
      setItemFeedback((prev) => ({
        ...prev,
        [item.installPath]: { tone: "success", text: okText },
      }));
      await onDataMutated?.();
    } finally {
      setImportingPath(null);
    }
  }

  function handleOpenForkProtectedModal(item: DiscoveredExternalInstallation): void {
    setForkNameError(null);
    setForkSkillNameInput(item.detectedSkillName.replace(/^speckit-/i, "custom-"));
    setPendingForkItem(item);
  }

  async function handleSubmitForkProtected(): Promise<void> {
    if (!pendingForkItem) return;
    const trimmed = forkSkillNameInput.trim();
    if (!/^[a-z0-9][a-z0-9-]{0,63}$/.test(trimmed)) {
      setForkNameError("技能名仅允许 1–64 位小写字母、数字和短横线（如 my-spec-plan）");
      return;
    }
    if (trimmed.toLowerCase().startsWith("speckit-")) {
      setForkNameError("二改副本必须使用不以 speckit- 开头的新技能名，避免与原项目工具冲突");
      return;
    }
    setForkNameError(null);
    await handleImport(pendingForkItem, false, trimmed);
  }

  async function handlePlanAdopt(item: DiscoveredExternalInstallation): Promise<void> {
    setError(null);
    const resp = await window.skillStudio.invoke<AdoptPlanView>("external:planAdopt", {
      installPath: item.installPath,
    });
    if (!resp.ok || !resp.data) {
      setError(resp.error?.message ?? "生成接入预览失败");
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
      setError(resp.error?.message ?? "接入管理失败（原文件夹已自动还原）");
      setPlan(null);
      await load();
      return;
    }
    const kindLabel = resp.data.asset.kind === "adapted" ? "我的修改版" : "收藏原版";
    setMessage(`已交由技能库管理：${plan.skillName}（${kindLabel}）`);
    setPlan(null);
    await load();
    await onDataMutated?.();
  }

  async function handleConfirmRemoveBroken(): Promise<void> {
    if (!pendingRemoveBrokenItem) return;
    setError(null);
    const resp = await window.skillStudio.invoke<{
      removed: Array<{ installPath: string; skillName: string }>;
      skipped: Array<{ installPath: string; reason: string }>;
    }>("external:removeBrokenSymlinks", {
      installPaths: [pendingRemoveBrokenItem.installPath],
    });
    if (!resp.ok || !resp.data) {
      setError(resp.error?.message ?? "删除失效外部连接失败");
      return;
    }
    const skillName = pendingRemoveBrokenItem.detectedSkillName;
    setPendingRemoveBrokenItem(null);
    setMessage(`已删除原文件已丢失的外部连接：${skillName}`);
    await load();
    await onDataMutated?.();
  }

  async function handleConfirmRemoveExternal(): Promise<void> {
    if (!pendingRemoveExternalItem) return;
    const target = pendingRemoveExternalItem;
    setError(null);
    setMessage(null);
    setRemovingPath(target.installPath);
    try {
      const resp = await window.skillStudio.invoke<{
        removed: boolean;
        skillName: string;
        entryKind: string;
      }>("external:removeInstallation", {
        installPath: target.installPath,
      });
      if (!resp.ok || !resp.data) {
        const errText = resp.error?.message ?? "移除外部安装失败";
        setError(errText);
        setItemFeedback((prev) => ({
          ...prev,
          [target.installPath]: { tone: "danger", text: errText },
        }));
        setPendingRemoveExternalItem(null);
        return;
      }
      setPendingRemoveExternalItem(null);
      const kindLabel = target.entryKind === "external-symlink" ? "快捷连接" : "实体文件夹";
      setMessage(`已移除 ${target.detectedSkillName} 的原有${kindLabel}`);
      await load();
      await onDataMutated?.();
    } finally {
      setRemovingPath(null);
    }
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

      {visible.length === 0 ? (
        <p className="ag-muted" style={{ margin: 0 }}>
          未发现未接入管理的电脑原有外部技能。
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
                    管理方式：{ADOPTABLE_LABELS[item.adoptableStatus]}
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
                      disabled={importingPath === item.installPath}
                      className="ag-btn ag-btn--sm"
                      onClick={() => void handleImport(item)}
                    >
                      {importingPath === item.installPath ? "正在复制..." : "复制副本到技能库"}
                    </button>
                  ) : null}
                  {item.adoptableStatus === "blocked-protected" &&
                  item.entryKind !== "broken-external-symlink" &&
                  item.detectedSkillName.toLowerCase().startsWith("speckit-") ? (
                    <button
                      type="button"
                      disabled={importingPath === item.installPath}
                      className="ag-btn ag-btn--sm ag-btn--soft"
                      onClick={() => handleOpenForkProtectedModal(item)}
                    >
                      {importingPath === item.installPath ? "正在复制..." : "另存为二改副本..."}
                    </button>
                  ) : null}
                  {item.adoptableStatus === "eligible" ? (
                    <button
                      type="button"
                      className="ag-btn ag-btn--sm ag-btn--soft"
                      onClick={() => void handlePlanAdopt(item)}
                    >
                      预览并接入管理...
                    </button>
                  ) : null}
                  {item.entryKind === "broken-external-symlink" ? (
                    <button
                      type="button"
                      className="ag-btn ag-btn--sm ag-btn--danger-outline"
                      onClick={() => setPendingRemoveBrokenItem(item)}
                    >
                      删除失效连接
                    </button>
                  ) : item.adoptableStatus !== "blocked-protected" ? (
                    <button
                      type="button"
                      disabled={removingPath === item.installPath}
                      className="ag-btn ag-btn--sm ag-btn--danger-outline"
                      onClick={() => setPendingRemoveExternalItem(item)}
                    >
                      {removingPath === item.installPath
                        ? "正在移除..."
                        : item.entryKind === "external-symlink"
                          ? "删除快捷连接"
                          : "删除原有文件夹"}
                    </button>
                  ) : null}
                </div>
                {itemFeedback[item.installPath] ? (
                  <div
                    role={itemFeedback[item.installPath]?.tone === "danger" ? "alert" : "status"}
                    className={`ag-banner ag-banner--${itemFeedback[item.installPath]?.tone}`}
                    style={{ fontSize: 12.5, padding: "8px 10px" }}
                  >
                    <span>{itemFeedback[item.installPath]?.text}</span>
                  </div>
                ) : null}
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
      {pendingImportRiskItem ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="安全风险确认"
          className="ag-modal-backdrop"
        >
          <div className="ag-modal">
            <h3 className="ag-modal__title">
              安全风险提醒：<code>{pendingImportRiskItem.detectedSkillName}</code>
            </h3>
            <div className="ag-banner ag-banner--danger" style={{ fontSize: 12.5 }}>
              <span>{importRiskDetails}</span>
            </div>
            <label className="ag-checkbox-label" style={{ color: "var(--ag-fg)" }}>
              <input
                type="checkbox"
                checked={importRiskAck}
                onChange={(e) => setImportRiskAck(e.target.checked)}
              />
              <span>我已知悉上述安全风险，仅作为只读参考复制进技能库</span>
            </label>
            <div className="ag-modal__footer">
              <button
                type="button"
                onClick={() => {
                  setPendingImportRiskItem(null);
                  setPendingImportRiskSkillName(undefined);
                }}
                className="ag-btn"
              >
                取消
              </button>
              <button
                type="button"
                disabled={!importRiskAck || importingPath === pendingImportRiskItem.installPath}
                onClick={() =>
                  void handleImport(pendingImportRiskItem, true, pendingImportRiskSkillName)
                }
                className="ag-btn ag-btn--warning"
              >
                确认复制进技能库
              </button>
            </div>
          </div>
        </div>
      ) : null}
      {pendingForkItem ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="另存为二改副本"
          className="ag-modal-backdrop"
        >
          <div className="ag-modal">
            <h3 className="ag-modal__title">
              另存为二改副本：<code>{pendingForkItem.detectedSkillName}</code>
            </h3>
            <p className="ag-secondary" style={{ margin: 0, fontSize: 13 }}>
              原项目中的 <code>{pendingForkItem.detectedSkillName}</code> 将保持
              <strong>100% 只读不动</strong>（绝不接管或删除）。请输入一个新的非{" "}
              <code>speckit-</code> 技能英文名，系统会复制为「我的修改版」并自动同步改写副本{" "}
              <code>SKILL.md</code> 中的名称。
            </p>
            <label className="ag-field">
              <span className="ag-field__label">新技能英文名（必填，不得以 speckit- 开头）</span>
              <input
                type="text"
                aria-label="二改副本新技能名称"
                value={forkSkillNameInput}
                onChange={(e) => {
                  setForkSkillNameInput(e.target.value);
                  setForkNameError(null);
                }}
                placeholder="例如：my-spec-plan"
                maxLength={64}
                className="ag-input"
              />
            </label>
            {forkNameError ? (
              <div role="alert" className="ag-banner ag-banner--danger" style={{ fontSize: 12.5 }}>
                <span>{forkNameError}</span>
              </div>
            ) : null}
            <div className="ag-modal__footer">
              <button
                type="button"
                disabled={importingPath === pendingForkItem.installPath}
                className="ag-btn"
                onClick={() => {
                  setPendingForkItem(null);
                  setForkNameError(null);
                }}
              >
                取消
              </button>
              <button
                type="button"
                disabled={importingPath === pendingForkItem.installPath}
                className="ag-btn ag-btn--primary"
                onClick={() => void handleSubmitForkProtected()}
              >
                {importingPath === pendingForkItem.installPath
                  ? "正在另存为副本..."
                  : "确认另存为二改副本"}
              </button>
            </div>
          </div>
        </div>
      ) : null}
      {pendingRemoveBrokenItem ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="确认删除失效外部连接"
          className="ag-modal-backdrop"
        >
          <div className="ag-modal ag-modal--sm">
            <h3 className="ag-modal__title">
              确认删除失效连接：<code>{pendingRemoveBrokenItem.detectedSkillName}</code>？
            </h3>
            <p className="ag-secondary" style={{ margin: 0, fontSize: 13 }}>
              该条目指向的原文件已丢失，本次仅删除失效的软链接本身，不会影响任何其他文件。
            </p>
            <div className="ag-subcard ag-mono" style={{ fontSize: 11.5 }}>
              {pendingRemoveBrokenItem.installPath}
            </div>
            <div className="ag-modal__footer">
              <button
                type="button"
                className="ag-btn"
                onClick={() => setPendingRemoveBrokenItem(null)}
              >
                取消
              </button>
              <button
                type="button"
                className="ag-btn ag-btn--danger"
                onClick={() => void handleConfirmRemoveBroken()}
              >
                确认删除失效连接
              </button>
            </div>
          </div>
        </div>
      ) : null}
      {pendingRemoveExternalItem ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="确认移除外部安装"
          className="ag-modal-backdrop"
        >
          <div className="ag-modal">
            <h3 className="ag-modal__title">
              确认删除
              {pendingRemoveExternalItem.entryKind === "external-symlink"
                ? "快捷连接"
                : "原有文件夹"}
              ：<code>{pendingRemoveExternalItem.detectedSkillName}</code>？
            </h3>
            {pendingRemoveExternalItem.entryKind === "external-symlink" ? (
              <p className="ag-secondary" style={{ margin: 0, fontSize: 13 }}>
                本次<strong>仅删除该快捷链接本身</strong>
                ，不会删除链接指向的原始仓库或文件夹。删完后可在「技能库」里重新一键开启。
              </p>
            ) : (
              <div className="ag-banner ag-banner--danger" style={{ fontSize: 12.5 }}>
                <span>
                  <strong>不可撤销警告：</strong>
                  这将永久删除该 AI 工具目录里的<strong>实体文件夹</strong>
                  ！请确认您已先点过「复制副本到技能库」（或在别处有备份），再继续删除。
                </span>
              </div>
            )}
            <div className="ag-subcard" style={{ fontSize: 12 }}>
              <div className="ag-muted">将要移除的路径：</div>
              <div className="ag-mono" style={{ marginTop: 4, wordBreak: "break-all" }}>
                {pendingRemoveExternalItem.installPath}
              </div>
            </div>
            <div className="ag-modal__footer">
              <button
                type="button"
                disabled={removingPath === pendingRemoveExternalItem.installPath}
                className="ag-btn"
                onClick={() => setPendingRemoveExternalItem(null)}
              >
                取消
              </button>
              <button
                type="button"
                disabled={removingPath === pendingRemoveExternalItem.installPath}
                className="ag-btn ag-btn--danger"
                onClick={() => void handleConfirmRemoveExternal()}
              >
                {pendingRemoveExternalItem.entryKind === "external-symlink"
                  ? "确认删除快捷连接"
                  : "确认永久删除该文件夹"}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </section>
  );
}
