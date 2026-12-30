import type { AssetId, HostOwnership, StudioHostId, StudioHostScope } from "@skill-studio/shared";
import type { ReactElement } from "react";
import { HOST_DISPLAY_NAMES, OWNERSHIP_LABELS } from "../views/OverviewView";

export interface EnablementPlanViewItem {
  readonly primaryHostId: StudioHostId;
  readonly requestedHosts: StudioHostId[];
  readonly sharedHosts: StudioHostId[];
  readonly linkedOtherHosts: StudioHostId[];
  readonly scope: StudioHostScope;
  readonly projectId: string | null;
  readonly projectPath: string | null;
  readonly targetDir: string;
  readonly normalizedTargetDir: string;
  readonly installPath: string;
  readonly operation: string;
  readonly blocked: boolean;
  readonly canSwitchWithConfirmation: boolean;
  readonly existingOwnership: HostOwnership | null;
  readonly occupyingAssetId: AssetId | null;
  readonly occupyingLibraryId: string | null;
  readonly blockingWorkflows: Array<{
    readonly workflowAssetId: AssetId;
    readonly workflowSkillName: string;
    readonly slotKey: string;
  }>;
  readonly conflictReason: string | null;
  readonly conflictMessage: string | null;
}

export interface EnablementPlanViewData {
  readonly action: "enable" | "disable";
  readonly libraryId: string;
  readonly assetId: AssetId;
  readonly skillName: string;
  readonly mode: "stable" | "dev";
  readonly allowSwitchConflict: boolean;
  readonly willPublishInitialSnapshot: boolean;
  readonly canExecute: boolean;
  readonly items: EnablementPlanViewItem[];
  readonly warnings: string[];
  readonly planDigest: string;
}

export interface EnablementPlanModalProps {
  readonly plan: EnablementPlanViewData;
  readonly busy: boolean;
  readonly onCancel: () => void;
  readonly onConfirmExecute: () => Promise<void>;
  readonly onConfirmSwitchAndExecute: () => Promise<void>;
}

const OPERATION_LABELS: Readonly<Record<string, string>> = {
  "create-symlink": "新建受管软链接（单次物理写入）",
  "switch-managed-symlink": "同名受管资产一步原子切换软链接",
  "remove-symlink": "移除受管软链接（保留资产库收藏）",
  "noop-already-enabled": "已处于启用状态（幂等跳过）",
  "noop-not-enabled": "未启用（幂等跳过）",
  "conflict-managed-switchable": "同名受管位置已占用（待确认一步原子切换）",
  "conflict-blocked": "冲突保护阻断（禁止覆盖）",
};

