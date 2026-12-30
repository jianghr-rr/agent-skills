import type { AssetManifestEntry, SkillAuditReport } from "@skill-studio/shared";
import { type FormEvent, type ReactElement, useState } from "react";
import { StatusBadge } from "./StudioIcons";
import { TechnicalDetailsDisclosure } from "./TechnicalDetailsDisclosure";

interface ImportCandidateView {
  readonly skillName: string;
  readonly subPath: string;
  readonly originLocator: string;
  readonly treeSha256: string;
  readonly sameNameExistingAssetIds: string[];
  readonly audit: SkillAuditReport;
}

interface ImportPackagePlanView {
  readonly sourceKind: "zip" | "skills-lock";
  readonly sourcePath: string;
  readonly candidates: ImportCandidateView[];
  readonly canExecute: boolean;
  readonly requiresSecurityAcknowledgement: boolean;
  readonly warnings: string[];
  readonly planDigest: string;
}

export interface ShareImportModalProps {
  readonly onClose: () => void;
  readonly onImported: (assets: AssetManifestEntry[]) => Promise<void> | void;
}

/**
 * Safe `.zip` package and `skills-lock.json` manifest import modal with 3-tier audit gating
 * and 0 automatic host enablement guarantee (`FR-017`, `AC-7`).
 */
