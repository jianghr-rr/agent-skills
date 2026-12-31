import type { AssetId, AssetManifestEntry } from "@skill-studio/shared";
import type { ReactElement } from "react";
import { StudioSelect } from "../ui";
import { ASSET_KIND_LABELS, type WorkflowImpactReportView } from "./workflow-types";

export interface WorkflowImpactTabProps {
  readonly allAssets: readonly AssetManifestEntry[];
  readonly impactTargetId: AssetId | "";
  readonly impactReport: WorkflowImpactReportView | null;
  readonly onChangeTargetId: (next: AssetId | "") => void;
}

export function WorkflowImpactTab(props: WorkflowImpactTabProps): ReactElement {
  const { allAssets, impactTargetId, impactReport, onChangeTargetId } = props;

  return (
    <section aria-label="引用影响分析" className="ag-card ag-wf-tab-panel">
      <div>
        <h2 className="ag-section-title" style={{ margin: 0 }}>
          子技能引用影响分析
        </h2>
        <p className="ag-secondary" style={{ margin: "4px 0 0", fontSize: 12.5 }}>
          按需选择任意底层技能或子工作流，查看哪些工作流直接或间接引用了它，便于在升级或停用前评估影响范围。
        </p>
      </div>

      <div className="ag-row" style={{ maxWidth: 460 }}>
        <StudioSelect
          aria-label="选择技能查看引用影响"
          mono
          value={impactTargetId}
          onValueChange={(next) => onChangeTargetId(next as AssetId | "")}
          options={[
            { value: "", label: "（请选择技能查看引用方）" },
            ...allAssets.map((asset) => ({
              value: asset.assetId,
              label: `${asset.skillName}（${ASSET_KIND_LABELS[asset.kind]}）`,
            })),
          ]}
        />
      </div>

      {impactReport ? (
        <div className="ag-grid-2">
          <div className="ag-subcard">
            <strong>直接引用它的工作流（{impactReport.directReferrers.length} 项）</strong>
            {impactReport.directReferrers.length === 0 ? (
              <p className="ag-muted" style={{ margin: "6px 0 0", fontSize: 12.5 }}>
                暂无工作流直接引用该技能。
              </p>
            ) : (
              <div className="ag-stack-sm" style={{ marginTop: 6 }}>
                {impactReport.directReferrers.map((item) => (
                  <div
                    key={`${item.workflowAssetId}:${item.slotKey}`}
                    className="ag-secondary ag-mono"
                    style={{ fontSize: 12.5 }}
                  >
                    {item.workflowSkillName}
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="ag-subcard">
            <strong>间接引用它的工作流（{impactReport.indirectReferrers.length} 项）</strong>
            {impactReport.indirectReferrers.length === 0 ? (
              <p className="ag-muted" style={{ margin: "6px 0 0", fontSize: 12.5 }}>
                暂无上层工作流间接引用该技能。
              </p>
            ) : (
              <div className="ag-stack-sm" style={{ marginTop: 6 }}>
                {impactReport.indirectReferrers.map((item) => (
                  <div
                    key={`${item.workflowAssetId}:${item.slotKey}:${item.viaWorkflowSkillName ?? ""}`}
                    className="ag-secondary ag-mono"
                    style={{ fontSize: 12.5 }}
                  >
                    {item.workflowSkillName}（经由 {item.viaWorkflowSkillName ?? "子工作流"}）
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      ) : (
        <p className="ag-muted" style={{ margin: 0, fontSize: 12.5 }}>
          从上方下拉列表中选择一项技能后，将在此展示直接与间接引用它的工作流。
        </p>
      )}
    </section>
  );
}
