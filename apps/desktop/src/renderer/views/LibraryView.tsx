import type {
  AssetId,
  AssetKind,
  HostEnablementEvaluation,
  RegisteredLibrary,
} from "@skill-studio/shared";
import { type FormEvent, type ReactElement, useCallback, useEffect, useRef, useState } from "react";
import { ExternalInstallationsPanel } from "../components/ExternalAdoptModal";
import { SkillEditorPanel } from "../components/SkillEditorPanel";
import { type SemanticBadgeTone, StatusBadge, StudioIcon } from "../components/StudioIcons";
import type { EnrichedAssetViewItem } from "./OverviewView";

type LibraryFilterTab =
  "all" | "native" | "external" | "adapted" | "composite" | "unmanaged-external" | "archived";

interface AssetDetailResponse extends EnrichedAssetViewItem {
  readonly activeEnablements: HostEnablementEvaluation[];
  readonly referencedByWorkflows: Array<{
    readonly workflowAssetId: AssetId;
    readonly workflowSkillName: string;
    readonly slotKey: string;
  }>;
}

interface RemoveAssetPlanResponse {
  readonly libraryId: string;
  readonly assetId: AssetId;
  readonly skillName: string;
  readonly kind: AssetKind;
  readonly canRemove: boolean;
  readonly blockingEnablements: Array<{
    readonly hostId: string;
    readonly scope: string;
    readonly installPath: string;
  }>;
  readonly blockingWorkflows: Array<{
    readonly workflowAssetId: AssetId;
    readonly workflowSkillName: string;
    readonly slotKey: string;
  }>;
  readonly filesToRemove: string[];
  readonly planDigest: string;
}

const FILTER_TABS: ReadonlyArray<{ id: LibraryFilterTab; label: string }> = [
  { id: "all", label: "全部" },
  { id: "native", label: "自研" },
  { id: "external", label: "第三方" },
  { id: "adapted", label: "本地改编" },
  { id: "composite", label: "组合工作流" },
  { id: "unmanaged-external", label: "外部安装" },
  { id: "archived", label: "已归档" },
];

const KIND_LABELS: Readonly<Record<AssetKind, string>> = {
  native: "自研",
  adapted: "本地改编",
  external: "第三方原版（只读）",
  composite: "组合工作流",
};

const KIND_TONES: Readonly<Record<AssetKind, SemanticBadgeTone>> = {
  native: "primary",
  adapted: "accent",
  external: "warning",
  composite: "primary",
};

export interface LibraryViewProps {
  readonly activeLibrary: RegisteredLibrary | null;
  readonly initialSelectedAssetId?: AssetId | null;
  readonly onDataMutated: () => Promise<void>;
}

