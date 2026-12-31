import type { AssetId, HostOwnership, StudioHostId, StudioHostScope } from "@skill-studio/shared";
import type { ReactElement } from "react";
import { HOST_DISPLAY_NAMES, OWNERSHIP_LABELS } from "../views/OverviewView";
import { type SemanticBadgeTone, StatusBadge } from "./StudioIcons";
import { TechnicalDetailsDisclosure } from "./TechnicalDetailsDisclosure";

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
  readonly requiresConfirmation?: boolean;
  readonly confirmationReasons?: string[];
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
  "create-symlink": "开启使用",
  "switch-managed-symlink": "切换为当前选中的版本",
  "remove-symlink": "关闭使用（仍保留在我的技能库）",
  "noop-already-enabled": "已开启，无需重复设置",
  "noop-not-enabled": "未开启，无需重复操作",
  "conflict-managed-switchable": "已有其他同名版本（可确认替换）",
  "conflict-blocked": "存在冲突保护（不覆盖原文件）",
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
      aria-label="AI 工具启停变更确认"
      className="ag-modal-backdrop"
    >
      <div className="ag-modal ag-modal--lg">
        <div>
          <h3 className="ag-modal__title">
            {plan.action === "enable" ? "开启技能确认" : "关闭技能确认"}：
            <code>{plan.skillName}</code>
          </h3>
          <div className="ag-muted" style={{ marginTop: 4 }}>
            使用版本：{plan.mode === "stable" ? "正式版" : "草稿实时调试"} · 涉及目录变更：
            {plan.items.length} 处
          </div>
        </div>

        {plan.willPublishInitialSnapshot ? (
          <div className="ag-banner ag-banner--info">
            <span>
              该技能还没有保存过正式版，确认开启时会自动为您保存首个正式版 v0.1.0（不会自动执行 Git
              提交）。
            </span>
          </div>
        ) : null}

        {plan.confirmationReasons && plan.confirmationReasons.length > 0 ? (
          <div className="ag-banner ag-banner--warning ag-banner--stack">
            <strong>请留意以下联动或提醒：</strong>
            <ul style={{ margin: 0, paddingLeft: 18, fontSize: 12.5 }}>
              {plan.confirmationReasons.map((reason) => (
                <li key={reason}>{reason}</li>
              ))}
            </ul>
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
                    {item.scope === "global" ? "所有项目通用（全局）" : "仅当前项目"} ·{" "}
                    {item.requestedHosts.map((h) => HOST_DISPLAY_NAMES[h]).join(" + ")}
                  </strong>
                  <StatusBadge tone={operationTone(item)}>
                    {OPERATION_LABELS[item.operation] ?? item.operation}
                  </StatusBadge>
                </div>

                {isShared ? (
                  <div className="ag-banner ag-banner--info" style={{ width: "100%" }}>
                    <span>
                      共用技能文件夹提醒：此文件夹由 [
                      {item.sharedHosts.map((h) => HOST_DISPLAY_NAMES[h]).join("、")}] 共同读取
                      {item.linkedOtherHosts.length > 0
                        ? `（会同步影响：${item.linkedOtherHosts.map((h) => HOST_DISPLAY_NAMES[h]).join("、")}）`
                        : ""}
                      ，只需改动 1 处即可同时生效。
                    </span>
                  </div>
                ) : null}

                {item.occupyingAssetId && item.occupyingAssetId !== plan.assetId ? (
                  <div className="ag-subcard" style={{ width: "100%" }}>
                    <div>
                      <strong>同名技能版本替换确认：</strong>
                      <span className="ag-secondary">
                        该位置已开启另一个同名技能版本，确认后将直接切换为当前选中的版本。
                      </span>
                    </div>
                  </div>
                ) : null}

                {item.existingOwnership && item.blocked && !item.canSwitchWithConfirmation ? (
                  <div style={{ fontSize: 12.5 }}>
                    <strong>无法开启原因（{OWNERSHIP_LABELS[item.existingOwnership]}）：</strong>
                    {item.conflictMessage ?? "目标位置已有未接入管理的原文件，为保护数据不会覆盖"}
                  </div>
                ) : item.conflictMessage ? (
                  <div style={{ fontSize: 12.5 }}>{item.conflictMessage}</div>
                ) : null}

                <TechnicalDetailsDisclosure
                  items={[
                    { label: "目标目录位置", value: item.installPath },
                    { label: "目标技能编号", value: plan.assetId },
                    ...(item.occupyingAssetId && item.occupyingAssetId !== plan.assetId
                      ? [{ label: "当前已开启编号", value: item.occupyingAssetId }]
                      : []),
                  ]}
                />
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
              确认替换并开启
            </button>
          ) : plan.canExecute ? (
            <button
              type="button"
              disabled={busy}
              onClick={() => void onConfirmExecute()}
              className={`ag-btn ${plan.action === "enable" ? "ag-btn--primary" : "ag-btn--danger"}`}
            >
              {plan.action === "enable" ? "确认开启" : "确认关闭"}
            </button>
          ) : null}
        </div>
      </div>
    </div>
  );
}