export function EnablementPlanModal(props: EnablementPlanModalProps): ReactElement {
  const { plan, busy, onCancel, onConfirmExecute, onConfirmSwitchAndExecute } = props;

  const hasHardBlock = plan.items.some((item) => item.blocked && !item.canSwitchWithConfirmation);
  const hasSwitchableConflict =
    !hasHardBlock && plan.items.some((item) => item.blocked && item.canSwitchWithConfirmation);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="宿主启停变更确认"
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
          maxWidth: 680,
          width: "100%",
          maxHeight: "86vh",
          overflowY: "auto",
          display: "flex",
          flexDirection: "column",
          gap: 14,
        }}
      >
        <div>
          <h3 style={{ margin: 0, fontSize: 18 }}>
            {plan.action === "enable" ? "启用变更计划预览" : "停用变更计划预览"}：{plan.skillName}
          </h3>
          <div style={{ fontSize: 12, color: "#64748b", marginTop: 4 }}>
            目标资产 ID: {plan.assetId} · 模式:{" "}
            {plan.mode === "stable" ? "稳定模式 (stable)" : "开发实时联调 (dev)"} ·
            实际底层物理操作数: {plan.items.length}
          </div>
        </div>

        {plan.willPublishInitialSnapshot ? (
          <div
            style={{
              padding: "10px 12px",
              borderRadius: 8,
              backgroundColor: "#eff6ff",
              border: "1px solid #bfdbfe",
              color: "#1e40af",
              fontSize: 13,
            }}
          >
            该自研/改编资产尚未发布过稳定快照，执行启用时将自动冻结生成初始稳定快照 v0.1.0（零 Git
            提交）。
          </div>
        ) : null}

        <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          {plan.items.map((item) => {
            const isShared = item.sharedHosts.length > 1;
            let itemBorder = "1px solid #e2e8f0";
            let itemBg = "#f8fafc";
            if (item.blocked) {
              itemBorder = item.canSwitchWithConfirmation
                ? "1px solid #fcd34d"
                : "1px solid #fecaca";
              itemBg = item.canSwitchWithConfirmation ? "#fffbeb" : "#fef2f2";
            }
            return (
              <div
                key={item.installPath}
                style={{
                  border: itemBorder,
                  backgroundColor: itemBg,
                  borderRadius: 8,
                  padding: 12,
                  display: "flex",
                  flexDirection: "column",
                  gap: 6,
                  fontSize: 13,
                }}
              >
                <div style={{ display: "flex", justifyContent: "space-between", gap: 8 }}>
                  <strong>
                    {item.scope === "global" ? "全局作用域" : "项目作用域"} ·{" "}
                    {item.requestedHosts.map((h) => HOST_DISPLAY_NAMES[h]).join(" + ")}
                  </strong>
                  <span style={{ fontWeight: 600 }}>
                    {OPERATION_LABELS[item.operation] ?? item.operation}
                  </span>
                </div>

                <div style={{ fontSize: 12, color: "#475569", wordBreak: "break-all" }}>
                  目标安装路径: {item.installPath}
                </div>

                {isShared ? (
                  <div
                    style={{
                      padding: "6px 8px",
                      borderRadius: 6,
                      backgroundColor: "#eff6ff",
                      color: "#1d4ed8",
                      fontSize: 12,
                    }}
                  >
                    共享物理目录联动：该目录由 [
                    {item.sharedHosts.map((h) => HOST_DISPLAY_NAMES[h]).join("、")}] 共享
                    {item.linkedOtherHosts.length > 0
                      ? `（联动影响其他宿主：${item.linkedOtherHosts.map((h) => HOST_DISPLAY_NAMES[h]).join("、")}）`
                      : ""}
                    ，底层仅执行 1 次物理变更。
                  </div>
                ) : null}

                {item.occupyingAssetId && item.occupyingAssetId !== plan.assetId ? (
                  <div
                    style={{
                      padding: "8px 10px",
                      borderRadius: 6,
                      backgroundColor: "#ffffff",
                      border: "1px solid #fde68a",
                      fontSize: 12,
                      color: "#92400e",
                    }}
                  >
                    <div>
                      <strong>同名受管资产切换影响对比：</strong>
                    </div>
                    <div>当前占用资产: {item.occupyingAssetId}</div>
                    <div>目标切换资产: {plan.assetId}</div>
                  </div>
                ) : null}

                {item.existingOwnership && item.blocked && !item.canSwitchWithConfirmation ? (
                  <div style={{ color: "#b91c1c", fontSize: 12 }}>
                    <strong>阻断原因（{OWNERSHIP_LABELS[item.existingOwnership]}）：</strong>
                    {item.conflictMessage ?? "目标位置存在不可直接覆盖的冲突"}
                  </div>
                ) : item.conflictMessage ? (
                  <div style={{ color: "#92400e", fontSize: 12 }}>{item.conflictMessage}</div>
                ) : null}
              </div>
            );
          })}
        </div>

        <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginTop: 4 }}>
          <button
            type="button"
            disabled={busy}
            onClick={onCancel}
            style={{
              padding: "8px 14px",
              borderRadius: 6,
              border: "1px solid #cbd5e1",
              backgroundColor: "#ffffff",
              cursor: "pointer",
            }}
          >
            取消
          </button>

          {hasSwitchableConflict ? (
            <button
              type="button"
              disabled={busy}
              onClick={() => void onConfirmSwitchAndExecute()}
              style={{
                padding: "8px 16px",
                borderRadius: 6,
                border: "none",
                backgroundColor: "#d97706",
                color: "#ffffff",
                fontWeight: 600,
                cursor: "pointer",
              }}
            >
              确认一步切换并启用
            </button>
          ) : plan.canExecute ? (
            <button
              type="button"
              disabled={busy}
              onClick={() => void onConfirmExecute()}
              style={{
                padding: "8px 16px",
                borderRadius: 6,
                border: "none",
                backgroundColor: plan.action === "enable" ? "#1d4ed8" : "#dc2626",
                color: "#ffffff",
                fontWeight: 600,
                cursor: "pointer",
              }}
            >
              {plan.action === "enable" ? "确认执行启用" : "确认执行停用"}
            </button>
          ) : null}
        </div>
      </div>
    </div>
  );
}
