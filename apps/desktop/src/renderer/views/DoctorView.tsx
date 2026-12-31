import {
  DOCTOR_ISSUE_CATEGORIES,
  type DoctorIssueCategory,
  type DoctorIssueItem,
  type RegisteredLibrary,
} from "@skill-studio/shared";
import { type ReactElement, useCallback, useEffect, useState } from "react";
import { ExternalInstallationsPanel } from "../components/ExternalAdoptModal";
import { StatusBadge, StudioIcon } from "../components/StudioIcons";
import { TechnicalDetailsDisclosure } from "../components/TechnicalDetailsDisclosure";

interface HealthDiagnosticReportView {
  readonly activeLibraryId: string | null;
  readonly checkedAt: string;
  readonly readOnly: true;
  readonly totalIssues: number;
  readonly byCategory: Readonly<Record<DoctorIssueCategory, DoctorIssueItem[]>>;
  readonly issues: DoctorIssueItem[];
  readonly externalInstallationsCount: number;
}

const CATEGORY_METADATA: Readonly<Partial<Record<string, { title: string; subtitle: string }>>> = {
  "stale-managed-symlink": {
    title: "1. 失效受管链接",
    subtitle: "技能库里对应技能已被移除或移动，遗留在工具目录中的失效快捷连接",
  },
  "broken-external-symlink": {
    title: "2. 失效外部链接",
    subtitle: "其他工具早期留下的原文件已丢失快捷连接（默认绝不自动删除）",
  },
  "external-directory-symlink-conflict": {
    title: "3. 原有文件夹与技能库同名冲突",
    subtitle: "工具目录里已有同名实体文件夹，会阻挡技能库版本正常开启",
  },
  "duplicate-physical-copies": {
    title: "4. 多个工具重复拷贝",
    subtitle: "不同工具目录里各放了一份同名文件夹副本，改了一处另一处容易漏改",
  },
  "host-precedence-shadowing": {
    title: "5. AI 工具优先级同名遮蔽",
    subtitle: "工具专属目录与共用目录同时存在同名技能，高优先级版本遮住了另一个版本",
  },
  "missing-or-conflicting-dependency": {
    title: "6. 工作流缺少子技能或同名待选",
    subtitle: "组合工作流引用了尚未加入技能库的子技能，或存在多个同名版本需指定",
  },
  "skill-security-or-integrity-risk": {
    title: "7. 技能内容安全与完整性提醒",
    subtitle: "技能内包含已标记的高风险脚本/密钥线索，或文件内容被外部意外改动",
  },
};

export interface DoctorViewProps {
  readonly activeLibrary: RegisteredLibrary | null;
  readonly onDataMutated: () => Promise<void>;
}

export function DoctorView(props: DoctorViewProps): ReactElement {
  const { onDataMutated } = props;
  const [report, setReport] = useState<HealthDiagnosticReportView | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadDoctor = useCallback(async () => {
    setError(null);
    const resp = await window.skillStudio.invoke<HealthDiagnosticReportView>("doctor:run", {
      allTargets: true,
    });
    if (resp.ok && resp.data) {
      setReport(resp.data);
    } else {
      setError(resp.error?.message ?? "运行健康检查失败");
    }
  }, []);

  useEffect(() => {
    void loadDoctor();
  }, [loadDoctor]);

  async function handleExternalMutated(): Promise<void> {
    await loadDoctor();
    await onDataMutated();
  }

  return (
    <div className="ag-stack">
      <div role="note" aria-label="健康检查只读安全声明" className="ag-banner ag-banner--info">
        <div className="ag-row" style={{ gap: 10 }}>
          <StudioIcon name="shield" size={16} />
          <span>
            <strong>安全只读检查：</strong>
            全程只帮您排查问题、不会自动删改任何文件；对于电脑里原有的外部技能也绝不擅自清理。
            {report ? `（共发现 ${report.totalIssues} 项待留意提醒）` : ""}
          </span>
        </div>
        <button type="button" onClick={() => void loadDoctor()} className="ag-btn ag-btn--sm">
          <StudioIcon name="refresh" size={13} />
          <span>重新运行健康检查</span>
        </button>
      </div>

      {error ? (
        <div role="alert" className="ag-banner ag-banner--danger">
          <span>{error}</span>
        </div>
      ) : null}

      {report ? (
        <div className="ag-grid-auto">
          {DOCTOR_ISSUE_CATEGORIES.map((category, idx) => {
            const meta = CATEGORY_METADATA[category] ?? {
              title: `${idx + 1}. ${category}`,
              subtitle: "环境健康检查项",
            };
            const items = report.byCategory[category] ?? [];
            return (
              <section key={category} aria-label={meta.title} className="ag-card">
                <div className="ag-row-between">
                  <h2 className="ag-section-title">{meta.title}</h2>
                  <StatusBadge tone={items.length > 0 ? "danger" : "success"}>
                    {items.length} 项
                  </StatusBadge>
                </div>
                <div className="ag-muted">{meta.subtitle}</div>

                {items.length === 0 ? (
                  <div style={{ fontSize: 12.5, color: "var(--ag-success)" }}>一切正常</div>
                ) : (
                  <ul style={{ margin: "2px 0 0", paddingLeft: 18, fontSize: 12.5 }}>
                    {items.map((issue) => (
                      <li key={issue.issueId} style={{ marginBottom: 10 }}>
                        <div>
                          <strong className="ag-mono">{issue.skillName}</strong>：{issue.summary}
                        </div>
                        <div className="ag-secondary" style={{ fontSize: 12, marginTop: 2 }}>
                          处理建议：{issue.remediationHint}
                        </div>
                        {issue.affectedPaths.length > 0 || issue.assetId ? (
                          <div style={{ marginTop: 4 }}>
                            <TechnicalDetailsDisclosure
                              items={[
                                ...issue.affectedPaths.map((p, pIdx) => ({
                                  label: `涉及位置 ${pIdx + 1}`,
                                  value: p,
                                })),
                                ...(issue.assetId
                                  ? [{ label: "关联技能编号", value: issue.assetId }]
                                  : []),
                              ]}
                            />
                          </div>
                        ) : null}
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            );
          })}
        </div>
      ) : null}

      <ExternalInstallationsPanel onDataMutated={handleExternalMutated} />
    </div>
  );
}