export function ShareImportModal(props: ShareImportModalProps): ReactElement {
  const { onClose, onImported } = props;

  const [sourcePath, setSourcePath] = useState("");
  const [plan, setPlan] = useState<ImportPackagePlanView | null>(null);
  const [ackRiskChecked, setAckRiskChecked] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handlePickFile(): Promise<void> {
    const resp = await window.skillStudio.invoke<{
      canceled: boolean;
      filePath: string | null;
    }>("dialog:pickFile", {
      title: "选择要导入的 .zip 技能包或 skills-lock.json 清单",
      filters: [{ name: "技能包或清单 (.zip, .json)", extensions: ["zip", "json"] }],
    });
    if (resp.ok && resp.data && !resp.data.canceled && resp.data.filePath) {
      setSourcePath(resp.data.filePath);
      setPlan(null);
      setAckRiskChecked(false);
    }
  }

  async function handlePreviewImport(event: FormEvent): Promise<void> {
    event.preventDefault();
    if (!sourcePath.trim()) {
      setError("请选择或输入 .zip 压缩包或 skills-lock.json 文件路径");
      return;
    }
    setError(null);
    setBusy(true);
    try {
      const resp = await window.skillStudio.invoke<ImportPackagePlanView>("share:planImport", {
        sourcePath: sourcePath.trim(),
        acknowledgeSecurityRisks: ackRiskChecked,
      });
      if (!resp.ok || !resp.data) {
        setError(resp.error?.message ?? "检查待导入文件失败");
        return;
      }
      setPlan(resp.data);
    } finally {
      setBusy(false);
    }
  }

  async function handleConfirmImport(): Promise<void> {
    if (!plan) return;
    setError(null);
    setBusy(true);
    try {
      const resp = await window.skillStudio.invoke<{
        imported: boolean;
        assets: AssetManifestEntry[];
      }>("share:executeImport", {
        sourcePath: plan.sourcePath,
        acknowledgeSecurityRisks: ackRiskChecked,
        planDigest: plan.planDigest,
      });
      if (!resp.ok || !resp.data) {
        setError(resp.error?.message ?? "导入技能失败");
        return;
      }
      await onImported(resp.data.assets);
    } finally {
      setBusy(false);
    }
  }

  const hasFatal = plan?.candidates.some((c) => c.audit.highestLevel === "fatal") ?? false;
  const canConfirmNow =
    plan !== null && !hasFatal && (!plan.requiresSecurityAcknowledgement || ackRiskChecked);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="导入技能包或清单"
      className="ag-modal-backdrop"
    >
      <div className="ag-modal ag-modal--lg">
        <div>
          <h3 className="ag-modal__title">导入外部 .zip 技能包或 skills-lock.json 清单</h3>
          <div className="ag-muted" style={{ marginTop: 4 }}>
            导入前会自动检查文件完整性和安全风险；导入成功后<strong>只会收进“我的技能库”</strong>
            ，不会自动在任何 AI 工具或项目里开启。
          </div>
        </div>

        <form onSubmit={(e) => void handlePreviewImport(e)} className="ag-row">
          <input
            aria-label="待导入文件路径"
            placeholder="选择本地 .zip 压缩包或 skills-lock.json 文件..."
            value={sourcePath}
            onChange={(e) => {
              setSourcePath(e.target.value);
              setPlan(null);
            }}
            className="ag-input"
            style={{ flex: 1 }}
          />
          <button type="button" onClick={() => void handlePickFile()} className="ag-btn">
            选择文件...
          </button>
          <button
            type="submit"
            disabled={busy || sourcePath.trim().length === 0}
            className="ag-btn ag-btn--primary"
          >
            先体检并预览
          </button>
        </form>

        {error ? (
          <div role="alert" className="ag-banner ag-banner--danger">
            <span>{error}</span>
          </div>
        ) : null}

        {plan ? (
          <div className="ag-stack-sm">
            <div className="ag-row-between">
              <strong>
                识别到 {plan.candidates.length} 项待导入技能（来源类型：
                {plan.sourceKind === "zip" ? ".zip 离线包" : "skills-lock 清单"}）
              </strong>
            </div>

            {plan.candidates.map((cand) => (
              <div
                key={`${cand.skillName}:${cand.subPath}`}
                className={
                  cand.audit.highestLevel === "fatal" || cand.audit.highestLevel === "security"
                    ? "ag-banner ag-banner--danger ag-banner--stack"
                    : "ag-subcard"
                }
              >
                <div className="ag-row-between" style={{ width: "100%" }}>
                  <strong>{cand.skillName}</strong>
                  <div className="ag-row">
                    {cand.sameNameExistingAssetIds.length > 0 ? (
                      <StatusBadge tone="accent">同名独立并存（不覆盖旧版）</StatusBadge>
                    ) : null}
                    <StatusBadge
                      tone={
                        cand.audit.highestLevel === "pass"
                          ? "success"
                          : cand.audit.highestLevel === "compat"
                            ? "warning"
                            : "danger"
                      }
                    >
                      {cand.audit.highestLevel === "pass"
                        ? "安全体检通过"
                        : cand.audit.highestLevel === "compat"
                          ? "可用（含兼容小提醒）"
                          : cand.audit.highestLevel === "security"
                            ? "检出安全风险"
                            : "文件损坏或越界（已拦截）"}
                    </StatusBadge>
                  </div>
                </div>

                {cand.audit.issues.length > 0 ? (
                  <ul style={{ margin: 0, paddingLeft: 18, fontSize: 12.5 }}>
                    {cand.audit.issues.map((issue) => (
                      <li key={`${issue.ruleId}:${issue.file}:${issue.line ?? 0}:${issue.message}`}>
                        <strong>{issue.title}</strong>（<code>{issue.file}</code>
                        {issue.line ? ` 第 ${issue.line} 行` : ""}）：{issue.message}
                      </li>
                    ))}
                  </ul>
                ) : null}

                <TechnicalDetailsDisclosure
                  items={[
                    { label: "来源标识", value: cand.originLocator },
                    { label: "包内路径", value: cand.subPath },
                    { label: "内容摘要", value: cand.treeSha256 },
                  ]}
                />
              </div>
            ))}

            {plan.requiresSecurityAcknowledgement ? (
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
                <span>我已知悉上述标红的安全风险，确认仅作为只读参考收进技能库（不自动开启）</span>
              </label>
            ) : null}
          </div>
        ) : null}

        <div className="ag-modal__footer">
          <button type="button" disabled={busy} onClick={onClose} className="ag-btn">
            关闭
          </button>
          {plan ? (
            <button
              type="button"
              disabled={busy || !canConfirmNow}
              onClick={() => void handleConfirmImport()}
              className={
                plan.requiresSecurityAcknowledgement
                  ? "ag-btn ag-btn--warning"
                  : "ag-btn ag-btn--primary"
              }
            >
              确认收进我的技能库
            </button>
          ) : null}
        </div>
      </div>
    </div>
  );
}
