import type {
  AssetId,
  AssetKind,
  ConcreteUpdatePolicy,
  RegisteredLibrary,
  UpdateCheckStatus,
  UpdatePolicy,
} from "@skill-studio/shared";
import { type ReactElement, useCallback, useEffect, useRef, useState } from "react";
import { type AssetDiffViewData, FileDiffViewer } from "../components/FileDiffViewer";
import { type SemanticBadgeTone, StatusBadge, StudioIcon } from "../components/StudioIcons";
import { StudioSelect } from "../components/ui";

interface UpdateCenterItem {
  readonly assetId: AssetId;
  readonly skillName: string;
  readonly zhName?: string;
  readonly configuredPolicy: UpdatePolicy;
  readonly effectivePolicy: ConcreteUpdatePolicy;
  readonly status: UpdateCheckStatus;
  readonly currentRevisionSha: string | null;
  readonly currentTreeSha256: string;
  readonly candidateRevisionSha: string | null;
  readonly candidateTreeSha256: string | null;
  readonly skippedTreeSha256: string | null;
  readonly snoozedUntil: string | null;
  readonly shouldAlert: boolean;
  readonly localModified: boolean;
  readonly errorCategory: string | null;
  readonly errorMessage: string | null;
  readonly lastCheckedAt: string;
}

interface UpdateCheckResponse {
  readonly libraryId: string;
  readonly defaultUpdatePolicy: ConcreteUpdatePolicy;
  readonly results: UpdateCenterItem[];
  readonly skippedPausedAssetIds: AssetId[];
}

interface AffectedWorkflowItem {
  readonly workflowAssetId: AssetId;
  readonly workflowSkillName: string;
  readonly relationDepth: "direct" | "indirect";
  readonly triggeredByAssetId: AssetId;
  readonly triggeredBySkillName: string;
}

interface UpdatePlanResponse {
  readonly libraryId: string;
  readonly batch: boolean;
  readonly eligibleItems: Array<{
    readonly assetId: AssetId;
    readonly skillName: string;
    readonly effectivePolicy: ConcreteUpdatePolicy;
    readonly currentTreeSha256: string;
    readonly candidateTreeSha256: string;
    readonly candidateRevisionSha: string | null;
    readonly affectedEnablementPaths: string[];
  }>;
  readonly skippedItems: Array<{
    readonly assetId: AssetId;
    readonly skillName: string;
    readonly effectivePolicy: ConcreteUpdatePolicy;
    readonly reason: string;
  }>;
  readonly needsManualReviewItems: Array<{
    readonly assetId: AssetId;
    readonly skillName: string;
    readonly reason: "local-modified";
    readonly message: string;
  }>;
  readonly affectedWorkflows: AffectedWorkflowItem[];
  readonly planDigest: string;
}

interface UpdateExecuteResponse {
  readonly executed: boolean;
  readonly plan: UpdatePlanResponse;
  readonly succeeded: Array<{
    readonly assetId: AssetId;
    readonly skillName: string;
    readonly previousTreeSha256: string;
    readonly newTreeSha256: string;
    readonly preservedEnablementPaths: string[];
  }>;
  readonly skipped: UpdatePlanResponse["skippedItems"];
  readonly needsManualReview: UpdatePlanResponse["needsManualReviewItems"];
  readonly failed: Array<{
    readonly assetId: AssetId;
    readonly skillName: string;
    readonly errorCategory: string;
    readonly message: string;
    readonly preservedTreeSha256: string;
  }>;
  readonly affectedWorkflows: AffectedWorkflowItem[];
}

interface RollbackHistoryItem {
  readonly revisionId: string;
  readonly label: string;
  readonly treeSha256: string;
  readonly recordedAt: string | null;
  readonly isCurrent: boolean;
  readonly materialAvailable: boolean;
  readonly integrityValid: boolean;
  readonly rollbackPlanDigest: string | null;
}

interface RollbackHistoryResponse {
  readonly assetId: AssetId;
  readonly skillName: string;
  readonly kind: AssetKind;
  readonly currentRevisionId: string | null;
  readonly entries: RollbackHistoryItem[];
}

const POLICY_LABELS: Readonly<Record<UpdatePolicy, string>> = {
  inherit: "继承全局默认",
  standard: "标准 (定期检查 + 提醒 + 批量 + 单更)",
  cautious: "谨慎 (定期检查 + 提醒 + 排除批量 + 单更)",
  locked: "锁定 (定期检查 + 不提醒 + 排除批量 + 需解锁)",
  paused: "暂停 (停止自动检查 + 排除批量 + 手动检查后单更)",
};

