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

  const [activeCandidateLocator, setActiveCandidateLocator] = useState<string | null>(null);
  const [candidateSkills, setCandidateSkills] = useState<DiscoveredSourceSkillItem[]>([]);
  const [selectedSubPaths, setSelectedSubPaths] = useState<string[]>([]);

  const [pendingRiskCollect, setPendingRiskCollect] = useState<PendingSecurityCollectState | null>(
    null,
  );
  const [ackSecurityRisk, setAckSecurityRisk] = useState(false);
  const [importModalOpen, setImportModalOpen] = useState(false);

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
        setErrorMessage(resp.error?.message ?? "来源识别失败");
        return;
      }
      setActiveCandidateLocator(resp.data.normalizedLocator);
      setCandidateSkills(resp.data.discoveredSkills);
      setSelectedSubPaths([]);
      setStatusMessage(
        `已识别来源 "${resp.data.normalizedLocator}"：发现 ${resp.data.discoveredSkills.length} 项技能（尚未收藏或开启）`,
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
        `已添加来源 ${resp.data.source.locator}（${resp.data.source.followed ? "已开启关注" : "未关注"}），发现 ${resp.data.discoveredSkills.length} 项技能，请按需勾选收藏`,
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
        setErrorMessage(resp.error?.message ?? "加载来源技能列表失败");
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

  async function runCollectFlow(
    sourceIdOrLocator: string,
    skillSubPaths: string[],
    navigateAfter: boolean,
    acknowledgeSecurityRisks = false,
  ): Promise<void> {
    setErrorMessage(null);
    setStatusMessage(null);
    setBusy(true);
    try {
      const planResp = await window.skillStudio.invoke<CollectPlanResponse>("collect:plan", {
        sourceIdOrLocator,
        skillSubPaths,
        acknowledgeSecurityRisks,
      });
      if (!planResp.ok || !planResp.data) {
        setErrorMessage(planResp.error?.message ?? "收藏前安全体检失败");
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
        setErrorMessage(execResp.error?.message ?? "收藏技能失败");
        return;
      }

      setPendingRiskCollect(null);
      setAckSecurityRisk(false);
      const collectedNames = execResp.data.assets.map((a) => a.skillName).join(", ");
      const warningNote = plan.warnings.length > 0 ? `（${plan.warnings.join("；")}）` : "";
      setStatusMessage(
        `已收藏 ${execResp.data.assets.length} 项 Skill [${collectedNames}] 至我的技能库（尚未在任何 AI 工具中自动开启）${warningNote}`,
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

  async function handleExecuteCollect(navigateAfter: boolean): Promise<void> {
    if (!activeCandidateLocator || selectedSubPaths.length === 0) {
      setErrorMessage("请至少勾选一项要收藏的技能");
      return;
    }
    await runCollectFlow(activeCandidateLocator, selectedSubPaths, navigateAfter, false);
  }

  async function handleCollectSingleDiscovery(item: SourceDiscoveryItem): Promise<void> {
    await runCollectFlow(item.sourceId, [item.skillSubPath], false, false);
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
        `已刷新 ${resp.data.refreshedSourceIds.length} 个关注来源，当前共有 ${resp.data.uncollectedDiscoveries.length} 项未收藏的新技能`,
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
          : `已取消关注来源：${source.locator}（之前收藏的技能仍可在更新中心检查更新）`,
      );
      await loadSourcesAndDiscoveries();
    } finally {
      setBusy(false);
    }
  }

  if (!activeLibrary) {
    return (
      <div className="ag-card">
        <p className="ag-secondary" style={{ margin: 0 }}>
          尚未打开本地技能库，请先在“概览”页创建或打开技能库后再添加来源与收藏技能。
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
    <div className="ag-stack">
      {errorMessage ? (
        <div role="alert" className="ag-banner ag-banner--danger">
          <span>{errorMessage}</span>
        </div>
      ) : null}

      {statusMessage ? (
        <output className="ag-banner ag-banner--success">{statusMessage}</output>
      ) : null}

      <section aria-label="添加与识别来源" className="ag-card">
        <div className="ag-section-header">
          <div>
            <h2 className="ag-section-title">添加 GitHub 仓库、本地文件夹或导入技能包</h2>
            <p className="ag-section-subtitle">
              关注、收藏与在工具里开启分三步独立控制：添加来源绝不会一股脑塞进您的工具目录，所有技能入库前都会先做安全体检。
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
              style={{ width: 150 }}
            />
          </div>

          <div className="ag-row-between">
            <label className="ag-checkbox-label">
              <input
                type="checkbox"
                checked={followChecked}
                onChange={(e) => setFollowChecked(e.target.checked)}
              />
              <span>关注该来源（以后仓库新增了技能会提醒您，不会自动安装）</span>
            </label>

            <div className="ag-row">
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleInspectOnly()}
                className="ag-btn"
              >
                仅识别可用 Skill
              </button>
              <button type="submit" disabled={busy} className="ag-btn ag-btn--primary">
                登记来源
              </button>
            </div>
          </div>
        </form>
      </section>

      {activeCandidateLocator && candidateSkills.length > 0 ? (
        <section aria-label="按需勾选收藏面板" className="ag-card ag-card--accent">
          <div className="ag-section-header">
            <div>
              <h2 className="ag-section-title">按需勾选要收进技能库的项</h2>
              <p className="ag-section-subtitle">
                已勾选 {selectedSubPaths.length} / {candidateSkills.length}{" "}
                项（就算和库里已有技能重名，也会安全并存、不会互相覆盖）
              </p>
            </div>
            <div className="ag-row">
              <button
                type="button"
                disabled={busy || selectedSubPaths.length === 0}
                onClick={() => void handleExecuteCollect(false)}
                className="ag-btn ag-btn--primary"
              >
                收藏所选 Skill
              </button>
              <button
                type="button"
                disabled={busy || selectedSubPaths.length === 0}
                onClick={() => void handleExecuteCollect(true)}
                className="ag-btn ag-btn--soft"
              >
                收藏并前往启用
              </button>
            </div>
          </div>

          <div className="ag-stack-sm">
            {candidateSkills.map((skill) => {
              const checked = selectedSubPaths.includes(skill.skillSubPath);
              const hasDuplicateName = (candidateNameCounts.get(skill.skillName) ?? 0) > 1;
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
                    onChange={() => toggleSkillSelection(skill.skillSubPath)}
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
        <div className="ag-row-between">
          <h2 className="ag-section-title">已登记来源（{sources.length}）</h2>
          <button
            type="button"
            disabled={busy}
            onClick={() => void handleRefreshDiscoveries()}
            className="ag-btn ag-btn--sm"
          >
            <StudioIcon name="refresh" size={13} />
            <span>刷新关注发现</span>
          </button>
        </div>

        {sources.length === 0 ? (
          <p className="ag-muted" style={{ margin: 0 }}>
            还没有添加任何 GitHub 仓库或本地文件夹来源。
          </p>
        ) : (
          <div className="ag-stack-sm">
            {sources.map((source) => (
              <div key={source.sourceId} className="ag-subcard">
                <div className="ag-row-between">
                  <div>
                    <div className="ag-mono ag-break-all" style={{ fontWeight: 600, fontSize: 13 }}>
                      {source.locator}
                    </div>
                    <div className="ag-row" style={{ marginTop: 5 }}>
                      <StatusBadge tone="neutral" dot={false}>
                        {source.type === "github" ? "GitHub 仓库" : "本地文件夹"}
                      </StatusBadge>
                      <StatusBadge tone={source.followed ? "success" : "neutral"}>
                        {source.followed ? "关注中" : "已取消关注"}
                      </StatusBadge>
                      {source.defaultRef ? (
                        <StatusBadge tone="primary" dot={false} mono>
                          分支: {source.defaultRef}
                        </StatusBadge>
                      ) : null}
                    </div>
                  </div>
                  <div className="ag-row">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleInspectRegisteredSource(source)}
                      className="ag-btn ag-btn--sm"
                    >
                      选择收藏项
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleToggleFollow(source)}
                      className="ag-btn ag-btn--sm"
                    >
                      {source.followed ? "取消关注" : "开启关注"}
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      <section aria-label="关注来源新发现列表" className="ag-card">
        <h2 className="ag-section-title">关注来源里尚未收藏的新技能（{discoveries.length} 项）</h2>
        {discoveries.length === 0 ? (
          <p className="ag-muted" style={{ margin: 0 }}>
            当前已关注来源暂无尚未收藏的新技能。
          </p>
        ) : (
          <div className="ag-stack-sm">
            {discoveries.map((disc) => (
              <div
                key={`${disc.sourceId}:${disc.skillSubPath}:${disc.skillName}`}
                className="ag-subcard"
              >
                <div className="ag-row-between">
                  <div>
                    <div className="ag-mono" style={{ fontWeight: 600, fontSize: 13.5 }}>
                      {disc.skillName}
                    </div>
                    <div className="ag-muted ag-mono" style={{ marginTop: 2 }}>
                      来源: {disc.sourceLocator} ({disc.skillSubPath})
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleCollectSingleDiscovery(disc)}
                    className="ag-btn ag-btn--primary ag-btn--sm"
                  >
                    收藏此项
                  </button>
                </div>
              </div>
            ))}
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
