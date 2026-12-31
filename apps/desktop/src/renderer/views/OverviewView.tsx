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
import { TechnicalDetailsDisclosure } from "../components/TechnicalDetailsDisclosure";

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
  "managed-active-library": "我的技能库管理中",
  "managed-other-library": "其他技能库管理中",
  "external-symlink": "电脑原有快捷连接（未接入管理）",
  "external-directory": "电脑原有文件夹（未接入管理）",
  "stale-managed-symlink": "原技能已移除的失效连接",
  "broken-external-symlink": "原文件已丢失的外部连接",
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

export type OverviewNavTarget =
  "overview" | "library" | "sources" | "workflows" | "updates" | "agents" | "doctor" | "settings";

export interface OverviewViewProps {
  readonly activeLibrary: RegisteredLibrary | null;
  readonly onLibraryChanged: () => Promise<void>;
  readonly onOpenAssetInLibrary: (assetId: AssetId) => void;
  readonly onNavigate?: (target: OverviewNavTarget) => void;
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
    return { label: "已确认生效", tone: "success" };
  }
  return { label: "未知", tone: "neutral" };
}

export function OverviewView(props: OverviewViewProps): ReactElement {
  const { activeLibrary, onLibraryChanged, onOpenAssetInLibrary, onNavigate } = props;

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
  const [pendingDeleteBroken, setPendingDeleteBroken] = useState<HostEnablementEvaluation[] | null>(
    null,
  );
  const [editingLibraryName, setEditingLibraryName] = useState(false);
  const [renameLibraryInput, setRenameLibraryInput] = useState("");
  const dashboardReqSeqRef = useRef(0);
  const reviewSectionRef = useRef<HTMLElement | null>(null);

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
    }>("dialog:pickDirectory", { title: "选择个人技能库文件夹" });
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
      setErrorMessage("请输入或选择本地技能库文件夹路径");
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
          setErrorMessage(resp.error?.message ?? "创建技能库失败");
          return;
        }
        setStatusMessage(`已创建并打开技能库：${resp.data?.library.displayName ?? trimmedDir}`);
      } else {
        const resp = await window.skillStudio.invoke<RegisteredLibrary>("library:open", {
          dir: trimmedDir,
          activate: true,
        });
        if (!resp.ok) {
          setErrorMessage(resp.error?.message ?? "打开已有技能库失败");
          return;
        }
        setStatusMessage(`已打开技能库：${resp.data?.displayName ?? trimmedDir}`);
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
        setErrorMessage(resp.error?.message ?? "扫描本机工具失败");
        return;
      }
      setScanResult(resp.data);
      if (doctorResp.ok && doctorResp.data) {
        setDoctorIssuesCount(doctorResp.data.totalIssues);
      }
      setStatusMessage(
        `扫描完成：共发现 ${resp.data.summary.total} 项已安装技能（未改动任何文件）`,
      );
    } finally {
      setBusy(false);
    }
  }

  async function handleInstallAssistant(): Promise<void> {
    setErrorMessage(null);
    setStatusMessage(null);
    setBusy(true);
    try {
      const resp = await window.skillStudio.invoke<{
        installed: boolean;
        updated: boolean;
        asset: AssetManifestEntry;
      }>("assistant:installToLibrary", {});
      if (!resp.ok || !resp.data) {
        setErrorMessage(resp.error?.message ?? "安装内置‘技能管家’助手失败");
        return;
      }
      setStatusMessage(
        !resp.data.updated
          ? "已将内置‘技能管家’（skill-studio-assistant）添加进当前技能库，可在详情页一键开启到您常用的 AI 工具"
          : "已更新当前技能库中的‘技能管家’（skill-studio-assistant）至最新正式版",
      );
      await onLibraryChanged();
      await loadDashboardData();
    } finally {
      setBusy(false);
    }
  }

  async function handleMarkReviewed(assetId: AssetId): Promise<void> {
    setErrorMessage(null);
    const resp = await window.skillStudio.invoke("asset:markReviewed", { assetId });
    if (!resp.ok) {
      setErrorMessage(resp.error?.message ?? "标记已整理失败");
      return;
    }
    setStatusMessage("已标记该技能完成定期回顾");
    await loadDashboardData();
  }

  async function handleStartRenameLibrary(): Promise<void> {
    if (!activeLibrary) {
      return;
    }
    setErrorMessage(null);
    setRenameLibraryInput(activeLibrary.displayName);
    setEditingLibraryName(true);
  }

  async function handleSaveRenameLibrary(event: FormEvent): Promise<void> {
    event.preventDefault();
    if (!activeLibrary) {
      return;
    }
    const trimmed = renameLibraryInput.trim();
    if (!trimmed) {
      setErrorMessage("技能库名称不能为空");
      return;
    }
    setErrorMessage(null);
    setStatusMessage(null);
    setBusy(true);
    try {
      const resp = await window.skillStudio.invoke<RegisteredLibrary>("library:rename", {
        libraryId: activeLibrary.libraryId,
        name: trimmed,
      });
      if (!resp.ok || !resp.data) {
        setErrorMessage(resp.error?.message ?? "重命名技能库失败");
        return;
      }
      setEditingLibraryName(false);
      setStatusMessage(`已将技能库重命名为：${resp.data.displayName}`);
      await onLibraryChanged();
    } finally {
      setBusy(false);
    }
  }

  async function handleConfirmRemoveBrokenSymlinks(): Promise<void> {
    if (!pendingDeleteBroken || pendingDeleteBroken.length === 0) {
      return;
    }
    setErrorMessage(null);
    setStatusMessage(null);
    setBusy(true);
    try {
      const resp = await window.skillStudio.invoke<{
        removed: Array<{ installPath: string; skillName: string }>;
        skipped: Array<{ installPath: string; reason: string }>;
      }>("external:removeBrokenSymlinks", {
        installPaths: pendingDeleteBroken.map((item) => item.installPath),
      });
      if (!resp.ok || !resp.data) {
        setErrorMessage(resp.error?.message ?? "删除失效外部连接失败");
        return;
      }
      const removedCount = resp.data.removed.length;
      const skippedCount = resp.data.skipped.length;
      setPendingDeleteBroken(null);
      await loadDashboardData();
      setStatusMessage(
        skippedCount > 0
          ? `已删除 ${removedCount} 条失效外部连接（${skippedCount} 条已不存在并跳过）`
          : `已删除 ${removedCount} 条原文件已丢失的外部连接`,
      );
    } finally {
      setBusy(false);
    }
  }

  const brokenExternalItems =
    scanResult?.evaluations.filter((ev) => ev.ownership === "broken-external-symlink") ?? [];

  const activeUnarchived = allAssets.filter((item) => !item.personalMeta.isArchived);
  const archivedCount = allAssets.filter((item) => item.personalMeta.isArchived).length;
  const nativeCount = activeUnarchived.filter((item) => item.asset.kind === "native").length;
  const adaptedCount = activeUnarchived.filter((item) => item.asset.kind === "adapted").length;
  const externalManagedCount = activeUnarchived.filter(
    (item) => item.asset.kind === "external",
  ).length;
  const compositeCount = activeUnarchived.filter((item) => item.asset.kind === "composite").length;
  const assistantAsset =
    allAssets.find((item) => item.asset.skillName === "skill-studio-assistant")?.asset ?? null;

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
              欢迎使用 Skill Studio — 创建或打开您的本地技能库
            </h2>
            <p className="ag-section-subtitle">
              选择一个普通本地文件夹即可集中收纳、体检和一键开关所有 AI 技能（无需预先配置 Git
              或登录任何云端账号）。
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
              <span className="ag-field__label">技能库文件夹位置</span>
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
                <span className="ag-field__label">技能库显示名称（可选）</span>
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
        <>
          <section aria-label="当前资产库统计概览" className="ag-metric-grid">
            <div className="ag-metric-card ag-metric-card--clickable">
              <button
                type="button"
                className="ag-metric-card__trigger"
                onClick={() => onNavigate?.("settings")}
                title="点击前往「设置」管理技能库与同步"
              >
                <div className="ag-row-between" style={{ width: "100%" }}>
                  <span className="ag-metric-label">当前使用的技能库</span>
                  <StatusBadge tone={activeLibrary.isGitRepo ? "primary" : "neutral"}>
                    {activeLibrary.isGitRepo
                      ? "已关联 Git 仓库"
                      : "非 Git 普通目录（本地功能完整可用）"}
                  </StatusBadge>
                </div>
              </button>
              {editingLibraryName ? (
                <form
                  onSubmit={(e) => void handleSaveRenameLibrary(e)}
                  className="ag-row"
                  style={{ gap: 6, marginTop: 2 }}
                >
                  <input
                    type="text"
                    aria-label="编辑当前技能库名称"
                    value={renameLibraryInput}
                    onChange={(e) => setRenameLibraryInput(e.target.value)}
                    maxLength={100}
                    className="ag-input"
                    style={{ flex: 1, minWidth: 0, padding: "5px 8px", fontSize: 13.5 }}
                  />
                  <button
                    type="submit"
                    disabled={busy}
                    className="ag-btn ag-btn--primary ag-btn--sm"
                  >
                    保存
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => setEditingLibraryName(false)}
                    className="ag-btn ag-btn--sm"
                  >
                    取消
                  </button>
                </form>
              ) : (
                <div className="ag-row-between" style={{ gap: 8 }}>
                  <button
                    type="button"
                    className="ag-metric-card__trigger"
                    onClick={() => onNavigate?.("settings")}
                    title="点击前往「设置」管理技能库与同步"
                    style={{ flex: 1 }}
                  >
                    <span className="ag-metric-value" style={{ fontSize: 18 }}>
                      {activeLibrary.displayName}
                    </span>
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleStartRenameLibrary()}
                    className="ag-btn ag-btn--sm"
                  >
                    重命名
                  </button>
                </div>
              )}
              <TechnicalDetailsDisclosure
                summaryLabel="查看文件夹位置"
                items={[{ label: "技能库文件夹", value: activeLibrary.rootPath }]}
              />
            </div>

            <button
              type="button"
              className="ag-metric-card ag-metric-card--clickable"
              onClick={() => onNavigate?.("library")}
              title="点击前往「技能库」查看全部技能"
            >
              <span className="ag-metric-label">已收录技能统计</span>
              <div className="ag-metric-value">{activeUnarchived.length} 项使用或备用中</div>
              <div className="ag-metric-meta">
                <span>
                  自建 {nativeCount} · 我的修改版 {adaptedCount} · 收藏原版 {externalManagedCount} ·
                  工作流 {compositeCount} · 已归档 {archivedCount}
                </span>
              </div>
            </button>

            <div className="ag-metric-card ag-metric-card--clickable">
              <button
                type="button"
                className="ag-metric-card__trigger"
                onClick={() => onNavigate?.("doctor")}
                title="点击前往「健康检查」查看详情"
              >
                <div className="ag-row-between" style={{ width: "100%" }}>
                  <span className="ag-metric-label">健康与更新提醒</span>
                  <StatusBadge tone={healthIssueCount > 0 ? "danger" : "success"}>
                    {healthIssueCount > 0 ? "建议查看" : "状态良好"}
                  </StatusBadge>
                </div>
                <div className="ag-metric-value">{healthIssueCount} 项待留意</div>
              </button>
              <div className="ag-metric-meta" style={{ gap: 6, flexWrap: "wrap" }}>
                <button
                  type="button"
                  className="ag-inline-link"
                  onClick={() => onNavigate?.("updates")}
                >
                  可更新提醒 {pendingUpdateAlertsCount}
                </button>
                <span>·</span>
                <button
                  type="button"
                  className="ag-inline-link"
                  onClick={() => reviewSectionRef.current?.scrollIntoView({ behavior: "smooth" })}
                >
                  定期回顾提醒 {reviewQueue.length}
                </button>
              </div>
            </div>
          </section>

          <section aria-label="对话窗技能管家助手" className="ag-card">
            <div className="ag-row-between">
              <div>
                <div className="ag-row">
                  <StudioIcon name="sparkles" size={16} />
                  <h2 className="ag-section-title">对话窗配套“技能管家”助手</h2>
                  {assistantAsset ? (
                    <StatusBadge tone="success">已加入当前技能库</StatusBadge>
                  ) : (
                    <StatusBadge tone="neutral">尚未添加</StatusBadge>
                  )}
                </div>
                <p className="ag-section-subtitle">
                  把内置的“技能管家”（<code>skill-studio-assistant</code>
                  ）加进技能库并开启后，您可以在 Codex、Claude Code 或 Antigravity
                  聊天窗里直接用自然语言盘点已装技能、执行安全体检或预览开关常用组合。
                </p>
              </div>
              <div className="ag-row">
                {assistantAsset ? (
                  <button
                    type="button"
                    onClick={() => onOpenAssetInLibrary(assistantAsset.assetId)}
                    className="ag-btn ag-btn--sm"
                  >
                    去详情页一键开启
                  </button>
                ) : null}
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleInstallAssistant()}
                  className="ag-btn ag-btn--primary ag-btn--sm"
                >
                  {assistantAsset ? "同步更新内置版本" : "一键添加‘技能管家’到技能库"}
                </button>
              </div>
            </div>
          </section>
        </>
      )}

      <section aria-label="本机 AI 工具只读扫描面板" className="ag-card">
        <div className="ag-section-header">
          <div>
            <h2 className="ag-section-title">本机 AI 工具技能使用情况扫描（只读不改文件）</h2>
            <p className="ag-section-subtitle">
              自动查看 OpenAI Codex、Anthropic Claude Code、Google Antigravity
              与共用目录里当前装了哪些技能（自动跳过顶层零散说明文件）
            </p>
          </div>
          <div className="ag-row">
            {brokenExternalItems.length > 0 ? (
              <button
                type="button"
                disabled={busy}
                onClick={() => setPendingDeleteBroken(brokenExternalItems)}
                className="ag-btn ag-btn--danger-outline"
              >
                <StudioIcon name="trash" size={14} />
                <span>一键清理失效连接 ({brokenExternalItems.length})</span>
              </button>
            ) : null}
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleRunHostScan()}
              className="ag-btn ag-btn--soft"
            >
              <StudioIcon name="search" size={14} />
              <span>扫描本机 AI 工具</span>
            </button>
          </div>
        </div>

        {!scanResult || scanResult.evaluations.length === 0 ? (
          <p className="ag-muted" style={{ margin: 0 }}>
            当前电脑的 AI 工具目录中还没有发现已开启的技能。
          </p>
        ) : (
          <div className="ag-table-wrap">
            <table aria-label="AI 工具技能扫描结果表" className="ag-table">
              <thead>
                <tr>
                  <th>AI 工具</th>
                  <th>作用范围</th>
                  <th>技能名称</th>
                  <th>管理状态</th>
                  <th>工具识别状态</th>
                  {brokenExternalItems.length > 0 ? <th>操作</th> : null}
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
                      {brokenExternalItems.length > 0 ? (
                        <td>
                          {ev.ownership === "broken-external-symlink" ? (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => setPendingDeleteBroken([ev])}
                              className="ag-btn ag-btn--sm ag-btn--danger-outline"
                            >
                              <StudioIcon name="trash" size={12} />
                              <span>删除连接</span>
                            </button>
                          ) : (
                            <span className="ag-muted">—</span>
                          )}
                        </td>
                      ) : null}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {pendingDeleteBroken && pendingDeleteBroken.length > 0 ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="确认删除失效外部连接"
          className="ag-modal-backdrop"
        >
          <div className="ag-modal">
            <h3 className="ag-modal__title">
              确认删除 {pendingDeleteBroken.length} 条失效外部连接？
            </h3>
            <p className="ag-secondary" style={{ margin: 0, fontSize: 13 }}>
              以下条目均为<strong>原文件已丢失的外部软链接</strong>
              ，本次仅移除失效的快捷链接本身，不会删除任何实体目录、正常外部技能或技能库资产。
            </p>
            <div
              className="ag-subcard"
              style={{ maxHeight: 240, overflowY: "auto", fontSize: 12.5 }}
            >
              <ul style={{ margin: 0, paddingLeft: 18 }}>
                {pendingDeleteBroken.map((item) => (
                  <li key={item.installPath} style={{ marginBottom: 6 }}>
                    <div>
                      <strong className="ag-mono">{item.skillName}</strong>（
                      {HOST_DISPLAY_NAMES[item.hostId]} ·{" "}
                      {item.scope === "global" ? "全局" : "项目"}）
                    </div>
                    <div className="ag-muted ag-mono" style={{ fontSize: 11.5 }}>
                      链接位置：{item.installPath}
                    </div>
                    {item.linkTarget ? (
                      <div className="ag-muted ag-mono" style={{ fontSize: 11.5 }}>
                        原指向（已丢失）：{item.linkTarget}
                      </div>
                    ) : null}
                  </li>
                ))}
              </ul>
            </div>
            <div className="ag-modal__footer">
              <button
                type="button"
                disabled={busy}
                onClick={() => setPendingDeleteBroken(null)}
                className="ag-btn"
              >
                取消
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleConfirmRemoveBrokenSymlinks()}
                className="ag-btn ag-btn--danger"
              >
                确认删除失效连接
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {activeLibrary ? (
        <section ref={reviewSectionRef} aria-label="定期回顾清单" className="ag-card">
          <div>
            <h2 className="ag-section-title">定期回顾清单（{reviewQueue.length} 项待复核）</h2>
            <p className="ag-section-subtitle">
              帮您定期清理长期未看或未整理的收藏技能；没有工具真实日志时，调用记录如实标为“未知”。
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
                        距上次整理 {item.daysSinceLastActivity} 天 · 收录日期:{" "}
                        <span className="ag-mono">{item.collectedAt.slice(0, 10)}</span> · 最近查看:{" "}
                        <span className="ag-mono">
                          {item.lastViewedAt ? item.lastViewedAt.slice(0, 10) : "未查看"}
                        </span>{" "}
                        · 上次整理:{" "}
                        <span className="ag-mono">
                          {item.lastReviewedAt ? item.lastReviewedAt.slice(0, 10) : "未复核"}
                        </span>{" "}
                        ·{" "}
                        <span>
                          调用记录：
                          {item.verifiedInvocationState === "unknown"
                            ? "未知（暂无工具运行记录）"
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
