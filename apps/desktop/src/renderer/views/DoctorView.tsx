import {
  DOCTOR_ISSUE_CATEGORIES,
  type DoctorIssueCategory,
  type DoctorIssueItem,
  type RegisteredLibrary,
} from "@skill-studio/shared";
import { type ReactElement, useCallback, useEffect, useState } from "react";
import { ExternalInstallationsPanel } from "../components/ExternalAdoptModal";

interface HealthDiagnosticReportView {
  readonly activeLibraryId: string | null;
  readonly checkedAt: string;
  readonly readOnly: true;
  readonly totalIssues: number;
  readonly byCategory: Readonly<Record<DoctorIssueCategory, DoctorIssueItem[]>>;
  readonly issues: DoctorIssueItem[];
  readonly externalInstallationsCount: number;
}

const CATEGORY_METADATA: Readonly<
  Record<DoctorIssueCategory, { title: string; subtitle: string }>
> = {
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
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      <div
        role="note"
        aria-label="健康检查只读安全声明"
        style={{
          backgroundColor: "#eff6ff",
          border: "1px solid #bfdbfe",
          borderRadius: 10,
          padding: "12px 16px",
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          gap: 12,
        }}
      >
        <div style={{ fontSize: 13, color: "#1e3a8a" }}>
          <strong>默认只读诊断模式：</strong>
          巡检全程零文件修改，对归属不明或未接管的外部对象绝不执行自动清理。
          {report ? `（共检出 ${report.totalIssues} 项异常）` : ""}
        </div>
        <button
          type="button"
          onClick={() => void loadDoctor()}
          style={{
            padding: "6px 12px",
            borderRadius: 6,
            border: "1px solid #93c5fd",
            backgroundColor: "#ffffff",
            cursor: "pointer",
            fontSize: 13,
          }}
        >
          重新运行健康检查
        </button>
      </div>

      {error ? (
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
          {error}
        </div>
      ) : null}

      {report ? (
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(380px, 1fr))",
            gap: 14,
          }}
        >
          {DOCTOR_ISSUE_CATEGORIES.map((category) => {
            const meta = CATEGORY_METADATA[category];
            const items = report.byCategory[category] ?? [];
            return (
              <section
                key={category}
                aria-label={meta.title}
                style={{
                  backgroundColor: "#ffffff",
                  border: "1px solid #e2e8f0",
                  borderRadius: 10,
                  padding: 16,
                  display: "flex",
                  flexDirection: "column",
                  gap: 8,
                }}
              >
                <div style={{ display: "flex", justifyContent: "space-between", gap: 8 }}>
                  <h2 style={{ margin: 0, fontSize: 15 }}>{meta.title}</h2>
                  <span
                    style={{
                      padding: "2px 8px",
                      borderRadius: 999,
                      fontSize: 12,
                      fontWeight: 600,
                      backgroundColor: items.length > 0 ? "#fef2f2" : "#f0fdf4",
                      color: items.length > 0 ? "#b91c1c" : "#15803d",
                    }}
                  >
                    {items.length} 项
                  </span>
                </div>
                <div style={{ fontSize: 12, color: "#64748b" }}>{meta.subtitle}</div>

                {items.length === 0 ? (
                  <div style={{ fontSize: 13, color: "#15803d" }}>未发现此类异常</div>
                ) : (
                  <ul style={{ margin: "4px 0 0", paddingLeft: 18, fontSize: 13 }}>
                    {items.map((issue) => (
                      <li key={issue.issueId} style={{ marginBottom: 8 }}>
                        <div>
                          <strong>{issue.skillName}</strong>：{issue.summary}
                        </div>
                        <div style={{ fontSize: 12, color: "#475569", marginTop: 2 }}>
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
