import type {
  AssetId,
  AssetManifestEntry,
  RegisteredLibrary,
  SourceId,
  SourceRecord,
  SourceType,
} from "@skill-studio/shared";
import { type FormEvent, type ReactElement, useCallback, useEffect, useRef, useState } from "react";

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
  readonly items: Array<{
    readonly skillName: string;
    readonly description: string;
    readonly skillSubPath: string;
    readonly treeSha256: string;
    readonly sameNameExistingAssetIds: AssetId[];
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

export interface SourcesViewProps {
  readonly activeLibrary: RegisteredLibrary | null;
  readonly onDataMutated: () => Promise<void>;
  readonly onNavigateToAgents: (focusedAssetId?: AssetId) => void;
}

export function SourcesView(props: SourcesViewProps): ReactElement {
  const { activeLibrary, onDataMutated, onNavigateToAgents } = props;

  const [locatorInput, setLocatorInput] = useState("");
  const [defaultRefInput, setDefaultRefInput] = useState("");
  const [followChecked, setFollowChecked] = useState(true);

  const [sources, setSources] = useState<SourceRecord[]>([]);
  const [discoveries, setDiscoveries] = useState<SourceDiscoveryItem[]>([]);

  // Active source candidate list for selective checkbox collection
  const [activeCandidateLocator, setActiveCandidateLocator] = useState<string | null>(null);
  const [candidateSkills, setCandidateSkills] = useState<DiscoveredSourceSkillItem[]>([]);
  const [selectedSubPaths, setSelectedSubPaths] = useState<string[]>([]);

  const [busy, setBusy] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const loadReqSeqRef = useRef(0);

  const loadSourcesAndDiscoveries = useCallback(async () => {
    const reqSeq = ++loadReqSeqRef.current;
    if (!activeLibrary) {
      setSources([]);
      setDiscoveries([]);
      return;
    }
    const [sourcesResp, discResp] = await Promise.all([
      window.skillStudio.invoke<SourceRecord[]>("source:list"),
      window.skillStudio.invoke<SourceDiscoveryItem[]>("source:listDiscoveries"),
    ]);
    if (reqSeq !== loadReqSeqRef.current) {
      return;
    }
    if (sourcesResp.ok && sourcesResp.data) {
      setSources(sourcesResp.data);
    }
    if (discResp.ok && discResp.data) {
      setDiscoveries(discResp.data);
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
      title: "选择本地 Skill 来源目录",
      allowCreate: false,
    });
    if (resp.ok && resp.data && !resp.data.canceled && resp.data.directoryPath) {
      setLocatorInput(resp.data.directoryPath);
    }
  }

  async function handleInspectOnly(): Promise<void> {
    const trimmed = locatorInput.trim();
    if (!trimmed) {
      setErrorMessage("请输入 GitHub 仓库地址或本地目录路径");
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
        setErrorMessage(resp.error?.message ?? "来源解析失败");
        return;
      }
      setActiveCandidateLocator(resp.data.normalizedLocator);
      setCandidateSkills(resp.data.discoveredSkills);
      setSelectedSubPaths([]);
      setStatusMessage(
        `已只读解析来源 "${resp.data.normalizedLocator}"：发现 ${resp.data.discoveredSkills.length} 项可用 Skill（尚未登记或收藏）`,
      );
    } finally {
      setBusy(false);
    }
  }

  async function handleAddSourceSubmit(event: FormEvent): Promise<void> {
    event.preventDefault();
    const trimmed = locatorInput.trim();
    if (!trimmed) {
      setErrorMessage("请输入 GitHub 仓库地址或本地目录路径");
      return;
    }
    setErrorMessage(null);
    setStatusMessage(null);
    setBusy(true);
    try {
      const resp = await window.skillStudio.invoke<AddSourceResponse>("source:add", {
        locator: trimmed,
        followed: followChecked,
        ...(defaultRefInput.trim() ? { defaultRef: defaultRefInput.trim() } : {}),
      });
      if (!resp.ok || !resp.data) {
        setErrorMessage(resp.error?.message ?? "登记来源失败");
        return;
      }
      setActiveCandidateLocator(resp.data.source.sourceId);
      setCandidateSkills(resp.data.discoveredSkills);
      setSelectedSubPaths([]);
      setLocatorInput("");
      setDefaultRefInput("");
      setStatusMessage(
        `已登记来源 ${resp.data.source.locator}（${resp.data.source.followed ? "已开启关注" : "未关注"}），发现 ${resp.data.discoveredSkills.length} 项 Skill，可按需勾选收藏（尚未自动收藏或启用）`,
      );
      await loadSourcesAndDiscoveries();
      await onDataMutated();
    } finally {
      setBusy(false);
    }
  }

  async function handleInspectRegisteredSource(source: SourceRecord): Promise<void> {
    setErrorMessage(null);
    setBusy(true);
    try {
      const resp = await window.skillStudio.invoke<InspectSourceResponse>("source:inspectLocator", {
        locator: source.locator,
        ...(source.defaultRef ? { defaultRef: source.defaultRef } : {}),
        ...(source.rootSubPath ? { rootSubPath: source.rootSubPath } : {}),
      });
      if (!resp.ok || !resp.data) {
        setErrorMessage(resp.error?.message ?? "加载来源可用列表失败");
        return;
      }
      setActiveCandidateLocator(source.sourceId);
      setCandidateSkills(resp.data.discoveredSkills);
      setSelectedSubPaths([]);
    } finally {
      setBusy(false);
    }
  }

  function toggleSkillSelection(skillSubPath: string): void {
    setSelectedSubPaths((prev) =>
      prev.includes(skillSubPath)
        ? prev.filter((subPath) => subPath !== skillSubPath)
        : [...prev, skillSubPath],
    );
  }

  async function handleExecuteCollect(navigateAfter: boolean): Promise<void> {
    if (!activeCandidateLocator || selectedSubPaths.length === 0) {
      setErrorMessage("请至少勾选一项要收藏的 Skill");
      return;
    }
    setErrorMessage(null);
    setStatusMessage(null);
    setBusy(true);
    try {
      const planResp = await window.skillStudio.invoke<CollectPlanResponse>("collect:plan", {
        sourceIdOrLocator: activeCandidateLocator,
        skillSubPaths: selectedSubPaths,
      });
      if (!planResp.ok || !planResp.data) {
        setErrorMessage(planResp.error?.message ?? "生成收藏预览计划失败");
        return;
      }
      const execResp = await window.skillStudio.invoke<CollectExecuteResponse>("collect:execute", {
        sourceIdOrLocator: activeCandidateLocator,
        skillSubPaths: selectedSubPaths,
        planDigest: planResp.data.planDigest,
      });
      if (!execResp.ok || !execResp.data) {
        setErrorMessage(execResp.error?.message ?? "执行收藏失败");
        return;
      }

      const collectedNames = execResp.data.assets.map((a) => a.skillName).join(", ");
      const warningNote =
        planResp.data.warnings.length > 0 ? `（${planResp.data.warnings.join("；")}）` : "";
      setStatusMessage(
        `已收藏 ${execResp.data.assets.length} 项 Skill [${collectedNames}] 至个人资产库，所有宿主目录保持 0 写入${warningNote}`,
      );
      setSelectedSubPaths([]);
      await loadSourcesAndDiscoveries();
      await onDataMutated();

      if (navigateAfter) {
        onNavigateToAgents(execResp.data.assets[0]?.assetId);
      }
    } finally {
      setBusy(false);
    }
  }

  async function handleCollectSingleDiscovery(item: SourceDiscoveryItem): Promise<void> {
    setErrorMessage(null);
    setStatusMessage(null);
    setBusy(true);
    try {
      const planResp = await window.skillStudio.invoke<CollectPlanResponse>("collect:plan", {
        sourceIdOrLocator: item.sourceId,
        skillSubPaths: [item.skillSubPath],
      });
      if (!planResp.ok || !planResp.data) {
        setErrorMessage(planResp.error?.message ?? "收藏预览失败");
        return;
      }
      const execResp = await window.skillStudio.invoke<CollectExecuteResponse>("collect:execute", {
        sourceIdOrLocator: item.sourceId,
        skillSubPaths: [item.skillSubPath],
        planDigest: planResp.data.planDigest,
      });
      if (!execResp.ok || !execResp.data) {
        setErrorMessage(execResp.error?.message ?? "收藏失败");
        return;
      }
      setStatusMessage(`已从关注发现列表收藏 Skill: ${item.skillName}`);
      await loadSourcesAndDiscoveries();
      await onDataMutated();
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
        setErrorMessage(resp.error?.message ?? "刷新关注来源失败");
        return;
      }
      ++loadReqSeqRef.current;
      setDiscoveries(resp.data.uncollectedDiscoveries);
      setStatusMessage(
        `已刷新 ${resp.data.refreshedSourceIds.length} 个关注来源，当前共有 ${resp.data.uncollectedDiscoveries.length} 项未收藏新发现`,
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
        setErrorMessage(resp.error?.message ?? "切换关注状态失败");
        return;
      }
      setStatusMessage(
        nextFollowed
          ? `已恢复关注来源：${source.locator}`
          : `已取消关注来源：${source.locator}（此前已收藏资产仍在更新中心受管）`,
      );
      await loadSourcesAndDiscoveries();
    } finally {
      setBusy(false);
    }
  }

  if (!activeLibrary) {
    return (
      <div
        style={{
          backgroundColor: "#ffffff",
          border: "1px solid #e2e8f0",
          borderRadius: 10,
          padding: 20,
        }}
      >
        <p style={{ margin: 0, color: "#475569" }}>
          尚未激活本地个人资产库，请先在“概览”页创建或关联资产库后再管理来源与收藏。
        </p>
      </div>
    );
  }

  const candidateNameCounts = new Map<string, number>();
  for (const candidate of candidateSkills) {
    candidateNameCounts.set(
      candidate.skillName,
      (candidateNameCounts.get(candidate.skillName) ?? 0) + 1,
    );
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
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

      {/* Add & Inspect Source */}
      <section
        aria-label="添加与识别来源"
        style={{
          backgroundColor: "#ffffff",
          border: "1px solid #e2e8f0",
          borderRadius: 10,
          padding: 18,
        }}
      >
        <h2 style={{ margin: "0 0 8px", fontSize: 17 }}>添加 GitHub 仓库或本地目录来源</h2>
        <p style={{ margin: "0 0 14px", fontSize: 13, color: "#64748b" }}>
          关注、收藏与宿主启用三步解耦：添加来源绝不自动导入全部 Skill，也不写入任何宿主目录。
        </p>

        <form
          onSubmit={(e) => void handleAddSourceSubmit(e)}
          style={{ display: "flex", flexDirection: "column", gap: 12 }}
        >
          <div style={{ display: "flex", gap: 8 }}>
            <input
              aria-label="来源地址"
              type="text"
              value={locatorInput}
              onChange={(e) => setLocatorInput(e.target.value)}
              placeholder="https://github.com/owner/repo 或 /path/to/local-skills"
              style={{
                flex: 1,
                padding: "8px 10px",
                borderRadius: 6,
                border: "1px solid #cbd5e1",
                fontSize: 14,
              }}
            />
            <button
              type="button"
              onClick={() => void handlePickLocalDir()}
              style={{
                padding: "8px 12px",
                borderRadius: 6,
                border: "1px solid #cbd5e1",
                backgroundColor: "#f8fafc",
                cursor: "pointer",
              }}
            >
              选择本地目录...
            </button>
            <input
              aria-label="分支或 Tag"
              type="text"
              value={defaultRefInput}
              onChange={(e) => setDefaultRefInput(e.target.value)}
              placeholder="分支/Tag（可选）"
              style={{
                width: 150,
                padding: "8px 10px",
                borderRadius: 6,
                border: "1px solid #cbd5e1",
                fontSize: 13,
              }}
            />
          </div>

          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <label style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 13 }}>
              <input
                type="checkbox"
                checked={followChecked}
                onChange={(e) => setFollowChecked(e.target.checked)}
              />
              <span>关注该来源（后续新增未收藏 Skill 进入新发现列表）</span>
            </label>

            <div style={{ display: "flex", gap: 8 }}>
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleInspectOnly()}
                style={{
                  padding: "8px 14px",
                  borderRadius: 6,
                  border: "1px solid #cbd5e1",
                  backgroundColor: "#ffffff",
                  cursor: "pointer",
                  fontSize: 13,
                }}
              >
                仅识别可用 Skill
              </button>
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
                  fontSize: 13,
                }}
              >
                登记来源
              </button>
            </div>
          </div>
        </form>
      </section>

      {/* Selective Checkbox Collection Panel */}
      {activeCandidateLocator && candidateSkills.length > 0 ? (
        <section
          aria-label="按需勾选收藏面板"
          style={{
            backgroundColor: "#ffffff",
            border: "1px solid #bfdbfe",
            borderRadius: 10,
            padding: 18,
            display: "flex",
            flexDirection: "column",
            gap: 12,
          }}
        >
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <div>
              <h2 style={{ margin: 0, fontSize: 16 }}>
                按需勾选收藏（来源: {activeCandidateLocator}）
              </h2>
              <div style={{ fontSize: 12, color: "#64748b", marginTop: 2 }}>
                已勾选 {selectedSubPaths.length} / {candidateSkills.length}{" "}
                项（同名资产将自动分配独立 assetId 并存）
              </div>
            </div>
            <div style={{ display: "flex", gap: 8 }}>
              <button
                type="button"
                disabled={busy || selectedSubPaths.length === 0}
                onClick={() => void handleExecuteCollect(false)}
                style={{
                  padding: "8px 14px",
                  borderRadius: 6,
                  border: "none",
                  backgroundColor: "#1d4ed8",
                  color: "#ffffff",
                  fontWeight: 600,
                  cursor: "pointer",
                  fontSize: 13,
                }}
              >
                收藏所选 Skill
              </button>
              <button
                type="button"
                disabled={busy || selectedSubPaths.length === 0}
                onClick={() => void handleExecuteCollect(true)}
                style={{
                  padding: "8px 14px",
                  borderRadius: 6,
                  border: "1px solid #1d4ed8",
                  backgroundColor: "#eff6ff",
                  color: "#1d4ed8",
                  fontWeight: 600,
                  cursor: "pointer",
                  fontSize: 13,
                }}
              >
                收藏并前往启用
              </button>
            </div>
          </div>

          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            {candidateSkills.map((skill) => {
              const checked = selectedSubPaths.includes(skill.skillSubPath);
              const hasDuplicateName = (candidateNameCounts.get(skill.skillName) ?? 0) > 1;
              const checkboxLabel = hasDuplicateName
                ? `选择收藏 ${skill.skillName} (${skill.skillSubPath})`
                : `选择收藏 ${skill.skillName}`;
              return (
                <label
                  key={`${skill.skillSubPath}:${skill.skillName}`}
                  style={{
                    display: "flex",
                    alignItems: "flex-start",
                    gap: 10,
                    padding: "10px 12px",
                    borderRadius: 8,
                    border: checked ? "1px solid #1d4ed8" : "1px solid #e2e8f0",
                    backgroundColor: checked ? "#eff6ff" : "#f8fafc",
                    cursor: "pointer",
                  }}
                >
                  <input
                    type="checkbox"
                    aria-label={checkboxLabel}
                    checked={checked}
                    onChange={() => toggleSkillSelection(skill.skillSubPath)}
                    style={{ marginTop: 3 }}
                  />
                  <div>
                    <div style={{ fontWeight: 600, fontSize: 14 }}>
                      {skill.skillName}{" "}
                      <span style={{ fontWeight: 400, fontSize: 12, color: "#64748b" }}>
                        ({skill.skillSubPath})
                      </span>
                    </div>
                    {skill.description ? (
                      <div style={{ fontSize: 12, color: "#475569", marginTop: 2 }}>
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

      {/* Registered Sources List */}
      <section
        aria-label="已登记来源列表"
        style={{
          backgroundColor: "#ffffff",
          border: "1px solid #e2e8f0",
          borderRadius: 10,
          padding: 18,
          display: "flex",
          flexDirection: "column",
          gap: 12,
        }}
      >
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <h2 style={{ margin: 0, fontSize: 16 }}>已登记来源（{sources.length}）</h2>
          <button
            type="button"
            disabled={busy}
            onClick={() => void handleRefreshDiscoveries()}
            style={{
              padding: "6px 12px",
              borderRadius: 6,
              border: "1px solid #cbd5e1",
              backgroundColor: "#ffffff",
              cursor: "pointer",
              fontSize: 13,
            }}
          >
            刷新关注发现
          </button>
        </div>

        {sources.length === 0 ? (
          <p style={{ margin: 0, fontSize: 13, color: "#64748b" }}>尚未登记任何外部或本地来源。</p>
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            {sources.map((source) => (
              <div
                key={source.sourceId}
                style={{
                  border: "1px solid #e2e8f0",
                  borderRadius: 8,
                  padding: "10px 12px",
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  gap: 12,
                }}
              >
                <div>
                  <div style={{ fontWeight: 600, fontSize: 14 }}>{source.locator}</div>
                  <div style={{ fontSize: 12, color: "#64748b", marginTop: 2 }}>
                    类型: {source.type === "github" ? "GitHub 仓库" : "本地目录"} · 状态:{" "}
                    {source.followed ? "关注中" : "已取消关注"}
                    {source.defaultRef ? ` · 分支: ${source.defaultRef}` : ""}
                  </div>
                </div>
                <div style={{ display: "flex", gap: 8 }}>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleInspectRegisteredSource(source)}
                    style={{
                      padding: "6px 10px",
                      borderRadius: 6,
                      border: "1px solid #cbd5e1",
                      backgroundColor: "#ffffff",
                      cursor: "pointer",
                      fontSize: 12,
                    }}
                  >
                    选择收藏项
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleToggleFollow(source)}
                    style={{
                      padding: "6px 10px",
                      borderRadius: 6,
                      border: "1px solid #cbd5e1",
                      backgroundColor: "#f8fafc",
                      cursor: "pointer",
                      fontSize: 12,
                    }}
                  >
                    {source.followed ? "取消关注" : "开启关注"}
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Followed Sources New Discoveries */}
      <section
        aria-label="关注来源新发现列表"
        style={{
          backgroundColor: "#ffffff",
          border: "1px solid #e2e8f0",
          borderRadius: 10,
          padding: 18,
          display: "flex",
          flexDirection: "column",
          gap: 10,
        }}
      >
        <h2 style={{ margin: 0, fontSize: 16 }}>
          已关注来源未收藏新发现（{discoveries.length} 项）
        </h2>
        {discoveries.length === 0 ? (
          <p style={{ margin: 0, fontSize: 13, color: "#64748b" }}>
            当前已关注来源暂无尚未收藏的新增 Skill。
          </p>
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            {discoveries.map((disc) => (
              <div
                key={`${disc.sourceId}:${disc.skillSubPath}:${disc.skillName}`}
                style={{
                  border: "1px solid #e2e8f0",
                  borderRadius: 8,
                  padding: "10px 12px",
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  gap: 12,
                }}
              >
                <div>
                  <div style={{ fontWeight: 600, fontSize: 14 }}>{disc.skillName}</div>
                  <div style={{ fontSize: 12, color: "#64748b", marginTop: 2 }}>
                    来源: {disc.sourceLocator} ({disc.skillSubPath})
                  </div>
                </div>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleCollectSingleDiscovery(disc)}
                  style={{
                    padding: "6px 12px",
                    borderRadius: 6,
                    border: "none",
                    backgroundColor: "#1d4ed8",
                    color: "#ffffff",
                    cursor: "pointer",
                    fontSize: 12,
                  }}
                >
                  收藏此项
                </button>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
