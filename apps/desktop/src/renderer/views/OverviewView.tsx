import type {
  AssetId,
  AssetKind,
  AssetManifestEntry,
  HostEnablementEvaluation,
  HostOwnership,
  PersonalMetadata,
  RegisteredLibrary,
  ReviewRecord,
  StudioHostId,
  VerifiedInvocationState,
} from "@skill-studio/shared";
import { type FormEvent, type ReactElement, useCallback, useEffect, useRef, useState } from "react";

export interface EnrichedAssetViewItem {
  readonly asset: AssetManifestEntry;
  readonly personalMeta: PersonalMetadata;
  readonly reviewRecord: ReviewRecord;
}

export interface ReviewQueueViewItem {
  readonly assetId: AssetId;
  readonly skillName: string;
  readonly kind: AssetKind;
  readonly zhName?: string;
  readonly category?: string;
  readonly collectedAt: string;
  readonly lastViewedAt: string | null;
  readonly lastUpdatedAt: string | null;
  readonly lastReviewedAt: string | null;
  readonly verifiedInvocationState: VerifiedInvocationState;
  readonly lastVerifiedInvokedAt: string | null;
  readonly daysSinceLastActivity: number;
  readonly reviewReasons: string[];
}

export interface ScanHostsResponse {
  readonly activeLibraryId: string | null;
  readonly evaluations: HostEnablementEvaluation[];
  readonly summary: {
    readonly total: number;
    readonly scannedDirectories: number;
    readonly byOwnership: Readonly<Record<HostOwnership, number>>;
    readonly shadowedCount: number;
  };
}

export const OWNERSHIP_LABELS: Readonly<Record<HostOwnership, string>> = {
  "managed-active-library": "当前活动库受管",
  "managed-other-library": "其他已登记库受管",
  "external-symlink": "外部软链接（未接管）",
  "external-directory": "外部实体目录（未接管）",
  "stale-managed-symlink": "失效受管软链接",
  "broken-external-symlink": "失效外部软链接",
};

export const HOST_DISPLAY_NAMES: Readonly<Record<StudioHostId, string>> = {
  codex: "OpenAI Codex",
  claude: "Anthropic Claude Code",
  antigravity: "Google Antigravity",
  agents: "Shared Agents",
};

export interface OverviewViewProps {
  readonly activeLibrary: RegisteredLibrary | null;
  readonly onLibraryChanged: () => Promise<void>;
  readonly onOpenAssetInLibrary: (assetId: AssetId) => void;
}

function formatHostLoadState(ev: HostEnablementEvaluation): string {
  if (ev.hostLoadState === "shadowed") {
    return `同名遮蔽 (被 ${ev.shadowedByHostId ?? "高优先级目录"} 遮蔽)`;
  }
  if (ev.hostLoadState === "verified-loaded") {
    return "已核实加载";
  }
  return "未知";
}

