import type { AssetId, HostOwnership, StudioHostId, StudioHostScope } from "@skill-studio/shared";
import type { ReactElement } from "react";
import { HOST_DISPLAY_NAMES, OWNERSHIP_LABELS } from "../views/OverviewView";
import { type SemanticBadgeTone, StatusBadge } from "./StudioIcons";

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

function operationTone(item: EnablementPlanViewItem): SemanticBadgeTone {
  if (item.blocked) {
    return item.canSwitchWithConfirmation ? "warning" : "danger";
  }
  if (item.operation.startsWith("noop")) {
    return "neutral";
  }
  return item.operation === "remove-symlink" ? "warning" : "primary";
}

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
      className="ag-modal-backdrop"
    >
      <div className="ag-modal ag-modal--lg">
        <div>
          <h3 className="ag-modal__title">
            {plan.action === "enable" ? "启用变更计划预览" : "停用变更计划预览"}：
            <code>{plan.skillName}</code>
          </h3>
          <div className="ag-muted" style={{ marginTop: 4 }}>
            目标资产 ID: <code>{plan.assetId}</code> · 模式:{" "}
            {plan.mode === "stable" ? "稳定模式 (stable)" : "开发实时联调 (dev)"} ·
            实际底层物理操作数: {plan.items.length}
          </div>
        </div>

        {plan.willPublishInitialSnapshot ? (
          <div className="ag-banner ag-banner--info">
            <span>
              该自研/改编资产尚未发布过稳定快照，执行启用时将自动冻结生成初始稳定快照 v0.1.0（零 Git
              提交）。
            </span>
          </div>
        ) : null}

        <div className="ag-stack-sm">
          {plan.items.map((item) => {
            const isShared = item.sharedHosts.length > 1;
            const itemClass = item.blocked
              ? item.canSwitchWithConfirmation
                ? "ag-banner ag-banner--warning ag-banner--stack"
                : "ag-banner ag-banner--danger ag-banner--stack"
              : "ag-subcard";
            return (
              <div key={item.installPath} className={itemClass}>
                <div className="ag-row-between" style={{ width: "100%" }}>
                  <strong>
                    {item.scope === "global" ? "全局作用域" : "项目作用域"} ·{" "}
                    {item.requestedHosts.map((h) => HOST_DISPLAY_NAMES[h]).join(" + ")}
                  </strong>
                  <StatusBadge tone={operationTone(item)}>
                    {OPERATION_LABELS[item.operation] ?? item.operation}
                  </StatusBadge>
                </div>

                <div className="ag-muted ag-break-all">
                  目标安装路径: <code>{item.installPath}</code>
                </div>

                {isShared ? (
                  <div className="ag-banner ag-banner--info" style={{ width: "100%" }}>
                    <span>
                      共享物理目录联动：该目录由 [
                      {item.sharedHosts.map((h) => HOST_DISPLAY_NAMES[h]).join("、")}] 共享
                      {item.linkedOtherHosts.length > 0
                        ? `（联动影响其他宿主：${item.linkedOtherHosts.map((h) => HOST_DISPLAY_NAMES[h]).join("、")}）`
                        : ""}
                      ，底层仅执行 1 次物理变更。
                    </span>
                  </div>
                ) : null}

                {item.occupyingAssetId && item.occupyingAssetId !== plan.assetId ? (
                  <div className="ag-subcard" style={{ width: "100%" }}>
                    <div>
                      <strong>同名受管资产切换影响对比：</strong>
                    </div>
                    <div className="ag-muted">
                      当前占用资产: <code>{item.occupyingAssetId}</code>
                    </div>
                    <div className="ag-muted">
                      目标切换资产: <code>{plan.assetId}</code>
                    </div>
                  </div>
                ) : null}

                {item.existingOwnership && item.blocked && !item.canSwitchWithConfirmation ? (
                  <div style={{ fontSize: 12.5 }}>
                    <strong>阻断原因（{OWNERSHIP_LABELS[item.existingOwnership]}）：</strong>
                    {item.conflictMessage ?? "目标位置存在不可直接覆盖的冲突"}
                  </div>
                ) : item.conflictMessage ? (
                  <div style={{ fontSize: 12.5 }}>{item.conflictMessage}</div>
                ) : null}
              </div>
            );
          })}
        </div>

        <div className="ag-modal__footer">
          <button type="button" disabled={busy} onClick={onCancel} className="ag-btn">
            取消
          </button>

          {hasSwitchableConflict ? (
            <button
              type="button"
              disabled={busy}
              onClick={() => void onConfirmSwitchAndExecute()}
              className="ag-btn ag-btn--warning"
            >
              确认一步切换并启用
            </button>
          ) : plan.canExecute ? (
            <button
              type="button"
              disabled={busy}
              onClick={() => void onConfirmExecute()}
              className={`ag-btn ${plan.action === "enable" ? "ag-btn--primary" : "ag-btn--danger"}`}
            >
              {plan.action === "enable" ? "确认执行启用" : "确认执行停用"}
            </button>
          ) : null}
        </div>
      </div>
    </div>
  );
}
