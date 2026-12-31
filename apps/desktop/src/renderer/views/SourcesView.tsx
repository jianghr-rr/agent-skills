import type {
  AssetId,
  AssetManifestEntry,
  RegisteredLibrary,
  SkillAuditReport,
  SourceId,
  SourceRecord,
  SourceType,
} from "@skill-studio/shared";
import { type FormEvent, type ReactElement, useCallback, useEffect, useRef, useState } from "react";
import { ShareImportModal } from "../components/ShareImportModal";
import { StatusBadge, StudioIcon } from "../components/StudioIcons";

interface DiscoveredSourceSkillItem {
  readonly skillName: string;
  readonly description: string;
  readonly skillSubPath: string;
  readonly treeSha256: string;
}

interface InspectSourceResponse {
  readonly type: SourceType;
  readonly normalizedLocator: string;
  readonly defaultRef?: string;
  readonly rootSubPath?: string;
  readonly commitSha: string | null;
  readonly discoveredSkills: DiscoveredSourceSkillItem[];
}

interface AddSourceResponse {
  readonly source: SourceRecord;
  readonly commitSha: string | null;
  readonly discoveredSkills: DiscoveredSourceSkillItem[];
}

interface SourceDiscoveryItem extends DiscoveredSourceSkillItem {
  readonly sourceId: SourceId;
  readonly sourceType: SourceType;
  readonly sourceLocator: string;
  readonly discoveredAt: string;
  readonly alreadyCollected: boolean;
}

interface RefreshDiscoveriesResponse {
  readonly refreshedSourceIds: SourceId[];
  readonly uncollectedDiscoveries: SourceDiscoveryItem[];
  readonly errors: Array<{
    readonly sourceId: SourceId;
    readonly locator: string;
    readonly errorCategory: string;
    readonly message: string;
  }>;
}

interface CollectPlanResponse {
  readonly libraryId: string;
  readonly sourceId: SourceId | null;
  readonly sourceType: SourceType;
  readonly sourceLocator: string;
  readonly commitSha: string | null;
  readonly canExecute?: boolean;
  readonly requiresSecurityAcknowledgement?: boolean;
  readonly items: Array<{
    readonly skillName: string;
    readonly description: string;
    readonly skillSubPath: string;
    readonly treeSha256: string;
    readonly sameNameExistingAssetIds: AssetId[];
    readonly audit?: SkillAuditReport;
  }>;
  readonly warnings: string[];
  readonly planDigest: string;
}

interface CollectExecuteResponse {
  readonly collected: boolean;
  readonly plan: CollectPlanResponse;
  readonly assets: AssetManifestEntry[];
}

interface SetFollowedResponse {
  readonly source: SourceRecord;
  readonly refresh: RefreshDiscoveriesResponse | null;
}

interface PendingSecurityCollectState {
  readonly sourceIdOrLocator: string;
  readonly skillSubPaths: string[];
  readonly navigateAfter: boolean;
  readonly plan: CollectPlanResponse;
}

interface TempPreviewState {
  readonly locator: string;
  readonly skills: DiscoveredSourceSkillItem[];
  readonly selectedSubPaths: string[];
}

interface UnifiedSourceSkillItem extends DiscoveredSourceSkillItem {
  readonly alreadyCollected: boolean;
}

export interface SourcesViewProps {
  readonly activeLibrary: RegisteredLibrary | null;
  readonly onDataMutated: () => Promise<void>;
  readonly onNavigateToAgents: (focusedAssetId?: AssetId) => void;
  readonly onNavigateToLibrary?: () => void;
}

