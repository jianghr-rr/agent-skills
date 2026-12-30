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
import { type SemanticBadgeTone, StatusBadge, StudioIcon } from "../components/StudioIcons";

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

export const OWNERSHIP_TONES: Readonly<Record<HostOwnership, SemanticBadgeTone>> = {
  "managed-active-library": "primary",
  "managed-other-library": "accent",
  "external-symlink": "warning",
  "external-directory": "warning",
  "stale-managed-symlink": "danger",
  "broken-external-symlink": "danger",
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

function formatHostLoadState(ev: HostEnablementEvaluation): {
  label: string;
  tone: SemanticBadgeTone;
} {
  if (ev.hostLoadState === "shadowed") {
    return {
      label: `同名遮蔽 (被 ${ev.shadowedByHostId ?? "高优先级目录"} 遮蔽)`,
      tone: "warning",
    };
  }
  if (ev.hostLoadState === "verified-loaded") {
    return { label: "已核实加载", tone: "success" };
  }
  return { label: "未知", tone: "neutral" };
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
    <div className="ag-stack">
      {errorMessage ? (
        <div role="alert" className="ag-banner ag-banner--danger">
          <span>{errorMessage}</span>
        </div>
      ) : null}

      {statusMessage ? (
        <output className="ag-banner ag-banner--success">{statusMessage}</output>
      ) : null}

      {!activeLibrary ? (
        <section aria-label="首次启动资产库引导" className="ag-card ag-card--accent">
          <div>
            <h2 className="ag-section-title" style={{ fontSize: 17 }}>
              欢迎使用 Skill Studio — 创建或关联本地个人资产库
            </h2>
            <p className="ag-section-subtitle">
              支持任意本地普通目录（无需预先初始化 Git 或登录任何云端账号），所有核心能力离线可用。
            </p>
          </div>

          <div className="ag-tabs">
            <button
              type="button"
              onClick={() => setOnboardingMode("init")}
              className={`ag-tab${onboardingMode === "init" ? " ag-tab--active" : ""}`}
            >
              创建全新资产库
            </button>
            <button
              type="button"
              onClick={() => setOnboardingMode("open")}
              className={`ag-tab${onboardingMode === "open" ? " ag-tab--active" : ""}`}
            >
              关联已有资产库
            </button>
          </div>

          <form
            onSubmit={(e) => void handleOnboardingSubmit(e)}
            className="ag-stack-sm"
            style={{ maxWidth: 640 }}
          >
            <label className="ag-field">
              <span className="ag-field__label">资产库目录路径</span>
              <div className="ag-row">
                <input
                  aria-label="资产库目录路径"
                  type="text"
                  value={libraryDirInput}
                  onChange={(e) => setLibraryDirInput(e.target.value)}
                  placeholder="/path/to/my-skill-library"
                  className="ag-input ag-mono"
                  style={{ flex: 1 }}
                />
                <button type="button" onClick={() => void handlePickDirectory()} className="ag-btn">
                  <StudioIcon name="folder" size={14} />
                  <span>选择目录...</span>
                </button>
              </div>
            </label>

            {onboardingMode === "init" ? (
              <label className="ag-field">
                <span className="ag-field__label">资产库名称（可选）</span>
                <input
                  aria-label="资产库名称"
                  type="text"
                  value={libraryNameInput}
                  onChange={(e) => setLibraryNameInput(e.target.value)}
                  placeholder="例如：我的主力个人技能库"
                  className="ag-input"
                />
              </label>
            ) : null}

            <div style={{ paddingTop: 4 }}>
              <button type="submit" disabled={busy} className="ag-btn ag-btn--primary">
                {onboardingMode === "init" ? "创建并激活资产库" : "关联并打开资产库"}
              </button>
            </div>
          </form>
        </section>
      ) : (
        <section aria-label="当前资产库统计概览" className="ag-metric-grid">
          <div className="ag-metric-card">
            <div className="ag-row-between">
              <span className="ag-metric-label">当前活动资产库</span>
              <StatusBadge tone={activeLibrary.isGitRepo ? "primary" : "neutral"}>
                {activeLibrary.isGitRepo
                  ? "已关联 Git 仓库"
                  : "非 Git 普通目录（本地功能完整可用）"}
              </StatusBadge>
            </div>
            <div className="ag-metric-value" style={{ fontSize: 18 }}>
              {activeLibrary.displayName}
            </div>
            <div className="ag-muted ag-mono ag-break-all">{activeLibrary.rootPath}</div>
          </div>

          <div className="ag-metric-card">
            <span className="ag-metric-label">受管资产分类统计</span>
            <div className="ag-metric-value">{activeUnarchived.length} 项日常维护</div>
            <div className="ag-metric-meta">
              <span>
                自研 {nativeCount} · 改编 {adaptedCount} · 第三方 {externalManagedCount} · 工作流{" "}
                {compositeCount} · 已归档 {archivedCount}
              </span>
            </div>
          </div>

          <div className="ag-metric-card">
            <div className="ag-row-between">
              <span className="ag-metric-label">健康提醒与待更新</span>
              <StatusBadge tone={healthIssueCount > 0 ? "danger" : "success"}>
                {healthIssueCount > 0 ? "需关注" : "环境正常"}
              </StatusBadge>
            </div>
            <div className="ag-metric-value">{healthIssueCount} 项健康异常</div>
            <div className="ag-metric-meta">
              <span>
                待处理更新提醒 {pendingUpdateAlertsCount} · 待定期回顾 {reviewQueue.length}
              </span>
            </div>
          </div>
        </section>
      )}

      <section aria-label="本机多宿主只读扫描面板" className="ag-card">
        <div className="ag-section-header">
          <div>
            <h2 className="ag-section-title">全机宿主安装归属扫描（纯只读）</h2>
            <p className="ag-section-subtitle">
              现场核验 OpenAI Codex、Anthropic Claude Code、Google Antigravity
              与共享目录，不修改任何现有文件
            </p>
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={() => void handleRunHostScan()}
            className="ag-btn ag-btn--soft"
          >
            <StudioIcon name="search" size={14} />
            <span>扫描全机宿主</span>
          </button>
        </div>

        {!scanResult || scanResult.evaluations.length === 0 ? (
          <p className="ag-muted" style={{ margin: 0 }}>
            当前受支持宿主目录中尚未检出已安装的 Skill 条目。
          </p>
        ) : (
          <div className="ag-table-wrap">
            <table aria-label="宿主扫描归属结果表" className="ag-table">
              <thead>
                <tr>
                  <th>宿主</th>
                  <th>作用域</th>
                  <th>Skill 名称</th>
                  <th>归属状态</th>
                  <th>宿主加载状态</th>
                </tr>
              </thead>
              <tbody>
                {scanResult.evaluations.map((ev) => {
                  const loadInfo = formatHostLoadState(ev);
                  return (
                    <tr key={ev.installPath}>
                      <td>{HOST_DISPLAY_NAMES[ev.hostId]}</td>
                      <td>
                        <StatusBadge tone="neutral" dot={false}>
                          {ev.scope === "global" ? "全局" : "项目"}
                        </StatusBadge>
                      </td>
                      <td>
                        <strong className="ag-mono">{ev.skillName}</strong>
                      </td>
                      <td>
                        <StatusBadge tone={OWNERSHIP_TONES[ev.ownership]}>
                          {OWNERSHIP_LABELS[ev.ownership]}
                        </StatusBadge>
                      </td>
                      <td>
                        <StatusBadge tone={loadInfo.tone}>{loadInfo.label}</StatusBadge>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {activeLibrary ? (
        <section aria-label="定期回顾清单" className="ag-card">
          <div>
            <h2 className="ag-section-title">定期回顾清单（{reviewQueue.length} 项待复核）</h2>
            <p className="ag-section-subtitle">
              区分收藏、查看、版本更新与人工复核记录；无宿主可靠证据时调用状态如实标记为“未知”。
            </p>
          </div>

          {reviewQueue.length === 0 ? (
            <p className="ag-secondary" style={{ margin: 0 }}>
              当前没有超过阈值待复核的资产。
            </p>
          ) : (
            <div className="ag-stack-sm">
              {reviewQueue.map((item) => (
                <div key={item.assetId} className="ag-subcard">
                  <div className="ag-row-between">
                    <div>
                      <div style={{ fontWeight: 600, fontSize: 13.5 }}>
                        {item.zhName ? `${item.zhName} (${item.skillName})` : item.skillName}
                      </div>
                      <div className="ag-muted" style={{ marginTop: 4 }}>
                        距上次复核 {item.daysSinceLastActivity} 天 · 收藏:{" "}
                        <span className="ag-mono">{item.collectedAt.slice(0, 10)}</span> · 最近查看:{" "}
                        <span className="ag-mono">
                          {item.lastViewedAt ? item.lastViewedAt.slice(0, 10) : "未查看"}
                        </span>{" "}
                        · 人工复核:{" "}
                        <span className="ag-mono">
                          {item.lastReviewedAt ? item.lastReviewedAt.slice(0, 10) : "未复核"}
                        </span>{" "}
                        ·{" "}
                        <span>
                          调用记录：
                          {item.verifiedInvocationState === "unknown"
                            ? "未知（无宿主实证）"
                            : `已核实 (${item.lastVerifiedInvokedAt ?? ""})`}
                        </span>
                      </div>
                    </div>

                    <div className="ag-row">
                      <button
                        type="button"
                        onClick={() => onOpenAssetInLibrary(item.assetId)}
                        className="ag-btn ag-btn--sm"
                      >
                        查看详情
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleMarkReviewed(item.assetId)}
                        className="ag-btn ag-btn--primary ag-btn--sm"
                      >
                        标记已复核
                      </button>
                    </div>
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