export function OverviewView(props: OverviewViewProps): ReactElement {
  const { activeLibrary, onLibraryChanged, onOpenAssetInLibrary } = props;

  const [onboardingMode, setOnboardingMode] = useState<"init" | "open">("init");
  const [libraryDirInput, setLibraryDirInput] = useState("");
  const [libraryNameInput, setLibraryNameInput] = useState("");
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const [allAssets, setAllAssets] = useState<EnrichedAssetViewItem[]>([]);
  const [reviewQueue, setReviewQueue] = useState<ReviewQueueViewItem[]>([]);
  const [scanResult, setScanResult] = useState<ScanHostsResponse | null>(null);
  const [doctorIssuesCount, setDoctorIssuesCount] = useState<number | null>(null);
  const [pendingUpdateAlertsCount, setPendingUpdateAlertsCount] = useState(0);
  const dashboardReqSeqRef = useRef(0);

  const loadDashboardData = useCallback(async () => {
    const reqSeq = ++dashboardReqSeqRef.current;
    const [scanResp, doctorResp] = await Promise.all([
      window.skillStudio.invoke<ScanHostsResponse>("scan:hosts", {
        allTargets: true,
      }),
      window.skillStudio.invoke<{ totalIssues: number }>("doctor:run", {
        allTargets: true,
      }),
    ]);
    if (reqSeq !== dashboardReqSeqRef.current) {
      return;
    }
    if (scanResp.ok && scanResp.data) {
      setScanResult(scanResp.data);
    }
    if (doctorResp.ok && doctorResp.data) {
      setDoctorIssuesCount(doctorResp.data.totalIssues);
    }

    if (!activeLibrary) {
      setAllAssets([]);
      setReviewQueue([]);
      setPendingUpdateAlertsCount(0);
      return;
    }

    const [assetsResp, reviewResp, updatesResp] = await Promise.all([
      window.skillStudio.invoke<EnrichedAssetViewItem[]>("asset:list", {
        includeArchived: true,
      }),
      window.skillStudio.invoke<ReviewQueueViewItem[]>("asset:listReviewQueue", {}),
      window.skillStudio.invoke<{ results: Array<{ shouldAlert: boolean }> }>("update:check", {
        cachedOnly: true,
      }),
    ]);
    if (reqSeq !== dashboardReqSeqRef.current) {
      return;
    }

    if (assetsResp.ok && assetsResp.data) {
      setAllAssets(assetsResp.data);
    }
    if (reviewResp.ok && reviewResp.data) {
      setReviewQueue(reviewResp.data);
    }
    if (updatesResp.ok && updatesResp.data) {
      setPendingUpdateAlertsCount(updatesResp.data.results.filter((r) => r.shouldAlert).length);
    }
  }, [activeLibrary]);

  useEffect(() => {
    void loadDashboardData();
  }, [loadDashboardData]);

  async function handlePickDirectory(): Promise<void> {
    const resp = await window.skillStudio.invoke<{
      canceled: boolean;
      directoryPath: string | null;
    }>("dialog:pickDirectory", { title: "选择个人 Skill 资产库目录" });
    if (resp.ok && resp.data && !resp.data.canceled && resp.data.directoryPath) {
      setLibraryDirInput(resp.data.directoryPath);
    }
  }

  async function handleOnboardingSubmit(event: FormEvent): Promise<void> {
    event.preventDefault();
    setErrorMessage(null);
    setStatusMessage(null);
    const trimmedDir = libraryDirInput.trim();
    if (!trimmedDir) {
      setErrorMessage("请输入或选择本地资产库目录路径");
      return;
    }

    setBusy(true);
    try {
      if (onboardingMode === "init") {
        const resp = await window.skillStudio.invoke<{ library: RegisteredLibrary }>(
          "library:init",
          {
            dir: trimmedDir,
            ...(libraryNameInput.trim() ? { name: libraryNameInput.trim() } : {}),
            activate: true,
          },
        );
        if (!resp.ok) {
          setErrorMessage(resp.error?.message ?? "创建资产库失败");
          return;
        }
        setStatusMessage(`已创建并激活资产库：${resp.data?.library.displayName ?? trimmedDir}`);
      } else {
        const resp = await window.skillStudio.invoke<RegisteredLibrary>("library:open", {
          dir: trimmedDir,
          activate: true,
        });
        if (!resp.ok) {
          setErrorMessage(resp.error?.message ?? "关联资产库失败");
          return;
        }
        setStatusMessage(`已关联并打开资产库：${resp.data?.displayName ?? trimmedDir}`);
      }

      setLibraryDirInput("");
      setLibraryNameInput("");
      await onLibraryChanged();
      await loadDashboardData();
    } finally {
      setBusy(false);
    }
  }

  async function handleRunHostScan(): Promise<void> {
    setErrorMessage(null);
    setBusy(true);
    try {
      const [resp, doctorResp] = await Promise.all([
        window.skillStudio.invoke<ScanHostsResponse>("scan:hosts", {
          allTargets: true,
        }),
        window.skillStudio.invoke<{ totalIssues: number }>("doctor:run", {
          allTargets: true,
        }),
      ]);
      if (!resp.ok || !resp.data) {
        setErrorMessage(resp.error?.message ?? "宿主扫描失败");
        return;
      }
      setScanResult(resp.data);
      if (doctorResp.ok && doctorResp.data) {
        setDoctorIssuesCount(doctorResp.data.totalIssues);
      }
      setStatusMessage(`只读扫描完成：共发现 ${resp.data.summary.total} 项宿主安装（零文件改动）`);
    } finally {
      setBusy(false);
    }
  }

  async function handleMarkReviewed(assetId: AssetId): Promise<void> {
    setErrorMessage(null);
    const resp = await window.skillStudio.invoke("asset:markReviewed", { assetId });
    if (!resp.ok) {
      setErrorMessage(resp.error?.message ?? "标记已复核失败");
      return;
    }
    setStatusMessage("已标记该资产完成定期复核");
    await loadDashboardData();
  }

  const activeUnarchived = allAssets.filter((item) => !item.personalMeta.isArchived);
  const archivedCount = allAssets.filter((item) => item.personalMeta.isArchived).length;
  const nativeCount = activeUnarchived.filter((item) => item.asset.kind === "native").length;
  const adaptedCount = activeUnarchived.filter((item) => item.asset.kind === "adapted").length;
  const externalManagedCount = activeUnarchived.filter(
    (item) => item.asset.kind === "external",
  ).length;
  const compositeCount = activeUnarchived.filter((item) => item.asset.kind === "composite").length;

  const healthIssueCount =
    doctorIssuesCount ??
    (scanResult
      ? scanResult.summary.byOwnership["stale-managed-symlink"] +
        scanResult.summary.byOwnership["broken-external-symlink"] +
        scanResult.summary.shadowedCount
      : 0);

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>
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

      {!activeLibrary ? (
        <section
          aria-label="首次启动资产库引导"
          style={{
            backgroundColor: "#ffffff",
            border: "1px solid #e2e8f0",
            borderRadius: 10,
            padding: 20,
          }}
        >
          <h2 style={{ margin: "0 0 8px", fontSize: 18 }}>
            欢迎使用 Skill Studio — 创建或关联本地个人资产库
          </h2>
          <p style={{ margin: "0 0 16px", color: "#475569", fontSize: 14 }}>
            支持任意本地普通目录（无需预先初始化 Git 或登录任何云端账号），所有核心能力离线可用。
          </p>

          <div style={{ display: "flex", gap: 8, marginBottom: 16 }}>
            <button
              type="button"
              onClick={() => setOnboardingMode("init")}
              style={{
                padding: "6px 12px",
                borderRadius: 6,
                border: "1px solid #cbd5e1",
                backgroundColor: onboardingMode === "init" ? "#1d4ed8" : "#ffffff",
                color: onboardingMode === "init" ? "#ffffff" : "#334155",
                cursor: "pointer",
              }}
            >
              创建全新资产库
            </button>
            <button
              type="button"
              onClick={() => setOnboardingMode("open")}
              style={{
                padding: "6px 12px",
                borderRadius: 6,
                border: "1px solid #cbd5e1",
                backgroundColor: onboardingMode === "open" ? "#1d4ed8" : "#ffffff",
                color: onboardingMode === "open" ? "#ffffff" : "#334155",
                cursor: "pointer",
              }}
            >
              关联已有资产库
            </button>
          </div>

          <form
            onSubmit={(e) => void handleOnboardingSubmit(e)}
            style={{ display: "flex", flexDirection: "column", gap: 12, maxWidth: 620 }}
          >
            <label style={{ display: "flex", flexDirection: "column", gap: 4, fontSize: 14 }}>
              <span>资产库目录路径</span>
              <div style={{ display: "flex", gap: 8 }}>
                <input
                  aria-label="资产库目录路径"
                  type="text"
                  value={libraryDirInput}
                  onChange={(e) => setLibraryDirInput(e.target.value)}
                  placeholder="/path/to/my-skill-library"
                  style={{
                    flex: 1,
                    padding: "8px 10px",
                    borderRadius: 6,
                    border: "1px solid #cbd5e1",
                  }}
                />
                <button
                  type="button"
                  onClick={() => void handlePickDirectory()}
                  style={{
                    padding: "8px 12px",
                    borderRadius: 6,
                    border: "1px solid #cbd5e1",
                    backgroundColor: "#f8fafc",
                    cursor: "pointer",
                  }}
                >
                  选择目录...
                </button>
              </div>
            </label>

            {onboardingMode === "init" ? (
              <label style={{ display: "flex", flexDirection: "column", gap: 4, fontSize: 14 }}>
                <span>资产库名称（可选）</span>
                <input
                  aria-label="资产库名称"
                  type="text"
                  value={libraryNameInput}
                  onChange={(e) => setLibraryNameInput(e.target.value)}
                  placeholder="例如：我的主力个人技能库"
                  style={{
                    padding: "8px 10px",
                    borderRadius: 6,
                    border: "1px solid #cbd5e1",
                  }}
                />
              </label>
            ) : null}

            <div>
              <button
                type="submit"
                disabled={busy}
                style={{
                  padding: "8px 16px",
                  borderRadius: 6,
                  border: "none",
                  backgroundColor: "#1d4ed8",
                  color: "#ffffff",
                  fontWeight: 600,
                  cursor: "pointer",
                }}
              >
                {onboardingMode === "init" ? "创建并激活资产库" : "关联并打开资产库"}
              </button>
            </div>
          </form>
        </section>
      ) : (
        <section
          aria-label="当前资产库统计概览"
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(210px, 1fr))",
            gap: 14,
          }}
        >
          <div
            style={{
              backgroundColor: "#ffffff",
              border: "1px solid #e2e8f0",
              borderRadius: 10,
              padding: 16,
            }}
          >
            <div style={{ fontSize: 13, color: "#64748b" }}>当前活动资产库</div>
            <div style={{ fontSize: 18, fontWeight: 700, marginTop: 4 }}>
              {activeLibrary.displayName}
            </div>
            <div style={{ fontSize: 12, color: "#475569", marginTop: 6 }}>
              {activeLibrary.isGitRepo ? "已关联 Git 仓库" : "非 Git 普通目录（本地功能完整可用）"}
            </div>
            <div
              style={{
                fontSize: 11,
                color: "#64748b",
                marginTop: 4,
                wordBreak: "break-all",
              }}
            >
              {activeLibrary.rootPath}
            </div>
          </div>

          <div
            style={{
              backgroundColor: "#ffffff",
              border: "1px solid #e2e8f0",
              borderRadius: 10,
              padding: 16,
            }}
          >
            <div style={{ fontSize: 13, color: "#64748b" }}>受管资产分类统计</div>
            <div style={{ fontSize: 22, fontWeight: 700, marginTop: 4 }}>
              {activeUnarchived.length} 项日常维护
            </div>
            <div style={{ fontSize: 12, color: "#475569", marginTop: 6 }}>
              自研 {nativeCount} · 改编 {adaptedCount} · 第三方 {externalManagedCount} · 工作流{" "}
              {compositeCount} · 已归档 {archivedCount}
            </div>
          </div>

          <div
            style={{
              backgroundColor: "#ffffff",
              border: "1px solid #e2e8f0",
              borderRadius: 10,
              padding: 16,
            }}
          >
            <div style={{ fontSize: 13, color: "#64748b" }}>健康提醒与待更新</div>
            <div style={{ fontSize: 22, fontWeight: 700, marginTop: 4 }}>
              {healthIssueCount} 项健康异常
            </div>
            <div style={{ fontSize: 12, color: "#475569", marginTop: 6 }}>
              待处理更新提醒 {pendingUpdateAlertsCount} · 待定期回顾 {reviewQueue.length}
            </div>
          </div>
        </section>
      )}

      {/* Host Read-Only Discovery Section */}
      <section
        aria-label="本机多宿主只读扫描面板"
        style={{
          backgroundColor: "#ffffff",
          border: "1px solid #e2e8f0",
          borderRadius: 10,
          padding: 20,
        }}
      >
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            marginBottom: 12,
          }}
        >
          <div>
            <h2 style={{ margin: 0, fontSize: 17 }}>全机宿主安装归属扫描（纯只读）</h2>
            <div style={{ fontSize: 12, color: "#64748b", marginTop: 2 }}>
              现场核验 OpenAI Codex、Anthropic Claude Code、Google Antigravity
              与共享目录，不修改任何现有文件
            </div>
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={() => void handleRunHostScan()}
            style={{
              padding: "8px 14px",
              borderRadius: 6,
              border: "1px solid #1d4ed8",
              backgroundColor: "#eff6ff",
              color: "#1d4ed8",
              fontWeight: 600,
              cursor: "pointer",
            }}
          >
            扫描全机宿主
          </button>
        </div>

        {!scanResult || scanResult.evaluations.length === 0 ? (
          <p style={{ color: "#64748b", fontSize: 14, margin: 0 }}>
            当前受支持宿主目录中尚未检出已安装的 Skill 条目。
          </p>
        ) : (
          <table
            aria-label="宿主扫描归属结果表"
            style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}
          >
            <thead>
              <tr style={{ borderBottom: "1px solid #e2e8f0", textAlign: "left" }}>
                <th style={{ padding: "8px 6px" }}>宿主</th>
                <th style={{ padding: "8px 6px" }}>作用域</th>
                <th style={{ padding: "8px 6px" }}>Skill 名称</th>
                <th style={{ padding: "8px 6px" }}>归属状态</th>
                <th style={{ padding: "8px 6px" }}>宿主加载状态</th>
              </tr>
            </thead>
            <tbody>
              {scanResult.evaluations.map((ev) => (
                <tr key={ev.installPath} style={{ borderBottom: "1px solid #f1f5f9" }}>
                  <td style={{ padding: "8px 6px" }}>{HOST_DISPLAY_NAMES[ev.hostId]}</td>
                  <td style={{ padding: "8px 6px" }}>{ev.scope === "global" ? "全局" : "项目"}</td>
                  <td style={{ padding: "8px 6px", fontWeight: 600 }}>{ev.skillName}</td>
                  <td style={{ padding: "8px 6px" }}>{OWNERSHIP_LABELS[ev.ownership]}</td>
                  <td style={{ padding: "8px 6px" }}>{formatHostLoadState(ev)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      {/* Periodic Review Checklist Card */}
      {activeLibrary ? (
        <section
          aria-label="定期回顾清单"
          style={{
            backgroundColor: "#ffffff",
            border: "1px solid #e2e8f0",
            borderRadius: 10,
            padding: 20,
          }}
        >
          <h2 style={{ margin: "0 0 6px", fontSize: 17 }}>
            定期回顾清单（{reviewQueue.length} 项待复核）
          </h2>
          <p style={{ margin: "0 0 14px", fontSize: 12, color: "#64748b" }}>
            区分收藏、查看、版本更新与人工复核记录；无宿主可靠证据时调用状态如实标记为“未知”。
          </p>

          {reviewQueue.length === 0 ? (
            <p style={{ margin: 0, fontSize: 14, color: "#475569" }}>
              当前没有超过阈值待复核的资产。
            </p>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
              {reviewQueue.map((item) => (
                <div
                  key={item.assetId}
                  style={{
                    border: "1px solid #e2e8f0",
                    borderRadius: 8,
                    padding: "12px 14px",
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    gap: 12,
                  }}
                >
                  <div>
                    <div style={{ fontWeight: 600, fontSize: 14 }}>
                      {item.zhName ? `${item.zhName} (${item.skillName})` : item.skillName}
                    </div>
                    <div style={{ fontSize: 12, color: "#475569", marginTop: 4 }}>
                      距上次复核 {item.daysSinceLastActivity} 天 · 收藏:{" "}
                      {item.collectedAt.slice(0, 10)} · 最近查看:{" "}
                      {item.lastViewedAt ? item.lastViewedAt.slice(0, 10) : "未查看"} · 人工复核:{" "}
                      {item.lastReviewedAt ? item.lastReviewedAt.slice(0, 10) : "未复核"} ·{" "}
                      <span>
                        调用记录：
                        {item.verifiedInvocationState === "unknown"
                          ? "未知（无宿主实证）"
                          : `已核实 (${item.lastVerifiedInvokedAt ?? ""})`}
                      </span>
                    </div>
                  </div>
                  <div style={{ display: "flex", gap: 8 }}>
                    <button
                      type="button"
                      onClick={() => onOpenAssetInLibrary(item.assetId)}
                      style={{
                        padding: "6px 10px",
                        borderRadius: 6,
                        border: "1px solid #cbd5e1",
                        backgroundColor: "#ffffff",
                        cursor: "pointer",
                        fontSize: 13,
                      }}
                    >
                      查看详情
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleMarkReviewed(item.assetId)}
                      style={{
                        padding: "6px 12px",
                        borderRadius: 6,
                        border: "none",
                        backgroundColor: "#1d4ed8",
                        color: "#ffffff",
                        cursor: "pointer",
                        fontSize: 13,
                      }}
                    >
                      标记已复核
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      ) : null}
    </div>
  );
}