export function SourcesView(props: SourcesViewProps): ReactElement {
  const { activeLibrary, onDataMutated, onNavigateToAgents, onNavigateToLibrary } = props;

  const [lastCollectedAssetId, setLastCollectedAssetId] = useState<AssetId | undefined>(undefined);
  const [lastCollectedCount, setLastCollectedCount] = useState(0);

  const [locatorInput, setLocatorInput] = useState("");
  const [defaultRefInput, setDefaultRefInput] = useState("");

  const [sources, setSources] = useState<SourceRecord[]>([]);
  const [discoveries, setDiscoveries] = useState<SourceDiscoveryItem[]>([]);
  const [onDemandSkillsBySource, setOnDemandSkillsBySource] = useState<
    Record<string, UnifiedSourceSkillItem[]>
  >({});

  const [expandedSourceIds, setExpandedSourceIds] = useState<Record<string, boolean>>({});
  const [selectedBySource, setSelectedBySource] = useState<Record<string, string[]>>({});
  const [searchQuery, setSearchQuery] = useState("");

  const [tempPreview, setTempPreview] = useState<TempPreviewState | null>(null);

  const [pendingRiskCollect, setPendingRiskCollect] = useState<PendingSecurityCollectState | null>(
    null,
  );
  const [ackSecurityRisk, setAckSecurityRisk] = useState(false);
  const [pendingRemoveSource, setPendingRemoveSource] = useState<SourceRecord | null>(null);
  const [importModalOpen, setImportModalOpen] = useState(false);

  const [busy, setBusy] = useState(false);
  const [loadingSourceId, setLoadingSourceId] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const loadReqSeqRef = useRef(0);
  const sourceCardRefs = useRef<Record<string, HTMLDivElement | null>>({});

  const loadSourcesAndDiscoveries = useCallback(async () => {
    const reqSeq = ++loadReqSeqRef.current;
    if (!activeLibrary) {
      setSources([]);
      setDiscoveries([]);
      return;
    }
    const [sourcesResp, discResp] = await Promise.all([
      window.skillStudio.invoke<SourceRecord[]>("source:list"),
      window.skillStudio.invoke<SourceDiscoveryItem[]>("source:listDiscoveries", {
        includeCollected: true,
      }),
    ]);
    if (reqSeq !== loadReqSeqRef.current) {
      return;
    }
    if (sourcesResp.ok && sourcesResp.data) {
      setSources(sourcesResp.data);
    }
    if (discResp.ok && discResp.data) {
      const sorted = [...discResp.data].sort((a, b) => {
        if (a.alreadyCollected !== b.alreadyCollected) {
          return a.alreadyCollected ? 1 : -1;
        }
        return a.skillName.localeCompare(b.skillName);
      });
      setDiscoveries(sorted);
    }
  }, [activeLibrary]);

  useEffect(() => {
    void loadSourcesAndDiscoveries();
  }, [loadSourcesAndDiscoveries]);

  async function handlePickLocalDir(): Promise<void> {
    const resp = await window.skillStudio.invoke<{
      canceled: boolean;
      directoryPath: string | null;
    }>("dialog:pickDirectory", {
      title: "选择本地技能来源文件夹",
      allowCreate: false,
    });
    if (resp.ok && resp.data && !resp.data.canceled && resp.data.directoryPath) {
      setLocatorInput(resp.data.directoryPath);
    }
  }

  async function handleInspectOnly(): Promise<void> {
    const trimmed = locatorInput.trim();
    if (!trimmed) {
      setErrorMessage("请输入 GitHub 仓库地址或本地文件夹路径");
      return;
    }
    setErrorMessage(null);
    setStatusMessage(null);
    setBusy(true);
    try {
      const resp = await window.skillStudio.invoke<InspectSourceResponse>("source:inspectLocator", {
        locator: trimmed,
        ...(defaultRefInput.trim() ? { defaultRef: defaultRefInput.trim() } : {}),
      });
      if (!resp.ok || !resp.data) {
        setErrorMessage(resp.error?.message ?? "来源预览失败");
        return;
      }
      setTempPreview({
        locator: resp.data.normalizedLocator,
        skills: resp.data.discoveredSkills,
        selectedSubPaths: [],
      });
      setStatusMessage(
        `已预览 "${resp.data.normalizedLocator}"：发现 ${resp.data.discoveredSkills.length} 项技能（未保存来源，可直接勾选加入技能库）`,
      );
    } finally {
      setBusy(false);
    }
  }

  async function handleAddSourceSubmit(event: FormEvent): Promise<void> {
    event.preventDefault();
    const trimmed = locatorInput.trim();
    if (!trimmed) {
      setErrorMessage("请输入 GitHub 仓库地址或本地文件夹路径");
      return;
    }
    setErrorMessage(null);
    setStatusMessage(null);
    setTempPreview(null);
    setBusy(true);
    try {
      const resp = await window.skillStudio.invoke<AddSourceResponse>("source:add", {
        locator: trimmed,
        followed: true,
        ...(defaultRefInput.trim() ? { defaultRef: defaultRefInput.trim() } : {}),
      });
      if (!resp.ok || !resp.data) {
        setErrorMessage(resp.error?.message ?? "添加来源失败");
        return;
      }
      const addedSource = resp.data.source;
      setLocatorInput("");
      setDefaultRefInput("");
      setSelectedBySource((prev) => ({ ...prev, [addedSource.sourceId]: [] }));
      // Auto-expand ONLY the newly added source so the user sees its skills immediately
      setExpandedSourceIds({ [addedSource.sourceId]: true });
      setStatusMessage(
        `已添加来源 ${addedSource.locator}，发现 ${resp.data.discoveredSkills.length} 项技能，已自动展开供您选择加入`,
      );
      await loadSourcesAndDiscoveries();
      await onDataMutated();

      requestAnimationFrame(() => {
        sourceCardRefs.current[addedSource.sourceId]?.scrollIntoView({
          behavior: "smooth",
          block: "nearest",
        });
      });
    } finally {
      setBusy(false);
    }
  }

  async function handleToggleSourceExpand(
    source: SourceRecord,
    currentlyExpanded: boolean,
    hasCachedItems: boolean,
  ): Promise<void> {
    const nextExpanded = !currentlyExpanded;
    setExpandedSourceIds((prev) => ({
      ...prev,
      [source.sourceId]: nextExpanded,
    }));

    // For paused sources (no discovery cache), load skills on demand when expanded
    if (nextExpanded && !hasCachedItems) {
      setErrorMessage(null);
      setLoadingSourceId(source.sourceId);
      try {
        const resp = await window.skillStudio.invoke<InspectSourceResponse>(
          "source:inspectLocator",
          {
            locator: source.locator,
            ...(source.defaultRef ? { defaultRef: source.defaultRef } : {}),
            ...(source.rootSubPath ? { rootSubPath: source.rootSubPath } : {}),
          },
        );
        if (!resp.ok || !resp.data) {
          setErrorMessage(resp.error?.message ?? "加载该来源技能列表失败");
          return;
        }
        setOnDemandSkillsBySource((prev) => ({
          ...prev,
          [source.sourceId]: resp.data
            ? resp.data.discoveredSkills.map((s) => ({ ...s, alreadyCollected: false }))
            : [],
        }));
      } finally {
        setLoadingSourceId(null);
      }
    }
  }

  function toggleSourceSkillSelection(sourceId: string, skillSubPath: string): void {
    setSelectedBySource((prev) => {
      const current = prev[sourceId] ?? [];
      const next = current.includes(skillSubPath)
        ? current.filter((p) => p !== skillSubPath)
        : [...current, skillSubPath];
      return { ...prev, [sourceId]: next };
    });
  }

  function toggleTempPreviewSelection(skillSubPath: string): void {
    setTempPreview((prev) => {
      if (!prev) return null;
      const next = prev.selectedSubPaths.includes(skillSubPath)
        ? prev.selectedSubPaths.filter((p) => p !== skillSubPath)
        : [...prev.selectedSubPaths, skillSubPath];
      return { ...prev, selectedSubPaths: next };
    });
  }

  async function runCollectFlow(
    sourceIdOrLocator: string,
    skillSubPaths: string[],
    navigateAfter: boolean,
    acknowledgeSecurityRisks = false,
  ): Promise<void> {
    setErrorMessage(null);
    setStatusMessage(null);
    setLastCollectedCount(0);
    setLastCollectedAssetId(undefined);
    setBusy(true);
    try {
      const planResp = await window.skillStudio.invoke<CollectPlanResponse>("collect:plan", {
        sourceIdOrLocator,
        skillSubPaths,
        acknowledgeSecurityRisks,
      });
      if (!planResp.ok || !planResp.data) {
        setErrorMessage(planResp.error?.message ?? "入库前安全体检失败");
        return;
      }

      const plan = planResp.data;
      if (plan.requiresSecurityAcknowledgement && !acknowledgeSecurityRisks) {
        setPendingRiskCollect({
          sourceIdOrLocator,
          skillSubPaths,
          navigateAfter,
          plan,
        });
        setAckSecurityRisk(false);
        return;
      }

      if (plan.canExecute === false) {
        const fatalSummary = plan.items
          .flatMap((i) => i.audit?.issues ?? [])
          .filter((iss) => iss.tier === "fatal")
          .map((iss) => `${iss.title}（${iss.file}）：${iss.message}`)
          .join("；");
        setErrorMessage(fatalSummary || "该技能文件损坏或包含越界危险路径，已拦截入库");
        return;
      }

      const execResp = await window.skillStudio.invoke<CollectExecuteResponse>("collect:execute", {
        sourceIdOrLocator,
        skillSubPaths,
        acknowledgeSecurityRisks,
        planDigest: plan.planDigest,
      });
      if (!execResp.ok || !execResp.data) {
        setErrorMessage(execResp.error?.message ?? "加入技能库失败");
        return;
      }

      setPendingRiskCollect(null);
      setAckSecurityRisk(false);
      const collectedNames = execResp.data.assets.map((a) => a.skillName).join(", ");
      const warningNote = plan.warnings.length > 0 ? `（${plan.warnings.join("；")}）` : "";
      setStatusMessage(
        `已加入 ${execResp.data.assets.length} 项 Skill [${collectedNames}] 至我的技能库（尚未在任何 AI 工具中自动开启）${warningNote}`,
      );
      setLastCollectedCount(execResp.data.assets.length);
      setLastCollectedAssetId(execResp.data.assets[0]?.assetId);
      setSelectedBySource((prev) => ({ ...prev, [sourceIdOrLocator]: [] }));
      if (tempPreview && tempPreview.locator === sourceIdOrLocator) {
        setTempPreview((prev) => (prev ? { ...prev, selectedSubPaths: [] } : null));
      }
      await loadSourcesAndDiscoveries();
      await onDataMutated();

      if (navigateAfter) {
        onNavigateToAgents(execResp.data.assets[0]?.assetId);
      }
    } finally {
      setBusy(false);
    }
  }

  async function handleRefreshDiscoveries(): Promise<void> {
    setErrorMessage(null);
    setBusy(true);
    try {
      const resp = await window.skillStudio.invoke<RefreshDiscoveriesResponse>(
        "source:refresh",
        {},
      );
      if (!resp.ok || !resp.data) {
        setErrorMessage(resp.error?.message ?? "刷新来源失败");
        return;
      }
      await loadSourcesAndDiscoveries();
      setStatusMessage(
        `已刷新 ${resp.data.refreshedSourceIds.length} 个来源，当前共有 ${resp.data.uncollectedDiscoveries.length} 项待加入的新技能`,
      );
    } finally {
      setBusy(false);
    }
  }

  async function handleToggleFollow(source: SourceRecord): Promise<void> {
    setErrorMessage(null);
    setBusy(true);
    try {
      const nextFollowed = !source.followed;
      const resp = await window.skillStudio.invoke<SetFollowedResponse>("source:setFollowed", {
        sourceId: source.sourceId,
        followed: nextFollowed,
      });
      if (!resp.ok) {
        setErrorMessage(resp.error?.message ?? "切换提醒状态失败");
        return;
      }
      if (!nextFollowed) {
        setOnDemandSkillsBySource((prev) => {
          const next = { ...prev };
          delete next[source.sourceId];
          return next;
        });
        setExpandedSourceIds((prev) => ({ ...prev, [source.sourceId]: false }));
      }
      setStatusMessage(
        nextFollowed
          ? `已开启新技能提醒：${source.locator}`
          : `已暂停新技能提醒：${source.locator}（不影响已加入技能库的技能）`,
      );
      await loadSourcesAndDiscoveries();
    } finally {
      setBusy(false);
    }
  }

  async function handleConfirmRemoveSource(): Promise<void> {
    if (!pendingRemoveSource) return;
    const target = pendingRemoveSource;
    setErrorMessage(null);
    setStatusMessage(null);
    setBusy(true);
    try {
      const resp = await window.skillStudio.invoke<{ removed: boolean; source: SourceRecord }>(
        "source:remove",
        { sourceId: target.sourceId },
      );
      if (!resp.ok) {
        setErrorMessage(resp.error?.message ?? "移除来源失败");
        return;
      }
      setSelectedBySource((prev) => {
        const next = { ...prev };
        delete next[target.sourceId];
        return next;
      });
      setOnDemandSkillsBySource((prev) => {
        const next = { ...prev };
        delete next[target.sourceId];
        return next;
      });
      setPendingRemoveSource(null);
      setStatusMessage(`已移除来源：${target.locator}（原文件夹与已加入技能库的技能均不受影响）`);
      await loadSourcesAndDiscoveries();
      await onDataMutated();
    } finally {
      setBusy(false);
    }
  }

  if (!activeLibrary) {
    return (
      <div className="ag-card">
        <p className="ag-secondary" style={{ margin: 0 }}>
          尚未打开本地技能库，请先在“概览”页创建或打开技能库后再添加来源。
        </p>
      </div>
    );
  }

  // Group cached discoveries by sourceId
  const discoveriesBySource = new Map<string, UnifiedSourceSkillItem[]>();
  for (const disc of discoveries) {
    const list = discoveriesBySource.get(disc.sourceId) ?? [];
    list.push({
      skillName: disc.skillName,
      description: disc.description,
      skillSubPath: disc.skillSubPath,
      treeSha256: disc.treeSha256,
      alreadyCollected: disc.alreadyCollected,
    });
    discoveriesBySource.set(disc.sourceId, list);
  }

  const normalizedQuery = searchQuery.trim().toLowerCase();
  const totalDiscoveredCount = discoveries.length;
  const totalPendingCount = discoveries.filter((d) => !d.alreadyCollected).length;
  const defaultExpanded = sources.length === 1 && totalDiscoveredCount <= 10;

  const visibleSourceEntries = sources
    .map((source) => {
      const cached = discoveriesBySource.get(source.sourceId);
      const allSkills = cached ?? onDemandSkillsBySource[source.sourceId] ?? [];
      const matchingSkills = normalizedQuery
        ? allSkills.filter(
            (s) =>
              s.skillName.toLowerCase().includes(normalizedQuery) ||
              s.skillSubPath.toLowerCase().includes(normalizedQuery) ||
              s.description.toLowerCase().includes(normalizedQuery) ||
              source.locator.toLowerCase().includes(normalizedQuery),
          )
        : allSkills;
      const sourceMatchesQuery =
        !normalizedQuery ||
        source.locator.toLowerCase().includes(normalizedQuery) ||
        matchingSkills.length > 0;
      return {
        source,
        allSkills,
        matchingSkills,
        hasCachedItems: Boolean(cached && cached.length > 0),
        sourceMatchesQuery,
      };
    })
    .filter((entry) => entry.sourceMatchesQuery);

  const isSourceExpanded = (sourceId: string): boolean => {
    if (normalizedQuery.length > 0) {
      return true;
    }
    const explicit = expandedSourceIds[sourceId];
    return explicit !== undefined ? explicit : defaultExpanded;
  };

  const allVisibleExpanded =
    visibleSourceEntries.length > 0 &&
    visibleSourceEntries.every((e) => isSourceExpanded(e.source.sourceId));

  const tempPreviewNameCounts = new Map<string, number>();
  for (const s of tempPreview?.skills ?? []) {
    tempPreviewNameCounts.set(s.skillName, (tempPreviewNameCounts.get(s.skillName) ?? 0) + 1);
  }

  return (
    <div className="ag-stack">
      {errorMessage ? (
        <div role="alert" className="ag-banner ag-banner--danger">
          <span>{errorMessage}</span>
        </div>
      ) : null}

      {statusMessage ? (
        <output className="ag-banner ag-banner--success">
          <span>{statusMessage}</span>
          {lastCollectedCount > 0 ? (
            <div className="ag-row" style={{ flexShrink: 0 }}>
              {onNavigateToLibrary ? (
                <button type="button" onClick={onNavigateToLibrary} className="ag-btn ag-btn--sm">
                  前往技能库查看
                </button>
              ) : null}
              <button
                type="button"
                onClick={() => onNavigateToAgents(lastCollectedAssetId)}
                className="ag-btn ag-btn--primary ag-btn--sm"
              >
                前往应用工具一键开启
              </button>
            </div>
          ) : null}
        </output>
      ) : null}

      <section aria-label="添加与识别来源" className="ag-card">
        <div className="ag-section-header">
          <div>
            <h2 className="ag-section-title">添加技能来源（GitHub 仓库 / 本地文件夹）</h2>
            <p className="ag-section-subtitle">
              添加并扫描后会自动展开展示里面的技能，勾选即可安全加入技能库（绝不改动原目录，也不会自动安装到
              AI 工具）。
            </p>
          </div>
          <button
            type="button"
            onClick={() => setImportModalOpen(true)}
            className="ag-btn ag-btn--soft"
          >
            导入本地 .zip / 清单...
          </button>
        </div>

        <form onSubmit={(e) => void handleAddSourceSubmit(e)} className="ag-stack-sm">
          <div className="ag-row">
            <input
              aria-label="来源地址"
              type="text"
              value={locatorInput}
              onChange={(e) => setLocatorInput(e.target.value)}
              placeholder="https://github.com/owner/repo 或 /path/to/local-skills"
              className="ag-input ag-mono"
              style={{ flex: 1, minWidth: 260 }}
            />
            <button type="button" onClick={() => void handlePickLocalDir()} className="ag-btn">
              <StudioIcon name="folder" size={14} />
              <span>选择本地目录...</span>
            </button>
            <input
              aria-label="分支或 Tag"
              type="text"
              value={defaultRefInput}
              onChange={(e) => setDefaultRefInput(e.target.value)}
              placeholder="分支/Tag（可选）"
              className="ag-input ag-mono"
              style={{ width: 140 }}
            />
          </div>

          <div className="ag-row-between">
            <span className="ag-muted" style={{ fontSize: 12 }}>
              支持 GitHub 仓库、本地文件夹及本地 Git 仓库的子目录 + 分支。
            </span>

            <div className="ag-row">
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleInspectOnly()}
                className="ag-btn ag-btn--sm"
              >
                仅临时预览
              </button>
              <button type="submit" disabled={busy} className="ag-btn ag-btn--primary">
                添加并扫描
              </button>
            </div>
          </div>
        </form>
      </section>

      {tempPreview && tempPreview.skills.length > 0 ? (
        <section aria-label="按需勾选收藏面板" className="ag-card ag-card--accent">
          <div className="ag-section-header">
            <div>
              <h2 className="ag-section-title">
                临时预览：<span className="ag-mono">{tempPreview.locator}</span>
              </h2>
              <p className="ag-section-subtitle">
                已勾选 {tempPreview.selectedSubPaths.length} / {tempPreview.skills.length}{" "}
                项（未保存为来源，可直接勾选加入技能库）
              </p>
            </div>
            <div className="ag-row">
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  setTempPreview((prev) =>
                    prev
                      ? {
                          ...prev,
                          selectedSubPaths:
                            prev.selectedSubPaths.length === prev.skills.length
                              ? []
                              : prev.skills.map((s) => s.skillSubPath),
                        }
                      : null,
                  )
                }
                className="ag-btn ag-btn--sm"
              >
                {tempPreview.selectedSubPaths.length === tempPreview.skills.length
                  ? "取消全选"
                  : "全选"}
              </button>
              <button
                type="button"
                disabled={busy || tempPreview.selectedSubPaths.length === 0}
                onClick={() =>
                  void runCollectFlow(tempPreview.locator, tempPreview.selectedSubPaths, false)
                }
                className="ag-btn ag-btn--primary"
              >
                加入技能库
              </button>
              <button
                type="button"
                disabled={busy || tempPreview.selectedSubPaths.length === 0}
                onClick={() =>
                  void runCollectFlow(tempPreview.locator, tempPreview.selectedSubPaths, true)
                }
                className="ag-btn ag-btn--soft"
              >
                加入并去开启
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => setTempPreview(null)}
                className="ag-btn ag-btn--sm"
              >
                收起
              </button>
            </div>
          </div>

          <div className="ag-stack-sm">
            {tempPreview.skills.map((skill) => {
              const checked = tempPreview.selectedSubPaths.includes(skill.skillSubPath);
              const hasDuplicateName = (tempPreviewNameCounts.get(skill.skillName) ?? 0) > 1;
              const checkboxLabel = hasDuplicateName
                ? `选择收藏 ${skill.skillName} (${skill.skillSubPath})`
                : `选择收藏 ${skill.skillName}`;
              return (
                <label
                  key={`${skill.skillSubPath}:${skill.skillName}`}
                  className={`ag-subcard${checked ? " ag-subcard--selected" : ""}`}
                  style={{ flexDirection: "row", alignItems: "flex-start", cursor: "pointer" }}
                >
                  <input
                    type="checkbox"
                    aria-label={checkboxLabel}
                    checked={checked}
                    onChange={() => toggleTempPreviewSelection(skill.skillSubPath)}
                    style={{ marginTop: 3, accentColor: "var(--ag-primary)" }}
                  />
                  <div>
                    <div style={{ fontWeight: 600, fontSize: 13.5 }}>
                      <span className="ag-mono">{skill.skillName}</span>{" "}
                      <span className="ag-muted ag-mono">({skill.skillSubPath})</span>
                    </div>
                    {skill.description ? (
                      <div className="ag-secondary" style={{ fontSize: 12.5, marginTop: 2 }}>
                        {skill.description}
                      </div>
                    ) : null}
                  </div>
                </label>
              );
            })}
          </div>
        </section>
      ) : null}

      <section aria-label="已登记来源列表" className="ag-card">
        <div className="ag-section-header">
          <div>
            <h2 className="ag-section-title">我的来源（{sources.length}）</h2>
            <p className="ag-section-subtitle">
              共扫描到 {totalDiscoveredCount} 项技能 · 待加入 {totalPendingCount}{" "}
              项；点任意来源卡片即可展开，支持单点立即加入或批量勾选加入并去开启。
            </p>
          </div>
          <div className="ag-row">
            {sources.length > 0 ? (
              <input
                type="text"
                aria-label="筛选来源中的技能"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="搜索来源或技能名..."
                className="ag-input"
                style={{ width: 185, padding: "4px 10px", fontSize: 12.5 }}
              />
            ) : null}
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleRefreshDiscoveries()}
              className="ag-btn ag-btn--sm"
            >
              <StudioIcon name="refresh" size={13} />
              <span>刷新新技能</span>
            </button>
            {visibleSourceEntries.length > 0 ? (
              <button
                type="button"
                onClick={() => {
                  const nextState: Record<string, boolean> = {};
                  for (const entry of visibleSourceEntries) {
                    nextState[entry.source.sourceId] = !allVisibleExpanded;
                  }
                  setExpandedSourceIds(nextState);
                }}
                className="ag-btn ag-btn--sm"
              >
                {allVisibleExpanded ? "全部收起" : "全部展开"}
              </button>
            ) : null}
          </div>
        </div>

        {sources.length === 0 ? (
          <p className="ag-muted" style={{ margin: 0 }}>
            还没有添加任何 GitHub 仓库或本地文件夹来源，请在上方输入地址并点击「添加并扫描」。
          </p>
        ) : visibleSourceEntries.length === 0 ? (
          <p className="ag-muted" style={{ margin: 0 }}>
            没有匹配「{searchQuery}」的来源或技能。
          </p>
        ) : (
          <div className="ag-stack-sm">
            {visibleSourceEntries.map(({ source, allSkills, matchingSkills, hasCachedItems }) => {
              const expanded = isSourceExpanded(source.sourceId);
              const pendingInSource = allSkills.filter((s) => !s.alreadyCollected);
              const selectedPaths = selectedBySource[source.sourceId] ?? [];
              const uncollectedVisiblePaths = matchingSkills
                .filter((s) => !s.alreadyCollected)
                .map((s) => s.skillSubPath);
              const allPendingSelected =
                uncollectedVisiblePaths.length > 0 &&
                uncollectedVisiblePaths.every((p) => selectedPaths.includes(p));

              const skillNameCounts = new Map<string, number>();
              for (const s of matchingSkills) {
                skillNameCounts.set(s.skillName, (skillNameCounts.get(s.skillName) ?? 0) + 1);
              }

              return (
                <div
                  key={source.sourceId}
                  ref={(el) => {
                    sourceCardRefs.current[source.sourceId] = el;
                  }}
                  className="ag-disclosure"
                >
                  <div
                    className="ag-row-between"
                    style={{
                      padding: "10px 12px",
                      gap: 10,
                      backgroundColor: expanded ? "var(--ag-card-subtle)" : "transparent",
                    }}
                  >
                    <button
                      type="button"
                      aria-expanded={expanded}
                      onClick={() =>
                        void handleToggleSourceExpand(source, expanded, hasCachedItems)
                      }
                      style={{
                        flex: 1,
                        minWidth: 0,
                        background: "none",
                        border: "none",
                        padding: 0,
                        textAlign: "left",
                        cursor: "pointer",
                        color: "inherit",
                      }}
                    >
                      <div
                        className="ag-mono ag-break-all"
                        style={{ fontWeight: 600, fontSize: 13 }}
                      >
                        {source.locator}
                      </div>
                      <div className="ag-row" style={{ marginTop: 5, gap: 6, flexWrap: "wrap" }}>
                        <StatusBadge tone="neutral" dot={false}>
                          {source.type === "github" ? "GitHub 仓库" : "本地文件夹"}
                        </StatusBadge>
                        <StatusBadge tone={source.followed ? "success" : "neutral"}>
                          {source.followed ? "新技能提醒中" : "已暂停提醒"}
                        </StatusBadge>
                        {source.defaultRef ? (
                          <StatusBadge tone="primary" dot={false} mono>
                            分支: {source.defaultRef}
                          </StatusBadge>
                        ) : null}
                        {source.rootSubPath ? (
                          <StatusBadge tone="neutral" dot={false} mono>
                            子目录: {source.rootSubPath}
                          </StatusBadge>
                        ) : null}
                        {allSkills.length > 0 ? (
                          <StatusBadge tone="neutral" dot={false}>
                            共 {allSkills.length} 项
                          </StatusBadge>
                        ) : null}
                        {allSkills.length > 0 ? (
                          pendingInSource.length > 0 ? (
                            <StatusBadge tone="primary" dot={false}>
                              待加入 {pendingInSource.length} 项
                            </StatusBadge>
                          ) : (
                            <StatusBadge tone="success" dot={false}>
                              已全部加入
                            </StatusBadge>
                          )
                        ) : null}
                      </div>
                    </button>

                    <div className="ag-row" style={{ flexShrink: 0 }}>
                      <button
                        type="button"
                        disabled={busy || loadingSourceId === source.sourceId}
                        onClick={() =>
                          void handleToggleSourceExpand(source, expanded, hasCachedItems)
                        }
                        className="ag-btn ag-btn--sm"
                      >
                        {loadingSourceId === source.sourceId
                          ? "加载中..."
                          : expanded
                            ? "收起 ▴"
                            : "展开技能 ▾"}
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleToggleFollow(source)}
                        className="ag-btn ag-btn--sm"
                      >
                        {source.followed ? "暂停提醒" : "开启提醒"}
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => setPendingRemoveSource(source)}
                        className="ag-btn ag-btn--sm ag-btn--danger-outline"
                      >
                        移除
                      </button>
                    </div>
                  </div>

                  {expanded ? (
                    <div
                      className="ag-disclosure__body ag-stack-sm"
                      style={{ padding: "10px 12px" }}
                    >
                      {loadingSourceId === source.sourceId ? (
                        <p className="ag-muted" style={{ margin: 0 }}>
                          正在扫描该来源中的技能...
                        </p>
                      ) : matchingSkills.length === 0 ? (
                        <p className="ag-muted" style={{ margin: 0 }}>
                          {source.followed
                            ? "暂未扫描到技能，可点击右上角「刷新新技能」重新扫描。"
                            : "该来源已暂停新技能提醒；重新展开或点「开启提醒」即可加载技能。"}
                        </p>
                      ) : (
                        <>
                          <div
                            className="ag-row-between"
                            style={{
                              paddingBottom: 6,
                              borderBottom: "1px solid var(--ag-border)",
                              gap: 8,
                              flexWrap: "wrap",
                            }}
                          >
                            <span className="ag-muted" style={{ fontSize: 12 }}>
                              已选 {selectedPaths.length} 项 ·
                              勾选多项可批量加入，也可点击行尾「立即加入」
                            </span>
                            <div className="ag-row">
                              {uncollectedVisiblePaths.length > 0 ? (
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() =>
                                    setSelectedBySource((prev) => ({
                                      ...prev,
                                      [source.sourceId]: allPendingSelected
                                        ? []
                                        : uncollectedVisiblePaths,
                                    }))
                                  }
                                  className="ag-btn ag-btn--sm"
                                >
                                  {allPendingSelected ? "取消全选" : "全选待加入"}
                                </button>
                              ) : null}
                              <button
                                type="button"
                                disabled={busy || selectedPaths.length === 0}
                                onClick={() =>
                                  void runCollectFlow(source.sourceId, selectedPaths, false)
                                }
                                className="ag-btn ag-btn--primary ag-btn--sm"
                              >
                                {selectedPaths.length > 0
                                  ? `加入技能库 (${selectedPaths.length})`
                                  : "加入技能库"}
                              </button>
                              <button
                                type="button"
                                disabled={busy || selectedPaths.length === 0}
                                onClick={() =>
                                  void runCollectFlow(source.sourceId, selectedPaths, true)
                                }
                                className="ag-btn ag-btn--soft ag-btn--sm"
                              >
                                加入并去开启
                              </button>
                            </div>
                          </div>

                          <div className="ag-stack-sm">
                            {matchingSkills.map((skill) => {
                              const checked = selectedPaths.includes(skill.skillSubPath);
                              const hasDuplicateName =
                                (skillNameCounts.get(skill.skillName) ?? 0) > 1;
                              const checkboxLabel = hasDuplicateName
                                ? `选择收藏 ${skill.skillName} (${skill.skillSubPath})`
                                : `选择收藏 ${skill.skillName}`;
                              return (
                                <div
                                  key={`${source.sourceId}:${skill.skillSubPath}:${skill.skillName}`}
                                  className={`ag-subcard${checked ? " ag-subcard--selected" : ""}`}
                                >
                                  <div className="ag-row-between" style={{ gap: 10 }}>
                                    <label
                                      style={{
                                        display: "flex",
                                        alignItems: "flex-start",
                                        gap: 8,
                                        flex: 1,
                                        minWidth: 0,
                                        cursor: "pointer",
                                      }}
                                    >
                                      <input
                                        type="checkbox"
                                        aria-label={checkboxLabel}
                                        checked={checked}
                                        onChange={() =>
                                          toggleSourceSkillSelection(
                                            source.sourceId,
                                            skill.skillSubPath,
                                          )
                                        }
                                        style={{ marginTop: 3, accentColor: "var(--ag-primary)" }}
                                      />
                                      <div style={{ minWidth: 0 }}>
                                        <div
                                          className="ag-row"
                                          style={{ gap: 8, flexWrap: "wrap" }}
                                        >
                                          <span
                                            className="ag-mono"
                                            style={{ fontWeight: 600, fontSize: 13.5 }}
                                          >
                                            {skill.skillName}
                                          </span>
                                          {skill.alreadyCollected ? (
                                            <StatusBadge tone="success">已加入技能库</StatusBadge>
                                          ) : null}
                                        </div>
                                        {skill.description ? (
                                          <div
                                            className="ag-secondary"
                                            style={{ fontSize: 12.5, marginTop: 2 }}
                                          >
                                            {skill.description}
                                          </div>
                                        ) : null}
                                        <div
                                          className="ag-muted ag-mono ag-break-all"
                                          style={{ marginTop: 2, fontSize: 11.5 }}
                                        >
                                          {skill.skillSubPath}
                                        </div>
                                      </div>
                                    </label>

                                    <div className="ag-row" style={{ flexShrink: 0 }}>
                                      {skill.alreadyCollected ? (
                                        onNavigateToLibrary ? (
                                          <button
                                            type="button"
                                            onClick={onNavigateToLibrary}
                                            className="ag-btn ag-btn--sm"
                                          >
                                            去技能库查看
                                          </button>
                                        ) : null
                                      ) : (
                                        <button
                                          type="button"
                                          disabled={busy}
                                          onClick={() =>
                                            void runCollectFlow(
                                              source.sourceId,
                                              [skill.skillSubPath],
                                              false,
                                            )
                                          }
                                          className="ag-btn ag-btn--sm ag-btn--soft"
                                        >
                                          立即加入
                                        </button>
                                      )}
                                    </div>
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        </>
                      )}
                    </div>
                  ) : null}
                </div>
              );
            })}
          </div>
        )}
      </section>

      {pendingRiskCollect ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="外部技能安全风险确认"
          className="ag-modal-backdrop"
        >
          <div className="ag-modal ag-modal--lg">
            <h3 className="ag-modal__title">收藏前安全体检拦截：发现高风险操作</h3>
            <p className="ag-secondary" style={{ margin: 0 }}>
              在您勾选的技能中检测到了可能泄露密钥或执行危险远程命令的内容。为保护您的电脑，默认已阻止入库：
            </p>
            <div className="ag-stack-sm">
              {pendingRiskCollect.plan.items
                .filter((item) => item.audit?.highestLevel === "security")
                .map((item) => (
                  <div
                    key={`${item.skillName}:${item.skillSubPath}`}
                    className="ag-banner ag-banner--danger ag-banner--stack"
                  >
                    <strong>{item.skillName}</strong>
                    <ul style={{ margin: 0, paddingLeft: 18, fontSize: 12.5 }}>
                      {(item.audit?.issues ?? []).map((iss) => (
                        <li key={`${iss.ruleId}:${iss.file}:${iss.line ?? 0}:${iss.message}`}>
                          <strong>{iss.title}</strong>（<code>{iss.file}</code>
                          {iss.line ? ` 第 ${iss.line} 行` : ""}）：{iss.message}
                        </li>
                      ))}
                    </ul>
                  </div>
                ))}
            </div>

            <label
              className="ag-banner ag-banner--danger"
              style={{ cursor: "pointer", justifyContent: "flex-start" }}
            >
              <input
                type="checkbox"
                aria-label="我已知悉上述安全风险，仅作为只读内容收藏"
                checked={ackSecurityRisk}
                onChange={(e) => setAckSecurityRisk(e.target.checked)}
              />
              <span>
                我已知悉上述安全风险，仅作为只读内容收藏（入库后会挂红色风险提示且不自动开启）
              </span>
            </label>

            <div className="ag-modal__footer">
              <button
                type="button"
                disabled={busy}
                onClick={() => setPendingRiskCollect(null)}
                className="ag-btn"
              >
                取消收藏
              </button>
              <button
                type="button"
                disabled={busy || !ackSecurityRisk}
                onClick={() =>
                  void runCollectFlow(
                    pendingRiskCollect.sourceIdOrLocator,
                    pendingRiskCollect.skillSubPaths,
                    pendingRiskCollect.navigateAfter,
                    true,
                  )
                }
                className="ag-btn ag-btn--warning"
              >
                确认作为只读参考收藏
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {pendingRemoveSource ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="确认移除来源"
          className="ag-modal-backdrop"
        >
          <div className="ag-modal ag-modal--sm">
            <h3 className="ag-modal__title">确认移除该来源？</h3>
            <p className="ag-secondary" style={{ margin: 0, fontSize: 13 }}>
              仅从「我的来源」列表中移除此记录并清空对应待加入列表——
              <strong>绝不会删除</strong>您的本地文件夹或代码仓库，也
              <strong>不会影响</strong>已经加入技能库的技能。
            </p>
            <div className="ag-subcard ag-mono ag-break-all" style={{ fontSize: 12 }}>
              {pendingRemoveSource.locator}
              {pendingRemoveSource.defaultRef ? ` (${pendingRemoveSource.defaultRef})` : ""}
              {pendingRemoveSource.rootSubPath ? ` / ${pendingRemoveSource.rootSubPath}` : ""}
            </div>
            <div className="ag-modal__footer">
              <button
                type="button"
                disabled={busy}
                onClick={() => setPendingRemoveSource(null)}
                className="ag-btn"
              >
                取消
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleConfirmRemoveSource()}
                className="ag-btn ag-btn--danger"
              >
                确认移除来源
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {importModalOpen ? (
        <ShareImportModal
          onClose={() => setImportModalOpen(false)}
          onImported={async (importedAssets) => {
            setImportModalOpen(false);
            setStatusMessage(
              `已导入 ${importedAssets.length} 项技能 [${importedAssets.map((a) => a.skillName).join(", ")}] 至我的技能库（尚未在任何工具中自动开启）`,
            );
            await loadSourcesAndDiscoveries();
            await onDataMutated();
          }}
        />
      ) : null}
    </div>
  );
}