export function LibraryView(props: LibraryViewProps): ReactElement {
  const { activeLibrary, initialSelectedAssetId, onDataMutated } = props;

  const [filterTab, setFilterTab] = useState<LibraryFilterTab>("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("");

  const [assets, setAssets] = useState<EnrichedAssetViewItem[]>([]);
  const [selectedAssetId, setSelectedAssetId] = useState<AssetId | null>(
    initialSelectedAssetId ?? null,
  );
  const [selectedDetail, setSelectedDetail] = useState<AssetDetailResponse | null>(null);

  const [zhName, setZhName] = useState("");
  const [purposeSummary, setPurposeSummary] = useState("");
  const [category, setCategory] = useState("");
  const [tagsText, setTagsText] = useState("");
  const [notesMarkdown, setNotesMarkdown] = useState("");
  const [archiveDisableChecked, setArchiveDisableChecked] = useState(false);

  const [removePlan, setRemovePlan] = useState<RemoveAssetPlanResponse | null>(null);

  const [newSkillName, setNewSkillName] = useState("");
  const [newSkillDescription, setNewSkillDescription] = useState("");

  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const listReqSeqRef = useRef(0);
  const detailReqSeqRef = useRef(0);

  const loadAssets = useCallback(async () => {
    const reqSeq = ++listReqSeqRef.current;
    if (filterTab === "unmanaged-external") {
      return;
    }

    if (!activeLibrary) {
      setAssets([]);
      return;
    }

    const kindParam: AssetKind | undefined =
      filterTab === "native" ||
      filterTab === "external" ||
      filterTab === "adapted" ||
      filterTab === "composite"
        ? filterTab
        : undefined;

    const resp = await window.skillStudio.invoke<EnrichedAssetViewItem[]>("asset:list", {
      ...(kindParam ? { kind: kindParam } : {}),
      ...(searchQuery.trim() ? { search: searchQuery.trim() } : {}),
      ...(categoryFilter.trim() ? { category: categoryFilter.trim() } : {}),
      onlyArchived: filterTab === "archived",
      includeArchived: filterTab === "archived",
    });
    if (reqSeq !== listReqSeqRef.current) {
      return;
    }

    if (resp.ok && resp.data) {
      setAssets(resp.data);
    }
  }, [activeLibrary, categoryFilter, filterTab, searchQuery]);

  const loadSelectedDetail = useCallback(async (assetId: AssetId) => {
    const reqSeq = ++detailReqSeqRef.current;
    const resp = await window.skillStudio.invoke<AssetDetailResponse>("asset:getDetail", {
      assetId,
      recordView: true,
    });
    if (reqSeq !== detailReqSeqRef.current) {
      return;
    }
    if (resp.ok && resp.data) {
      setSelectedDetail(resp.data);
      setZhName(resp.data.personalMeta.zhName ?? "");
      setPurposeSummary(resp.data.personalMeta.purposeSummary ?? "");
      setCategory(resp.data.personalMeta.category ?? "");
      setTagsText(resp.data.personalMeta.tags.join(", "));
      setNotesMarkdown(resp.data.personalMeta.notesMarkdown ?? "");
      setArchiveDisableChecked(false);
    } else {
      setSelectedDetail(null);
    }
  }, []);

  useEffect(() => {
    void loadAssets();
  }, [loadAssets]);

  useEffect(() => {
    setSelectedAssetId(initialSelectedAssetId ?? null);
  }, [initialSelectedAssetId]);

  useEffect(() => {
    if (selectedAssetId && activeLibrary) {
      void loadSelectedDetail(selectedAssetId);
    } else {
      detailReqSeqRef.current++;
      setSelectedDetail(null);
    }
  }, [activeLibrary, loadSelectedDetail, selectedAssetId]);

  async function handleSavePersonalKnowledge(event: FormEvent): Promise<void> {
    event.preventDefault();
    if (!selectedDetail) return;
    setErrorMessage(null);
    setStatusMessage(null);

    const parsedTags = tagsText
      .split(/[,，]/)
      .map((t) => t.trim())
      .filter((t) => t.length > 0);

    const resp = await window.skillStudio.invoke("asset:updatePersonalMeta", {
      assetId: selectedDetail.asset.assetId,
      zhName,
      purposeSummary,
      category,
      tags: parsedTags,
      notesMarkdown,
    });

    if (!resp.ok) {
      setErrorMessage(resp.error?.message ?? "保存个人知识失败");
      return;
    }

    setStatusMessage("个人知识已保存");
    await loadAssets();
    await loadSelectedDetail(selectedDetail.asset.assetId);
    await onDataMutated();
  }

  async function handleArchiveToggle(): Promise<void> {
    if (!selectedDetail) return;
    setErrorMessage(null);
    setStatusMessage(null);

    const assetId = selectedDetail.asset.assetId;
    if (selectedDetail.personalMeta.isArchived) {
      const resp = await window.skillStudio.invoke("asset:unarchive", { assetId });
      if (!resp.ok) {
        setErrorMessage(resp.error?.message ?? "取消归档失败");
        return;
      }
      setStatusMessage("已恢复该资产至日常维护视图");
    } else {
      const resp = await window.skillStudio.invoke("asset:archive", {
        assetId,
        disableEnablements: archiveDisableChecked,
      });
      if (!resp.ok) {
        setErrorMessage(resp.error?.message ?? "归档失败");
        return;
      }
      setStatusMessage("已归档资产（完整保留内容与个人知识历史）");
    }

    await loadAssets();
    await loadSelectedDetail(assetId);
    await onDataMutated();
  }

  async function handleOpenRemovePlan(): Promise<void> {
    if (!selectedDetail) return;
    setErrorMessage(null);
    const resp = await window.skillStudio.invoke<RemoveAssetPlanResponse>("asset:planRemove", {
      assetId: selectedDetail.asset.assetId,
    });
    if (!resp.ok || !resp.data) {
      setErrorMessage(resp.error?.message ?? "生成移除预览计划失败");
      return;
    }
    setRemovePlan(resp.data);
  }

  async function handleConfirmExecuteRemove(): Promise<void> {
    if (!removePlan) return;
    setErrorMessage(null);
    const resp = await window.skillStudio.invoke("asset:executeRemove", {
      assetId: removePlan.assetId,
      planDigest: removePlan.planDigest,
    });
    if (!resp.ok) {
      setErrorMessage(resp.error?.message ?? "移除受管资产失败");
      return;
    }
    setStatusMessage(`已安全移除资产：${removePlan.skillName}`);
    setRemovePlan(null);
    setSelectedAssetId(null);
    setSelectedDetail(null);
    await loadAssets();
    await onDataMutated();
  }

  async function handleCreateNativeAsset(event: FormEvent): Promise<void> {
    event.preventDefault();
    setErrorMessage(null);
    setStatusMessage(null);
    const resp = await window.skillStudio.invoke<{
      asset: { assetId: AssetId; skillName: string; sourceRef: string };
    }>("asset:createNative", {
      skillName: newSkillName.trim(),
      kind: "native",
      authoringMode: "handwritten",
      ...(newSkillDescription.trim() ? { description: newSkillDescription.trim() } : {}),
    });
    if (!resp.ok || !resp.data) {
      setErrorMessage(resp.error?.message ?? "新建自研资产失败");
      return;
    }
    setStatusMessage(
      `已新建自研资产：${resp.data.asset.skillName}（${resp.data.asset.sourceRef}）`,
    );
    setNewSkillName("");
    setNewSkillDescription("");
    await loadAssets();
    setSelectedAssetId(resp.data.asset.assetId);
    await onDataMutated();
  }

  async function handleAssetForked(newAssetId: AssetId, sourceRef: string): Promise<void> {
    setStatusMessage(`已创建本地改编副本：${sourceRef}`);
    await loadAssets();
    setSelectedAssetId(newAssetId);
    await onDataMutated();
  }

  if (!activeLibrary && filterTab !== "unmanaged-external") {
    return (
      <div className="ag-card">
        <p className="ag-secondary" style={{ margin: 0 }}>
          尚未激活本地个人资产库，请先在“概览”页创建或关联资产库，或切换至“外部安装”分栏查看本机只读扫描结果。
        </p>
      </div>
    );
  }

  return (
    <div className="ag-library-workspace">
      <div className="ag-library-toolbar-stack">
        {errorMessage ? (
          <div role="alert" className="ag-banner ag-banner--danger">
            <span>{errorMessage}</span>
          </div>
        ) : null}

        {statusMessage ? (
          <output className="ag-banner ag-banner--success">{statusMessage}</output>
        ) : null}

        {activeLibrary ? (
          <form
            aria-label="新建自研资产"
            onSubmit={(e) => void handleCreateNativeAsset(e)}
            className="ag-card ag-card--compact"
          >
            <div className="ag-row">
              <input
                aria-label="新资产 Skill 名称"
                placeholder="新 Skill 名称（小写短横线）"
                value={newSkillName}
                onChange={(e) => setNewSkillName(e.target.value)}
                className="ag-input ag-mono"
                style={{ width: 220 }}
              />
              <input
                aria-label="新资产描述"
                placeholder="简要描述（可选）"
                value={newSkillDescription}
                onChange={(e) => setNewSkillDescription(e.target.value)}
                className="ag-input"
                style={{ flex: 1, minWidth: 180 }}
              />
              <button
                type="submit"
                disabled={newSkillName.trim().length === 0}
                className="ag-btn ag-btn--accent"
              >
                <StudioIcon name="plus" size={14} />
                <span>新建自研资产</span>
              </button>
            </div>
          </form>
        ) : null}

        <div className="ag-card ag-card--compact">
          <div className="ag-row-between">
            <div role="tablist" aria-label="技能资产分类筛选" className="ag-tabs">
              {FILTER_TABS.map((tab) => {
                const active = filterTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setFilterTab(tab.id)}
                    className={`ag-tab${active ? " ag-tab--active" : ""}`}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>

            <div className="ag-row" style={{ flex: 1, minWidth: 280, justifyContent: "flex-end" }}>
              <input
                aria-label="搜索技能资产"
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="搜索中文名称、标签、个人备注或英文名..."
                className="ag-input"
                style={{ flex: 1, minWidth: 200 }}
              />
              <input
                aria-label="按分类筛选"
                type="text"
                value={categoryFilter}
                onChange={(e) => setCategoryFilter(e.target.value)}
                placeholder="按个人分类过滤..."
                className="ag-input"
                style={{ width: 164 }}
              />
            </div>
          </div>
        </div>
      </div>

      {filterTab === "unmanaged-external" ? (
        <div className="ag-library-inspector" style={{ flex: 1 }}>
          <ExternalInstallationsPanel searchQuery={searchQuery} onDataMutated={onDataMutated} />
        </div>
      ) : (
        <div data-testid="library-split-workspace" className="ag-library-split">
          <section
            aria-label="受管技能资产列表"
            data-testid="library-master-list"
            className="ag-library-master"
          >
            {assets.length === 0 ? (
              <p className="ag-muted" style={{ margin: 8 }}>
                当前筛选条件下暂无匹配的技能资产。
              </p>
            ) : (
              assets.map((item) => {
                const isSelected = selectedAssetId === item.asset.assetId;
                return (
                  <button
                    key={item.asset.assetId}
                    type="button"
                    onClick={() => setSelectedAssetId(item.asset.assetId)}
                    className={`ag-asset-card${isSelected ? " ag-asset-card--selected" : ""}`}
                  >
                    <div className="ag-row-between">
                      <strong style={{ fontSize: 13.5 }}>
                        {item.personalMeta.zhName
                          ? `${item.personalMeta.zhName} (${item.asset.skillName})`
                          : item.asset.skillName}
                      </strong>
                      <StatusBadge tone={KIND_TONES[item.asset.kind]}>
                        {KIND_LABELS[item.asset.kind]}
                        {item.personalMeta.isArchived ? " · 已归档" : ""}
                      </StatusBadge>
                    </div>

                    {item.personalMeta.purposeSummary ? (
                      <div className="ag-secondary" style={{ fontSize: 12.5 }}>
                        {item.personalMeta.purposeSummary}
                      </div>
                    ) : null}

                    <div className="ag-muted">
                      {item.personalMeta.category ? `分类: ${item.personalMeta.category} · ` : ""}
                      {item.personalMeta.tags.length > 0
                        ? `标签: ${item.personalMeta.tags.join(" / ")}`
                        : "暂无标签"}
                    </div>
                  </button>
                );
              })
            )}
          </section>

          <div data-testid="library-inspector-pane" className="ag-library-inspector">
            {!selectedDetail ? (
              <div className="ag-empty-state">
                <StudioIcon name="library" size={26} />
                <strong style={{ color: "var(--ag-fg)", fontSize: 14.5 }}>
                  从左侧列表选择一项技能资产
                </strong>
                <span className="ag-muted">
                  可在右侧独立工作台内同屏维护个人中文知识备注、浏览文件树、编辑预览 SKILL.md
                  并发布稳定快照。
                </span>
              </div>
            ) : (
              <>
                <aside aria-label="资产详情与个人知识抽屉" className="ag-card">
                  <div className="ag-section-header">
                    <div>
                      <h2 className="ag-section-title" style={{ fontSize: 16 }}>
                        {selectedDetail.personalMeta.zhName || selectedDetail.asset.skillName}
                      </h2>
                      <div className="ag-muted" style={{ marginTop: 3 }}>
                        英文名: <code>{selectedDetail.asset.skillName}</code> · ID:{" "}
                        <code>{selectedDetail.asset.assetId}</code>
                      </div>
                    </div>

                    <div className="ag-row">
                      <StatusBadge tone={KIND_TONES[selectedDetail.asset.kind]}>
                        {KIND_LABELS[selectedDetail.asset.kind]}
                      </StatusBadge>
                      <StatusBadge
                        tone={
                          selectedDetail.asset.authoringMode === "readonly" ? "warning" : "success"
                        }
                      >
                        {selectedDetail.asset.authoringMode === "readonly"
                          ? "只读原版（个人知识独立保存）"
                          : "可编辑源码资产"}
                      </StatusBadge>
                      <StatusBadge
                        tone={
                          selectedDetail.reviewRecord.verifiedInvocationState === "unknown"
                            ? "neutral"
                            : "success"
                        }
                      >
                        调用记录：
                        {selectedDetail.reviewRecord.verifiedInvocationState === "unknown"
                          ? "未知（无宿主实证）"
                          : `已核实 (${selectedDetail.reviewRecord.lastVerifiedInvokedAt ?? ""})`}
                      </StatusBadge>
                    </div>
                  </div>

                  <form
                    aria-label="个人知识维护表单"
                    onSubmit={(e) => void handleSavePersonalKnowledge(e)}
                    className="ag-stack-sm"
                  >
                    <div className="ag-grid-2">
                      <label className="ag-field">
                        <span className="ag-field__label">中文名称</span>
                        <input
                          aria-label="中文名称"
                          type="text"
                          value={zhName}
                          onChange={(e) => setZhName(e.target.value)}
                          className="ag-input"
                        />
                      </label>

                      <label className="ag-field">
                        <span className="ag-field__label">个人分类</span>
                        <input
                          aria-label="个人分类"
                          type="text"
                          value={category}
                          onChange={(e) => setCategory(e.target.value)}
                          className="ag-input"
                        />
                      </label>
                    </div>

                    <div className="ag-grid-2">
                      <label className="ag-field">
                        <span className="ag-field__label">用途说明</span>
                        <input
                          aria-label="用途说明"
                          type="text"
                          value={purposeSummary}
                          onChange={(e) => setPurposeSummary(e.target.value)}
                          className="ag-input"
                        />
                      </label>

                      <label className="ag-field">
                        <span className="ag-field__label">标签（逗号分隔）</span>
                        <input
                          aria-label="标签"
                          type="text"
                          value={tagsText}
                          onChange={(e) => setTagsText(e.target.value)}
                          placeholder="例如：审查, 核心规范"
                          className="ag-input"
                        />
                      </label>
                    </div>

                    <label className="ag-field">
                      <span className="ag-field__label">个人维护备注</span>
                      <textarea
                        aria-label="个人维护备注"
                        rows={3}
                        value={notesMarkdown}
                        onChange={(e) => setNotesMarkdown(e.target.value)}
                        className="ag-textarea"
                      />
                    </label>

                    <div className="ag-row-between" style={{ paddingTop: 4 }}>
                      <div className="ag-row">
                        <button type="submit" className="ag-btn ag-btn--primary">
                          保存个人知识
                        </button>
                      </div>

                      <div className="ag-row">
                        {!selectedDetail.personalMeta.isArchived ? (
                          <label className="ag-checkbox-label">
                            <input
                              type="checkbox"
                              checked={archiveDisableChecked}
                              onChange={(e) => setArchiveDisableChecked(e.target.checked)}
                            />
                            <span>归档并同时停用宿主启用项</span>
                          </label>
                        ) : null}

                        <button
                          type="button"
                          onClick={() => void handleArchiveToggle()}
                          className="ag-btn"
                        >
                          <StudioIcon name="archive" size={13} />
                          <span>
                            {selectedDetail.personalMeta.isArchived ? "取消归档" : "归档资产"}
                          </span>
                        </button>

                        <button
                          type="button"
                          onClick={() => void handleOpenRemovePlan()}
                          className="ag-btn ag-btn--danger-outline"
                        >
                          <StudioIcon name="trash" size={13} />
                          <span>移除资产...</span>
                        </button>
                      </div>
                    </div>
                  </form>
                </aside>

                <SkillEditorPanel
                  key={selectedDetail.asset.assetId}
                  assetId={selectedDetail.asset.assetId}
                  skillName={selectedDetail.asset.skillName}
                  kind={selectedDetail.asset.kind}
                  authoringMode={selectedDetail.asset.authoringMode}
                  onAssetForked={handleAssetForked}
                  onMutated={onDataMutated}
                />
              </>
            )}
          </div>
        </div>
      )}

      {removePlan ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="移除受管资产确认"
          className="ag-modal-backdrop"
        >
          <div className="ag-modal">
            <h3 className="ag-modal__title">
              移除受管资产预览：<code>{removePlan.skillName}</code>
            </h3>

            {!removePlan.canRemove ? (
              <div className="ag-banner ag-banner--danger ag-banner--stack">
                <strong>当前无法移除（活跃启用或工作流依赖保护阻断）：</strong>
                {removePlan.blockingEnablements.length > 0 ? (
                  <ul style={{ margin: "4px 0 0", paddingLeft: 18 }}>
                    {removePlan.blockingEnablements.map((item) => (
                      <li key={item.installPath}>
                        仍在宿主启用：{item.hostId} (<code>{item.installPath}</code>)
                      </li>
                    ))}
                  </ul>
                ) : null}
                {removePlan.blockingWorkflows.length > 0 ? (
                  <ul style={{ margin: "4px 0 0", paddingLeft: 18 }}>
                    {removePlan.blockingWorkflows.map((wf) => (
                      <li key={`${wf.workflowAssetId}:${wf.slotKey}`}>
                        仍被组合工作流引用：{wf.workflowSkillName} (
                        <code>{wf.workflowAssetId}</code>)
                      </li>
                    ))}
                  </ul>
                ) : null}
              </div>
            ) : (
              <div className="ag-subcard">
                <p className="ag-secondary" style={{ margin: 0 }}>
                  预检通过（无活跃宿主启用、无组合工作流反向引用），将清理以下受管目录与元数据：
                </p>
                <ul style={{ margin: 0, paddingLeft: 18 }}>
                  {removePlan.filesToRemove.map((f) => (
                    <li key={f} className="ag-mono ag-break-all" style={{ fontSize: 12 }}>
                      {f}
                    </li>
                  ))}
                </ul>
              </div>
            )}

            <div className="ag-modal__footer">
              <button type="button" onClick={() => setRemovePlan(null)} className="ag-btn">
                取消
              </button>
              {removePlan.canRemove ? (
                <button
                  type="button"
                  onClick={() => void handleConfirmExecuteRemove()}
                  className="ag-btn ag-btn--danger"
                >
                  确认永久移除
                </button>
              ) : null}
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
