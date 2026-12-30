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

function formatCheckStatusLabel(item: UpdateCenterItem): string {
  if (item.status === "check-failed") {
    return `检查失败（上游不可达或限流 [${item.errorCategory ?? "ERROR"}]，非已是最新）`;
  }
  if (item.status === "local-modified" || item.localModified) {
    return "本地修改保护（检测到未授权修改，已自动暂停覆盖）";
  }
  if (item.status === "update-available") {
    if (
      item.candidateTreeSha256 &&
      item.skippedTreeSha256 &&
      item.candidateTreeSha256 === item.skippedTreeSha256
    ) {
      return "有可用更新（已标记跳过此候选版本）";
    }
    return "有可用更新";
  }
  return "已是最新";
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
          `已安全升级 "${execResp.data.succeeded[0]?.skillName ?? ""}"（个人中文备注与原宿主启用范围完整保留）`,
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
      <div
        style={{
          backgroundColor: "#ffffff",
          border: "1px solid #e2e8f0",
          borderRadius: 10,
          padding: 20,
        }}
      >
        <p style={{ margin: 0, color: "#475569" }}>
          尚未激活本地个人资产库，请先在“概览”页创建或关联资产库后再管理版本更新与回退。
        </p>
      </div>
    );
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
      {errorMessage ? (
        <div
          role="alert"
          style={{
            padding: "10px 14px",
            borderRadius: 8,
            backgroundColor: "#fef2f2",
            border: "1px solid #fecaca",
            color: "#b91c1c",
          }}
        >
          {errorMessage}
        </div>
      ) : null}

      {statusMessage ? (
        <output
          style={{
            display: "block",
            padding: "10px 14px",
            borderRadius: 8,
            backgroundColor: "#f0fdf4",
            border: "1px solid #bbf7d0",
            color: "#15803d",
          }}
        >
          {statusMessage}
        </output>
      ) : null}

      {/* Top Controls: Global Policy + Check Updates + Batch Upgrade */}
      <section
        aria-label="更新策略与检查工具栏"
        style={{
          backgroundColor: "#ffffff",
          border: "1px solid #e2e8f0",
          borderRadius: 10,
          padding: 18,
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          flexWrap: "wrap",
          gap: 12,
        }}
      >
        <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 13 }}>
          <span style={{ fontWeight: 600 }}>全局默认更新策略:</span>
          <select
            aria-label="全局默认更新策略"
            value={globalPolicy}
            onChange={(e) =>
              void handlePolicyChange("global", e.target.value as ConcreteUpdatePolicy)
            }
            style={{
              padding: "7px 10px",
              borderRadius: 6,
              border: "1px solid #cbd5e1",
              backgroundColor: "#ffffff",
            }}
          >
            <option value="standard">标准 (standard)</option>
            <option value="cautious">谨慎 (cautious)</option>
            <option value="locked">锁定 (locked)</option>
            <option value="paused">暂停 (paused)</option>
          </select>
        </label>

        <div style={{ display: "flex", gap: 8 }}>
          <button
            type="button"
            disabled={busy}
            onClick={() => void handleRunLiveCheck()}
            style={{
              padding: "8px 14px",
              borderRadius: 6,
              border: "1px solid #1d4ed8",
              backgroundColor: "#eff6ff",
              color: "#1d4ed8",
              fontWeight: 600,
              cursor: "pointer",
              fontSize: 13,
            }}
          >
            立即检查更新
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => void handleOpenBatchPlan()}
            style={{
              padding: "8px 16px",
              borderRadius: 6,
              border: "none",
              backgroundColor: "#1d4ed8",
              color: "#ffffff",
              fontWeight: 600,
              cursor: "pointer",
              fontSize: 13,
            }}
          >
            预览批量更新...
          </button>
        </div>
      </section>

      {/* File-level Diff Viewer */}
      {activeDiff ? <FileDiffViewer diff={activeDiff} onClose={() => setActiveDiff(null)} /> : null}

      {/* Batch Update Execution Summary Panel */}
      {lastBatchResult ? (
        <section
          aria-label="批量更新执行结果汇总"
          style={{
            backgroundColor: "#ffffff",
            border: "1px solid #cbd5e1",
            borderRadius: 10,
            padding: 18,
            display: "flex",
            flexDirection: "column",
            gap: 10,
          }}
        >
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <h3 style={{ margin: 0, fontSize: 16 }}>更新执行分类结果汇总</h3>
            <button
              type="button"
              onClick={() => setLastBatchResult(null)}
              style={{
                padding: "4px 10px",
                borderRadius: 6,
                border: "1px solid #cbd5e1",
                backgroundColor: "#ffffff",
                cursor: "pointer",
                fontSize: 12,
              }}
            >
              收起汇总
            </button>
          </div>

          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))",
              gap: 10,
              fontSize: 13,
            }}
          >
            <div style={{ padding: 10, borderRadius: 8, backgroundColor: "#f0fdf4" }}>
              <strong>成功升级（{lastBatchResult.succeeded.length} 项）</strong>
              <div>{lastBatchResult.succeeded.map((s) => s.skillName).join(", ") || "无"}</div>
            </div>
            <div style={{ padding: 10, borderRadius: 8, backgroundColor: "#f8fafc" }}>
              <strong>策略或版本跳过（{lastBatchResult.skipped.length} 项）</strong>
              <div>{lastBatchResult.skipped.map((s) => s.skillName).join(", ") || "无"}</div>
            </div>
            <div style={{ padding: 10, borderRadius: 8, backgroundColor: "#fffbeb" }}>
              <strong>
                需人工处理 / 本地修改保护暂停（{lastBatchResult.needsManualReview.length} 项）
              </strong>
              <div>
                {lastBatchResult.needsManualReview.map((m) => m.skillName).join(", ") || "无"}
              </div>
            </div>
            <div style={{ padding: 10, borderRadius: 8, backgroundColor: "#fef2f2" }}>
              <strong>更新失败 · 已保留原有可用版本（{lastBatchResult.failed.length} 项）</strong>
              <div>
                {lastBatchResult.failed
                  .map((f) => `${f.skillName} (${f.errorCategory})`)
                  .join(", ") || "无"}
              </div>
            </div>
          </div>

          {lastBatchResult.affectedWorkflows.length > 0 ? (
            <div style={{ fontSize: 12, color: "#1e40af" }}>
              受影响组合工作流提醒（工作流自身源码未作改动）：
              {lastBatchResult.affectedWorkflows
                .map((wf) => `${wf.workflowSkillName} (${wf.relationDepth})`)
                .join("、")}
            </div>
          ) : null}
        </section>
      ) : null}

      {/* Managed External Assets Update Table */}
      <section
        aria-label="更新中心资产列表"
        style={{
          backgroundColor: "#ffffff",
          border: "1px solid #e2e8f0",
          borderRadius: 10,
          padding: 18,
          display: "flex",
          flexDirection: "column",
          gap: 12,
        }}
      >
        <h2 style={{ margin: 0, fontSize: 16 }}>第三方受管资产更新状态（共 {items.length} 项）</h2>

        {items.length === 0 ? (
          <p style={{ margin: 0, fontSize: 13, color: "#64748b" }}>
            当前资产库暂无第三方受管收藏资产。
          </p>
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            {items.map((item) => {
              const isSkippedCandidate = Boolean(
                item.candidateTreeSha256 && item.skippedTreeSha256 === item.candidateTreeSha256,
              );
              return (
                <article
                  key={item.assetId}
                  aria-label={`更新资产卡片 ${item.skillName}`}
                  style={{
                    border: "1px solid #e2e8f0",
                    borderRadius: 8,
                    padding: 14,
                    display: "flex",
                    flexDirection: "column",
                    gap: 8,
                  }}
                >
                  <div
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                      flexWrap: "wrap",
                      gap: 8,
                    }}
                  >
                    <div>
                      <strong style={{ fontSize: 15 }}>
                        {item.zhName ? `${item.zhName} (${item.skillName})` : item.skillName}
                      </strong>
                      <div style={{ fontSize: 12, color: "#475569", marginTop: 2 }}>
                        状态：{formatCheckStatusLabel(item)} · 当前版本:{" "}
                        {item.currentTreeSha256.slice(0, 12)}
                        {item.candidateTreeSha256
                          ? ` → 候选版本: ${item.candidateTreeSha256.slice(0, 12)}`
                          : ""}
                      </div>
                      {item.status === "check-failed" && item.errorMessage ? (
                        <div style={{ fontSize: 12, color: "#b91c1c", marginTop: 2 }}>
                          错误原因: {item.errorMessage}
                        </div>
                      ) : null}
                    </div>

                    <label style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 12 }}>
                      <span>单项策略:</span>
                      <select
                        aria-label={`更新策略 ${item.skillName}`}
                        value={item.configuredPolicy}
                        onChange={(e) =>
                          void handlePolicyChange(item.assetId, e.target.value as UpdatePolicy)
                        }
                        style={{
                          padding: "5px 8px",
                          borderRadius: 6,
                          border: "1px solid #cbd5e1",
                          backgroundColor: "#ffffff",
                        }}
                      >
                        <option value="inherit">继承全局 ({globalPolicy})</option>
                        <option value="standard">标准 (standard)</option>
                        <option value="cautious">谨慎 (cautious)</option>
                        <option value="locked">锁定 (locked)</option>
                        <option value="paused">暂停 (paused)</option>
                      </select>
                    </label>
                  </div>

                  <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleRunLiveCheck([item.assetId])}
                      style={{
                        padding: "5px 10px",
                        borderRadius: 6,
                        border: "1px solid #cbd5e1",
                        backgroundColor: "#ffffff",
                        cursor: "pointer",
                        fontSize: 12,
                      }}
                    >
                      单独检查
                    </button>

                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleViewDiff(item.assetId)}
                      style={{
                        padding: "5px 10px",
                        borderRadius: 6,
                        border: "1px solid #cbd5e1",
                        backgroundColor: "#ffffff",
                        cursor: "pointer",
                        fontSize: 12,
                      }}
                    >
                      查看文件差异
                    </button>

                    {item.candidateTreeSha256 ? (
                      <>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleSingleUpgrade(item.assetId)}
                          style={{
                            padding: "5px 12px",
                            borderRadius: 6,
                            border: "none",
                            backgroundColor: "#1d4ed8",
                            color: "#ffffff",
                            fontWeight: 600,
                            cursor: "pointer",
                            fontSize: 12,
                          }}
                        >
                          单独升级
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleSkipToggle(item)}
                          style={{
                            padding: "5px 10px",
                            borderRadius: 6,
                            border: "1px solid #cbd5e1",
                            backgroundColor: "#f8fafc",
                            cursor: "pointer",
                            fontSize: 12,
                          }}
                        >
                          {isSkippedCandidate ? "取消跳过版本" : "跳过此版本"}
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleSnooze24h(item.assetId, item.skillName)}
                          style={{
                            padding: "5px 10px",
                            borderRadius: 6,
                            border: "1px solid #cbd5e1",
                            backgroundColor: "#f8fafc",
                            cursor: "pointer",
                            fontSize: 12,
                          }}
                        >
                          稍后处理
                        </button>
                      </>
                    ) : null}

                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleOpenRollbackDrawer(item.assetId)}
                      style={{
                        padding: "5px 10px",
                        borderRadius: 6,
                        border: "1px solid #cbd5e1",
                        backgroundColor: "#ffffff",
                        cursor: "pointer",
                        fontSize: 12,
                      }}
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

      {/* Batch Update Confirmation Modal */}
      {batchPlan ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="批量更新确认预览"
          style={{
            position: "fixed",
            inset: 0,
            backgroundColor: "rgba(15, 23, 42, 0.45)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            padding: 20,
            zIndex: 50,
          }}
        >
          <div
            style={{
              backgroundColor: "#ffffff",
              borderRadius: 10,
              padding: 22,
              maxWidth: 640,
              width: "100%",
              display: "flex",
              flexDirection: "column",
              gap: 12,
            }}
          >
            <h3 style={{ margin: 0, fontSize: 17 }}>
              批量安全更新预览（符合策略可更新 {batchPlan.eligibleItems.length} 项）
            </h3>

            {batchPlan.eligibleItems.length > 0 ? (
              <div style={{ fontSize: 13 }}>
                <strong>本次将升级的受管资产（保持原启用范围与个人中文备注）：</strong>
                <ul style={{ margin: "6px 0 0", paddingLeft: 18 }}>
                  {batchPlan.eligibleItems.map((i) => (
                    <li key={i.assetId}>
                      {i.skillName}: {i.currentTreeSha256.slice(0, 12)} →{" "}
                      {i.candidateTreeSha256.slice(0, 12)}（关联启用位置{" "}
                      {i.affectedEnablementPaths.length} 处）
                    </li>
                  ))}
                </ul>
              </div>
            ) : (
              <p style={{ margin: 0, fontSize: 13, color: "#64748b" }}>
                当前没有符合批量更新策略的待升级资产。
              </p>
            )}

            {batchPlan.needsManualReviewItems.length > 0 ? (
              <div
                style={{
                  padding: 10,
                  borderRadius: 8,
                  backgroundColor: "#fffbeb",
                  border: "1px solid #fde68a",
                  color: "#92400e",
                  fontSize: 12,
                }}
              >
                <strong>
                  本地修改保护自动暂停（{batchPlan.needsManualReviewItems.length} 项）：
                </strong>
                {batchPlan.needsManualReviewItems.map((m) => m.skillName).join("、")}
              </div>
            ) : null}

            {batchPlan.affectedWorkflows.length > 0 ? (
              <div
                style={{
                  padding: 10,
                  borderRadius: 8,
                  backgroundColor: "#eff6ff",
                  border: "1px solid #bfdbfe",
                  color: "#1e40af",
                  fontSize: 12,
                }}
              >
                <strong>受影响组合工作流：</strong>
                {batchPlan.affectedWorkflows
                  .map((wf) => `${wf.workflowSkillName} (${wf.relationDepth})`)
                  .join("、")}
              </div>
            ) : null}

            <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
              <button
                type="button"
                disabled={busy}
                onClick={() => setBatchPlan(null)}
                style={{
                  padding: "7px 14px",
                  borderRadius: 6,
                  border: "1px solid #cbd5e1",
                  backgroundColor: "#ffffff",
                  cursor: "pointer",
                }}
              >
                取消
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleConfirmBatchExecute()}
                style={{
                  padding: "7px 16px",
                  borderRadius: 6,
                  border: "none",
                  backgroundColor: "#1d4ed8",
                  color: "#ffffff",
                  fontWeight: 600,
                  cursor: "pointer",
                }}
              >
                确认执行批量更新
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {/* Historical Revision Rollback Drawer */}
      {rollbackHistory ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="历史版本回退抽屉"
          style={{
            position: "fixed",
            inset: 0,
            backgroundColor: "rgba(15, 23, 42, 0.45)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            padding: 20,
            zIndex: 50,
          }}
        >
          <div
            style={{
              backgroundColor: "#ffffff",
              borderRadius: 10,
              padding: 22,
              maxWidth: 600,
              width: "100%",
              display: "flex",
              flexDirection: "column",
              gap: 12,
            }}
          >
            <h3 style={{ margin: 0, fontSize: 17 }}>
              单资产历史版本回退：{rollbackHistory.skillName}
            </h3>
            <div style={{ fontSize: 12, color: "#64748b" }}>
              仅精确切换该资产的版本指针，其余资产保持不变；若历史恢复材料损坏则自动拒绝执行。
            </div>

            <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              {rollbackHistory.entries.map((entry) => (
                <div
                  key={entry.revisionId}
                  style={{
                    border: "1px solid #e2e8f0",
                    borderRadius: 8,
                    padding: "10px 12px",
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    gap: 10,
                    fontSize: 13,
                  }}
                >
                  <div>
                    <strong>{entry.label}</strong>
                    <div style={{ fontSize: 12, color: "#64748b", marginTop: 2 }}>
                      完整性校验:{" "}
                      {entry.materialAvailable && entry.integrityValid
                        ? "校验正常"
                        : "恢复材料损坏或缺失"}
                    </div>
                  </div>
                  {!entry.isCurrent ? (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleExecuteRollback(entry)}
                      style={{
                        padding: "6px 12px",
                        borderRadius: 6,
                        border: "none",
                        backgroundColor: "#1d4ed8",
                        color: "#ffffff",
                        fontWeight: 600,
                        cursor: "pointer",
                        fontSize: 12,
                      }}
                    >
                      回退至此版本
                    </button>
                  ) : (
                    <span style={{ fontSize: 12, color: "#15803d", fontWeight: 600 }}>
                      当前生效中
                    </span>
                  )}
                </div>
              ))}
            </div>

            <div style={{ display: "flex", justifyContent: "flex-end" }}>
              <button
                type="button"
                disabled={busy}
                onClick={() => setRollbackHistory(null)}
                style={{
                  padding: "7px 14px",
                  borderRadius: 6,
                  border: "1px solid #cbd5e1",
                  backgroundColor: "#ffffff",
                  cursor: "pointer",
                }}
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
