import {
  DOCTOR_ISSUE_CATEGORIES,
  type DoctorIssueCategory,
  type DoctorIssueItem,
  type RegisteredLibrary,
} from "@skill-studio/shared";
import { type ReactElement, useCallback, useEffect, useState } from "react";
import { ExternalInstallationsPanel } from "../components/ExternalAdoptModal";
import { StatusBadge, StudioIcon } from "../components/StudioIcons";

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
    subtitle: "指向受管存储或已登记资产库的目标已丢失的悬空软链接",
  },
  "broken-external-symlink": {
    title: "2. 失效外部链接",
    subtitle: "未接管外部工具遗留的悬空软链接（严禁自动删除）",
  },
  "external-directory-symlink-conflict": {
    title: "3. 外部实体目录与链接冲突",
    subtitle: "同一 Skill 存在未接管实体目录与受管资产或软链接的安装冲突",
  },
  "duplicate-physical-copies": {
    title: "4. 多宿主重复物理副本",
    subtitle: "多个宿主目录中存在同名独立物理拷贝，易产生内容漂移",
  },
  "host-precedence-shadowing": {
    title: "5. 已知宿主优先级同名遮蔽",
    subtitle: "高优先级全局宿主目录遮蔽共享目录中的同名 Skill",
  },
  "missing-or-conflicting-dependency": {
    title: "6. 缺失依赖与同名依赖冲突",
    subtitle: "组合工作流存在未入库依赖、多候选未显式绑定或同名争夺",
  },
  "skill-security-or-integrity-risk": {
    title: "7. 技能安全与完整性风险",
    subtitle: "受管或外部技能存在安全审计风险、摘要漂移或边界异常",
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
      setError(resp.error?.message ?? "运行环境健康检查失败");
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
            <strong>默认只读诊断模式：</strong>
            巡检全程零文件修改，对归属不明或未接管的外部对象绝不执行自动清理。
            {report ? `（共检出 ${report.totalIssues} 项异常）` : ""}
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
              subtitle: "环境健康诊断分类",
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
                  <div style={{ fontSize: 12.5, color: "var(--ag-success)" }}>未发现此类异常</div>
                ) : (
                  <ul style={{ margin: "2px 0 0", paddingLeft: 18, fontSize: 12.5 }}>
                    {items.map((issue) => (
                      <li key={issue.issueId} style={{ marginBottom: 8 }}>
                        <div>
                          <strong className="ag-mono">{issue.skillName}</strong>：{issue.summary}
                        </div>
                        <div className="ag-secondary" style={{ fontSize: 12, marginTop: 2 }}>
                          建议处置：{issue.remediationHint}
                        </div>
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