function formatCheckStatusInfo(item: UpdateCenterItem): {
  label: string;
  tone: SemanticBadgeTone;
} {
  if (item.status === "check-failed") {
    return {
      label: `检查失败（上游不可达或限流 [${item.errorCategory ?? "ERROR"}]，非已是最新）`,
      tone: "danger",
    };
  }
  if (item.status === "local-modified" || item.localModified) {
    return {
      label: "本地修改保护（检测到未授权修改，已自动暂停覆盖）",
      tone: "warning",
    };
  }
  if (item.status === "update-available") {
    if (
      item.candidateTreeSha256 &&
      item.skippedTreeSha256 &&
      item.candidateTreeSha256 === item.skippedTreeSha256
    ) {
      return { label: "有可用更新（已标记跳过此候选版本）", tone: "neutral" };
    }
    return { label: "有可用更新", tone: "primary" };
  }
  return { label: "已是最新", tone: "success" };
}

export interface UpdatesViewProps {
  readonly activeLibrary: RegisteredLibrary | null;
  readonly onDataMutated: () => Promise<void>;
}

export function UpdatesView(props: UpdatesViewProps): ReactElement {
  const { activeLibrary, onDataMutated } = props;

  const [globalPolicy, setGlobalPolicy] = useState<ConcreteUpdatePolicy>("standard");
  const [items, setItems] = useState<UpdateCenterItem[]>([]);
  const [activeDiff, setActiveDiff] = useState<AssetDiffViewData | null>(null);
  const [batchPlan, setBatchPlan] = useState<UpdatePlanResponse | null>(null);
  const [lastBatchResult, setLastBatchResult] = useState<UpdateExecuteResponse | null>(null);
  const [rollbackHistory, setRollbackHistory] = useState<RollbackHistoryResponse | null>(null);

  const [busy, setBusy] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const centerReqSeqRef = useRef(0);

  const loadCachedCenter = useCallback(async () => {
    const reqSeq = ++centerReqSeqRef.current;
    if (!activeLibrary) {
      setItems([]);
      return;
    }
    const resp = await window.skillStudio.invoke<UpdateCheckResponse>("update:check", {
      cachedOnly: true,
    });
    if (reqSeq !== centerReqSeqRef.current) {
      return;
    }
    if (resp.ok && resp.data) {
      setGlobalPolicy(resp.data.defaultUpdatePolicy);
      setItems(resp.data.results);
    }
  }, [activeLibrary]);

  useEffect(() => {
    void loadCachedCenter();
  }, [loadCachedCenter]);

  async function handleRunLiveCheck(assetIds?: AssetId[]): Promise<void> {
    setErrorMessage(null);
    setStatusMessage(null);
    setBusy(true);
    try {
      const reqSeq = ++centerReqSeqRef.current;
      const resp = await window.skillStudio.invoke<UpdateCheckResponse>("update:check", {
        ...(assetIds ? { assetIds } : {}),
        cachedOnly: false,
      });
      if (reqSeq !== centerReqSeqRef.current) {
        return;
      }
      if (!resp.ok || !resp.data) {
        setErrorMessage(resp.error?.message ?? "更新检查失败");
        return;
      }
      setGlobalPolicy(resp.data.defaultUpdatePolicy);
      setItems(resp.data.results);
      const availableCount = resp.data.results.filter(
        (r) => r.status === "update-available",
      ).length;
      const failedCount = resp.data.results.filter((r) => r.status === "check-failed").length;
      setStatusMessage(
        `已完成只读更新检查：可更新 ${availableCount} 项，检查失败 ${failedCount} 项（当前生效版本 0 替换）`,
      );
      await onDataMutated();
    } finally {
      setBusy(false);
    }
  }

  async function handlePolicyChange(
    target: AssetId | "global",
    policy: UpdatePolicy,
  ): Promise<void> {
    setErrorMessage(null);
    const resp = await window.skillStudio.invoke("update:setPolicy", { target, policy });
    if (!resp.ok) {
      setErrorMessage(resp.error?.message ?? "更新策略保存失败");
      return;
    }
    setStatusMessage(
      target === "global"
        ? `全局默认更新策略已切换为：${POLICY_LABELS[policy]}`
        : `单项更新策略已切换为：${POLICY_LABELS[policy]}`,
    );
    await loadCachedCenter();
  }

  async function handleViewDiff(assetId: AssetId): Promise<void> {
    setErrorMessage(null);
    setBusy(true);
    try {
      const resp = await window.skillStudio.invoke<AssetDiffViewData>("update:getDiff", {
        assetId,
      });
      if (!resp.ok || !resp.data) {
        setErrorMessage(resp.error?.message ?? "加载文件差异失败");
        return;
      }
      setActiveDiff(resp.data);
    } finally {
      setBusy(false);
    }
  }

  async function handleSkipToggle(item: UpdateCenterItem): Promise<void> {
    if (!item.candidateTreeSha256) return;
    setErrorMessage(null);
    const isCurrentlySkipped = item.skippedTreeSha256 === item.candidateTreeSha256;
    const resp = await window.skillStudio.invoke("update:skipCandidate", {
      assetId: item.assetId,
      candidateTreeSha256: isCurrentlySkipped ? null : item.candidateTreeSha256,
    });
    if (!resp.ok) {
      setErrorMessage(resp.error?.message ?? "更新跳过状态失败");
      return;
    }
    setStatusMessage(
      isCurrentlySkipped
        ? `已恢复候选版本提醒：${item.skillName}`
        : `已跳过当前候选版本：${item.skillName}`,
    );
    await loadCachedCenter();
    await onDataMutated();
  }

  async function handleSnooze24h(assetId: AssetId, skillName: string): Promise<void> {
    setErrorMessage(null);
    const resp = await window.skillStudio.invoke("update:snooze", {
      assetId,
      snoozeHours: 24,
    });
    if (!resp.ok) {
      setErrorMessage(resp.error?.message ?? "延后提醒失败");
      return;
    }
    setStatusMessage(`已将 "${skillName}" 更新提醒延后 24 小时处理`);
    await loadCachedCenter();
    await onDataMutated();
  }

  async function handleSingleUpgrade(assetId: AssetId): Promise<void> {
    setErrorMessage(null);
    setStatusMessage(null);
    setBusy(true);
    try {
      const planResp = await window.skillStudio.invoke<UpdatePlanResponse>("update:planBatch", {
        assetIds: [assetId],
        batch: false,
      });
      if (!planResp.ok || !planResp.data) {
        setErrorMessage(planResp.error?.message ?? "单项升级预检失败");
        return;
      }
      const execResp = await window.skillStudio.invoke<UpdateExecuteResponse>("update:execute", {
        assetIds: [assetId],
        batch: false,
        planDigest: planResp.data.planDigest,
      });
      if (!execResp.ok || !execResp.data) {
        setErrorMessage(execResp.error?.message ?? "单项升级失败");
        return;
      }
      setLastBatchResult(execResp.data);
      setActiveDiff(null);
      if (execResp.data.failed.length > 0) {
        setErrorMessage(
          `升级失败（已保留原可用版本）：${execResp.data.failed[0]?.message ?? "上游不可达"}`,
        );
      } else if (execResp.data.needsManualReview.length > 0) {
        setErrorMessage(
          execResp.data.needsManualReview[0]?.message ?? "检测到本地修改，已暂停覆盖",
        );
      } else if (execResp.data.succeeded.length > 0) {
        setStatusMessage(
          `已安全升级 "${execResp.data.succeeded[0]?.skillName ?? ""}"（个人中文备注与原 AI 工具启用范围完整保留）`,
        );
      }
      await loadCachedCenter();
      await onDataMutated();
    } finally {
      setBusy(false);
    }
  }

  async function handleOpenBatchPlan(): Promise<void> {
    setErrorMessage(null);
    setBusy(true);
    try {
      const resp = await window.skillStudio.invoke<UpdatePlanResponse>("update:planBatch", {
        batch: true,
      });
      if (!resp.ok || !resp.data) {
        setErrorMessage(resp.error?.message ?? "生成批量更新预览失败");
        return;
      }
      setBatchPlan(resp.data);
    } finally {
      setBusy(false);
    }
  }

  async function handleConfirmBatchExecute(): Promise<void> {
    if (!batchPlan) return;
    setErrorMessage(null);
    setStatusMessage(null);
    setBusy(true);
    try {
      const resp = await window.skillStudio.invoke<UpdateExecuteResponse>("update:execute", {
        batch: true,
        planDigest: batchPlan.planDigest,
      });
      if (!resp.ok || !resp.data) {
        setErrorMessage(resp.error?.message ?? "批量更新执行失败");
        return;
      }
      setLastBatchResult(resp.data);
      setBatchPlan(null);
      setActiveDiff(null);
      setStatusMessage(
        `批量更新执行完毕：成功 ${resp.data.succeeded.length} 项 · 跳过 ${resp.data.skipped.length} 项 · 需人工处理 ${resp.data.needsManualReview.length} 项 · 失败 ${resp.data.failed.length} 项`,
      );
      await loadCachedCenter();
      await onDataMutated();
    } finally {
      setBusy(false);
    }
  }

  async function handleOpenRollbackDrawer(assetId: AssetId): Promise<void> {
    setErrorMessage(null);
    setBusy(true);
    try {
      const resp = await window.skillStudio.invoke<RollbackHistoryResponse>(
        "rollback:listHistory",
        { assetId },
      );
      if (!resp.ok || !resp.data) {
        setErrorMessage(resp.error?.message ?? "读取历史版本失败");
        return;
      }
      setRollbackHistory(resp.data);
    } finally {
      setBusy(false);
    }
  }

  async function handleExecuteRollback(entry: RollbackHistoryItem): Promise<void> {
    if (!rollbackHistory) return;
    setErrorMessage(null);
    setStatusMessage(null);
    setBusy(true);
    try {
      const fallbackDigest = entry.rollbackPlanDigest ?? entry.treeSha256;
      const resp = await window.skillStudio.invoke("rollback:execute", {
        assetId: rollbackHistory.assetId,
        targetRevisionOrSnapshotId: entry.revisionId,
        planDigest: fallbackDigest,
      });
      if (!resp.ok) {
        setErrorMessage(resp.error?.message ?? "历史版本回退失败（已保持当前可用版本不变）");
        return;
      }
      setStatusMessage(
        `已将 "${rollbackHistory.skillName}" 精确回退至历史版本 ${entry.revisionId.slice(0, 12)}（其余资产不受影响）`,
      );
      setRollbackHistory(null);
      await loadCachedCenter();
      await onDataMutated();
    } finally {
      setBusy(false);
    }
  }

  if (!activeLibrary) {
    return (
      <div className="ag-card">
        <p className="ag-secondary" style={{ margin: 0 }}>
          尚未激活本地个人资产库，请先在“概览”页创建或关联资产库后再管理版本更新与回退。
        </p>
      </div>
    );
  }

  return (
    <div className="ag-stack">
      {errorMessage ? (
        <div role="alert" className="ag-banner ag-banner--danger">
          <span>{errorMessage}</span>
        </div>
      ) : null}

      {statusMessage ? (
        <output className="ag-banner ag-banner--success">{statusMessage}</output>
      ) : null}

      <section aria-label="更新策略与检查工具栏" className="ag-card">
        <div className="ag-row-between">
          <div className="ag-row">
            <span className="ag-field__label" style={{ fontWeight: 600 }}>
              全局默认更新策略:
            </span>
            <StudioSelect<ConcreteUpdatePolicy>
              aria-label="全局默认更新策略"
              value={globalPolicy}
              onValueChange={(next) => void handlePolicyChange("global", next)}
              options={[
                { value: "standard", label: "标准 (standard)" },
                { value: "cautious", label: "谨慎 (cautious)" },
                { value: "locked", label: "锁定 (locked)" },
                { value: "paused", label: "暂停 (paused)" },
              ]}
            />
          </div>

          <div className="ag-row">
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleRunLiveCheck()}
              className="ag-btn ag-btn--soft"
            >
              <StudioIcon name="refresh" size={13} />
              <span>立即检查更新</span>
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleOpenBatchPlan()}
              className="ag-btn ag-btn--primary"
            >
              预览批量更新...
            </button>
          </div>
        </div>
      </section>

      {activeDiff ? <FileDiffViewer diff={activeDiff} onClose={() => setActiveDiff(null)} /> : null}

      {lastBatchResult ? (
        <section aria-label="批量更新执行结果汇总" className="ag-card">
          <div className="ag-row-between">
            <h3 className="ag-section-title">更新执行分类结果汇总</h3>
            <button
              type="button"
              onClick={() => setLastBatchResult(null)}
              className="ag-btn ag-btn--sm"
            >
              收起汇总
            </button>
          </div>

          <div className="ag-metric-grid">
            <div className="ag-banner ag-banner--success ag-banner--stack">
              <strong>成功升级（{lastBatchResult.succeeded.length} 项）</strong>
              <div className="ag-mono" style={{ fontSize: 12 }}>
                {lastBatchResult.succeeded.map((s) => s.skillName).join(", ") || "无"}
              </div>
            </div>
            <div className="ag-banner ag-banner--neutral ag-banner--stack">
              <strong>策略或版本跳过（{lastBatchResult.skipped.length} 项）</strong>
              <div className="ag-mono" style={{ fontSize: 12 }}>
                {lastBatchResult.skipped.map((s) => s.skillName).join(", ") || "无"}
              </div>
            </div>
            <div className="ag-banner ag-banner--warning ag-banner--stack">
              <strong>
                需人工处理 / 本地修改保护暂停（{lastBatchResult.needsManualReview.length} 项）
              </strong>
              <div className="ag-mono" style={{ fontSize: 12 }}>
                {lastBatchResult.needsManualReview.map((m) => m.skillName).join(", ") || "无"}
              </div>
            </div>
            <div className="ag-banner ag-banner--danger ag-banner--stack">
              <strong>更新失败 · 已保留原有可用版本（{lastBatchResult.failed.length} 项）</strong>
              <div className="ag-mono" style={{ fontSize: 12 }}>
                {lastBatchResult.failed
                  .map((f) => `${f.skillName} (${f.errorCategory})`)
                  .join(", ") || "无"}
              </div>
            </div>
          </div>

          {lastBatchResult.affectedWorkflows.length > 0 ? (
            <div className="ag-banner ag-banner--info">
              <span>
                受影响组合工作流提醒（工作流自身源码未作改动）：
                <span className="ag-mono">
                  {lastBatchResult.affectedWorkflows
                    .map((wf) => `${wf.workflowSkillName} (${wf.relationDepth})`)
                    .join("、")}
                </span>
              </span>
            </div>
          ) : null}
        </section>
      ) : null}

      <section aria-label="更新中心资产列表" className="ag-card">
        <h2 className="ag-section-title">第三方受管资产更新状态（共 {items.length} 项）</h2>

        {items.length === 0 ? (
          <p className="ag-muted" style={{ margin: 0 }}>
            当前资产库暂无第三方受管收藏资产。
          </p>
        ) : (
          <div className="ag-stack-sm">
            {items.map((item) => {
              const isSkippedCandidate = Boolean(
                item.candidateTreeSha256 && item.skippedTreeSha256 === item.candidateTreeSha256,
              );
              const statusInfo = formatCheckStatusInfo(item);
              return (
                <article
                  key={item.assetId}
                  aria-label={`更新资产卡片 ${item.skillName}`}
                  className="ag-subcard"
                >
                  <div className="ag-row-between">
                    <div>
                      <div className="ag-row">
                        <strong style={{ fontSize: 14 }}>
                          {item.zhName ? `${item.zhName} (${item.skillName})` : item.skillName}
                        </strong>
                        <StatusBadge tone={statusInfo.tone}>状态：{statusInfo.label}</StatusBadge>
                      </div>
                      <div className="ag-muted" style={{ marginTop: 4 }}>
                        当前版本: <code>{item.currentTreeSha256.slice(0, 12)}</code>
                        {item.candidateTreeSha256 ? (
                          <>
                            {" → "}候选版本: <code>{item.candidateTreeSha256.slice(0, 12)}</code>
                          </>
                        ) : null}
                      </div>
                      {item.status === "check-failed" && item.errorMessage ? (
                        <div style={{ fontSize: 12, color: "var(--ag-error)", marginTop: 3 }}>
                          错误原因: {item.errorMessage}
                        </div>
                      ) : null}
                    </div>

                    <div className="ag-row">
                      <span className="ag-muted">单项策略:</span>
                      <StudioSelect<UpdatePolicy>
                        aria-label={`更新策略 ${item.skillName}`}
                        variant="compact"
                        align="end"
                        value={item.configuredPolicy}
                        onValueChange={(next) => void handlePolicyChange(item.assetId, next)}
                        options={[
                          { value: "inherit", label: `继承全局 (${globalPolicy})` },
                          { value: "standard", label: "标准 (standard)" },
                          { value: "cautious", label: "谨慎 (cautious)" },
                          { value: "locked", label: "锁定 (locked)" },
                          { value: "paused", label: "暂停 (paused)" },
                        ]}
                      />
                    </div>
                  </div>

                  <div className="ag-row" style={{ paddingTop: 2 }}>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleRunLiveCheck([item.assetId])}
                      className="ag-btn ag-btn--sm"
                    >
                      单独检查
                    </button>

                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleViewDiff(item.assetId)}
                      className="ag-btn ag-btn--sm"
                    >
                      查看文件差异
                    </button>

                    {item.candidateTreeSha256 ? (
                      <>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleSingleUpgrade(item.assetId)}
                          className="ag-btn ag-btn--primary ag-btn--sm"
                        >
                          单独升级
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleSkipToggle(item)}
                          className="ag-btn ag-btn--sm"
                        >
                          {isSkippedCandidate ? "取消跳过版本" : "跳过此版本"}
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleSnooze24h(item.assetId, item.skillName)}
                          className="ag-btn ag-btn--sm"
                        >
                          稍后处理
                        </button>
                      </>
                    ) : null}

                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleOpenRollbackDrawer(item.assetId)}
                      className="ag-btn ag-btn--sm"
                    >
                      历史版本回退...
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>

      {batchPlan ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="批量更新确认预览"
          className="ag-modal-backdrop"
        >
          <div className="ag-modal">
            <h3 className="ag-modal__title">
              批量安全更新预览（符合策略可更新 {batchPlan.eligibleItems.length} 项）
            </h3>

            {batchPlan.eligibleItems.length > 0 ? (
              <div className="ag-subcard">
                <strong>本次将升级的受管资产（保持原启用范围与个人中文备注）：</strong>
                <ul style={{ margin: "4px 0 0", paddingLeft: 18 }}>
                  {batchPlan.eligibleItems.map((i) => (
                    <li key={i.assetId}>
                      <code>{i.skillName}</code>: <code>{i.currentTreeSha256.slice(0, 12)}</code> →{" "}
                      <code>{i.candidateTreeSha256.slice(0, 12)}</code>（关联启用位置{" "}
                      {i.affectedEnablementPaths.length} 处）
                    </li>
                  ))}
                </ul>
              </div>
            ) : (
              <p className="ag-muted" style={{ margin: 0 }}>
                当前没有符合批量更新策略的待升级资产。
              </p>
            )}

            {batchPlan.needsManualReviewItems.length > 0 ? (
              <div className="ag-banner ag-banner--warning">
                <span>
                  <strong>
                    本地修改保护自动暂停（{batchPlan.needsManualReviewItems.length} 项）：
                  </strong>
                  {batchPlan.needsManualReviewItems.map((m) => m.skillName).join("、")}
                </span>
              </div>
            ) : null}

            {batchPlan.affectedWorkflows.length > 0 ? (
              <div className="ag-banner ag-banner--info">
                <span>
                  <strong>受影响组合工作流：</strong>
                  {batchPlan.affectedWorkflows
                    .map((wf) => `${wf.workflowSkillName} (${wf.relationDepth})`)
                    .join("、")}
                </span>
              </div>
            ) : null}

            <div className="ag-modal__footer">
              <button
                type="button"
                disabled={busy}
                onClick={() => setBatchPlan(null)}
                className="ag-btn"
              >
                取消
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleConfirmBatchExecute()}
                className="ag-btn ag-btn--primary"
              >
                确认执行批量更新
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {rollbackHistory ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="历史版本回退抽屉"
          className="ag-modal-backdrop"
        >
          <div className="ag-modal">
            <div>
              <h3 className="ag-modal__title">
                单资产历史版本回退：<code>{rollbackHistory.skillName}</code>
              </h3>
              <p className="ag-section-subtitle">
                仅精确切换该资产的版本指针，其余资产保持不变；若历史恢复材料损坏则自动拒绝执行。
              </p>
            </div>

            <div className="ag-stack-sm">
              {rollbackHistory.entries.map((entry) => {
                const integrityOk = entry.materialAvailable && entry.integrityValid;
                return (
                  <div key={entry.revisionId} className="ag-subcard">
                    <div className="ag-row-between">
                      <div>
                        <strong className="ag-mono">{entry.label}</strong>
                        <div className="ag-row" style={{ marginTop: 4 }}>
                          <span className="ag-muted">完整性校验:</span>
                          <StatusBadge tone={integrityOk ? "success" : "danger"}>
                            {integrityOk ? "校验正常" : "恢复材料损坏或缺失"}
                          </StatusBadge>
                        </div>
                      </div>
                      {!entry.isCurrent ? (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleExecuteRollback(entry)}
                          className="ag-btn ag-btn--primary ag-btn--sm"
                        >
                          回退至此版本
                        </button>
                      ) : (
                        <StatusBadge tone="success">当前生效中</StatusBadge>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="ag-modal__footer">
              <button
                type="button"
                disabled={busy}
                onClick={() => setRollbackHistory(null)}
                className="ag-btn"
              >
                关闭
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
