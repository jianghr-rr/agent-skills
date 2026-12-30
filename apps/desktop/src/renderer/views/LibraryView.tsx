import type {
  AssetId,
  AssetKind,
  HostEnablementEvaluation,
  RegisteredLibrary,
} from "@skill-studio/shared";
import { type FormEvent, type ReactElement, useCallback, useEffect, useRef, useState } from "react";
import { ExternalInstallationsPanel } from "../components/ExternalAdoptModal";
import { SkillEditorPanel } from "../components/SkillEditorPanel";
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

  // Personal knowledge editor fields
  const [zhName, setZhName] = useState("");
  const [purposeSummary, setPurposeSummary] = useState("");
  const [category, setCategory] = useState("");
  const [tagsText, setTagsText] = useState("");
  const [notesMarkdown, setNotesMarkdown] = useState("");
  const [archiveDisableChecked, setArchiveDisableChecked] = useState(false);

  // Controlled removal modal state
  const [removePlan, setRemovePlan] = useState<RemoveAssetPlanResponse | null>(null);

  // New native asset form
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
      <div
        style={{
          backgroundColor: "#ffffff",
          border: "1px solid #e2e8f0",
          borderRadius: 10,
          padding: 20,
        }}
      >
        <p style={{ margin: 0, color: "#475569" }}>
          尚未激活本地个人资产库，请先在“概览”页创建或关联资产库，或切换至“外部安装”分栏查看本机只读扫描结果。
        </p>
      </div>
    );
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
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

      {activeLibrary ? (
        <form
          aria-label="新建自研资产"
          onSubmit={(e) => void handleCreateNativeAsset(e)}
          style={{
            backgroundColor: "#ffffff",
            border: "1px solid #e2e8f0",
            borderRadius: 10,
            padding: 12,
            display: "flex",
            gap: 8,
            alignItems: "center",
          }}
        >
          <input
            aria-label="新资产 Skill 名称"
            placeholder="新 Skill 名称（小写短横线）"
            value={newSkillName}
            onChange={(e) => setNewSkillName(e.target.value)}
            style={{ padding: "6px 8px", borderRadius: 6, border: "1px solid #cbd5e1", width: 220 }}
          />
          <input
            aria-label="新资产描述"
            placeholder="简要描述"
            value={newSkillDescription}
            onChange={(e) => setNewSkillDescription(e.target.value)}
            style={{ flex: 1, padding: "6px 8px", borderRadius: 6, border: "1px solid #cbd5e1" }}
          />
          <button
            type="submit"
            disabled={newSkillName.trim().length === 0}
            style={{
              padding: "7px 12px",
              borderRadius: 6,
              border: "none",
              backgroundColor: "#0f766e",
              color: "#ffffff",
              cursor: "pointer",
              fontSize: 13,
            }}
          >
            新建自研资产
          </button>
        </form>
      ) : null}

      {/* Filter Tabs + Search Bar */}
      <div
        style={{
          backgroundColor: "#ffffff",
          border: "1px solid #e2e8f0",
          borderRadius: 10,
          padding: 14,
          display: "flex",
          flexDirection: "column",
          gap: 12,
        }}
      >
        <div
          role="tablist"
          aria-label="技能资产分类筛选"
          style={{ display: "flex", gap: 6, flexWrap: "wrap" }}
        >
          {FILTER_TABS.map((tab) => {
            const active = filterTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setFilterTab(tab.id)}
                style={{
                  padding: "6px 12px",
                  borderRadius: 6,
                  border: "1px solid #cbd5e1",
                  backgroundColor: active ? "#1d4ed8" : "#ffffff",
                  color: active ? "#ffffff" : "#334155",
                  cursor: "pointer",
                  fontSize: 13,
                }}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        <div style={{ display: "flex", gap: 10 }}>
          <input
            aria-label="搜索技能资产"
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="搜索中文名称、标签、个人备注或英文名..."
            style={{
              flex: 1,
              padding: "8px 10px",
              borderRadius: 6,
              border: "1px solid #cbd5e1",
              fontSize: 14,
            }}
          />
          <input
            aria-label="按分类筛选"
            type="text"
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            placeholder="按个人分类过滤..."
            style={{
              width: 180,
              padding: "8px 10px",
              borderRadius: 6,
              border: "1px solid #cbd5e1",
              fontSize: 14,
            }}
          />
        </div>
      </div>

      {/* Main Master-Detail Content */}
      {filterTab === "unmanaged-external" ? (
        <ExternalInstallationsPanel searchQuery={searchQuery} onDataMutated={onDataMutated} />
      ) : (
        <div
          style={{
            display: "grid",
            gridTemplateColumns: selectedDetail ? "1fr 420px" : "1fr",
            gap: 16,
          }}
        >
          <section
            aria-label="受管技能资产列表"
            style={{
              backgroundColor: "#ffffff",
              border: "1px solid #e2e8f0",
              borderRadius: 10,
              padding: 16,
              display: "flex",
              flexDirection: "column",
              gap: 10,
            }}
          >
            {assets.length === 0 ? (
              <p style={{ margin: 0, color: "#64748b", fontSize: 14 }}>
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
                    style={{
                      textAlign: "left",
                      padding: "12px 14px",
                      borderRadius: 8,
                      border: isSelected ? "2px solid #1d4ed8" : "1px solid #e2e8f0",
                      backgroundColor: isSelected ? "#eff6ff" : "#ffffff",
                      cursor: "pointer",
                    }}
                  >
                    <div style={{ display: "flex", justifyContent: "space-between", gap: 8 }}>
                      <strong style={{ fontSize: 15 }}>
                        {item.personalMeta.zhName
                          ? `${item.personalMeta.zhName} (${item.asset.skillName})`
                          : item.asset.skillName}
                      </strong>
                      <span style={{ fontSize: 12, color: "#475569" }}>
                        {KIND_LABELS[item.asset.kind]}
                        {item.personalMeta.isArchived ? " · 已归档" : ""}
                      </span>
                    </div>
                    {item.personalMeta.purposeSummary ? (
                      <div style={{ fontSize: 13, color: "#334155", marginTop: 4 }}>
                        {item.personalMeta.purposeSummary}
                      </div>
                    ) : null}
                    <div style={{ fontSize: 12, color: "#64748b", marginTop: 6 }}>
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

          {selectedDetail ? (
            <aside
              aria-label="资产详情与个人知识抽屉"
              style={{
                backgroundColor: "#ffffff",
                border: "1px solid #e2e8f0",
                borderRadius: 10,
                padding: 18,
                display: "flex",
                flexDirection: "column",
                gap: 14,
              }}
            >
              <div>
                <h2 style={{ margin: 0, fontSize: 17 }}>
                  {selectedDetail.personalMeta.zhName || selectedDetail.asset.skillName}
                </h2>
                <div style={{ fontSize: 12, color: "#64748b", marginTop: 4 }}>
                  英文名: {selectedDetail.asset.skillName} · ID: {selectedDetail.asset.assetId}
                </div>
                <div style={{ fontSize: 12, color: "#475569", marginTop: 2 }}>
                  权限边界:{" "}
                  {selectedDetail.asset.authoringMode === "readonly"
                    ? "只读原版（个人知识独立保存，不受上游升级覆盖）"
                    : "可编辑源码资产"}
                </div>
                <div style={{ fontSize: 12, color: "#475569", marginTop: 2 }}>
                  调用记录：
                  {selectedDetail.reviewRecord.verifiedInvocationState === "unknown"
                    ? "未知（无宿主实证）"
                    : `已核实 (${selectedDetail.reviewRecord.lastVerifiedInvokedAt ?? ""})`}
                </div>
              </div>

              <form
                aria-label="个人知识维护表单"
                onSubmit={(e) => void handleSavePersonalKnowledge(e)}
                style={{ display: "flex", flexDirection: "column", gap: 10 }}
              >
                <label style={{ display: "flex", flexDirection: "column", gap: 4, fontSize: 13 }}>
                  <span>中文名称</span>
                  <input
                    aria-label="中文名称"
                    type="text"
                    value={zhName}
                    onChange={(e) => setZhName(e.target.value)}
                    style={{ padding: "6px 8px", borderRadius: 6, border: "1px solid #cbd5e1" }}
                  />
                </label>

                <label style={{ display: "flex", flexDirection: "column", gap: 4, fontSize: 13 }}>
                  <span>用途说明</span>
                  <input
                    aria-label="用途说明"
                    type="text"
                    value={purposeSummary}
                    onChange={(e) => setPurposeSummary(e.target.value)}
                    style={{ padding: "6px 8px", borderRadius: 6, border: "1px solid #cbd5e1" }}
                  />
                </label>

                <label style={{ display: "flex", flexDirection: "column", gap: 4, fontSize: 13 }}>
                  <span>个人分类</span>
                  <input
                    aria-label="个人分类"
                    type="text"
                    value={category}
                    onChange={(e) => setCategory(e.target.value)}
                    style={{ padding: "6px 8px", borderRadius: 6, border: "1px solid #cbd5e1" }}
                  />
                </label>

                <label style={{ display: "flex", flexDirection: "column", gap: 4, fontSize: 13 }}>
                  <span>标签（逗号分隔）</span>
                  <input
                    aria-label="标签"
                    type="text"
                    value={tagsText}
                    onChange={(e) => setTagsText(e.target.value)}
                    placeholder="例如：审查, 核心规范"
                    style={{ padding: "6px 8px", borderRadius: 6, border: "1px solid #cbd5e1" }}
                  />
                </label>

                <label style={{ display: "flex", flexDirection: "column", gap: 4, fontSize: 13 }}>
                  <span>个人维护备注</span>
                  <textarea
                    aria-label="个人维护备注"
                    rows={4}
                    value={notesMarkdown}
                    onChange={(e) => setNotesMarkdown(e.target.value)}
                    style={{ padding: "6px 8px", borderRadius: 6, border: "1px solid #cbd5e1" }}
                  />
                </label>

                <button
                  type="submit"
                  style={{
                    padding: "8px 12px",
                    borderRadius: 6,
                    border: "none",
                    backgroundColor: "#1d4ed8",
                    color: "#ffffff",
                    fontWeight: 600,
                    cursor: "pointer",
                  }}
                >
                  保存个人知识
                </button>
              </form>

              <div
                style={{
                  borderTop: "1px solid #e2e8f0",
                  paddingTop: 12,
                  display: "flex",
                  flexDirection: "column",
                  gap: 10,
                }}
              >
                {!selectedDetail.personalMeta.isArchived ? (
                  <label style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 13 }}>
                    <input
                      type="checkbox"
                      checked={archiveDisableChecked}
                      onChange={(e) => setArchiveDisableChecked(e.target.checked)}
                    />
                    <span>归档并同时停用宿主启用项</span>
                  </label>
                ) : null}

                <div style={{ display: "flex", gap: 8 }}>
                  <button
                    type="button"
                    onClick={() => void handleArchiveToggle()}
                    style={{
                      flex: 1,
                      padding: "7px 10px",
                      borderRadius: 6,
                      border: "1px solid #cbd5e1",
                      backgroundColor: "#f8fafc",
                      cursor: "pointer",
                      fontSize: 13,
                    }}
                  >
                    {selectedDetail.personalMeta.isArchived ? "取消归档" : "归档资产"}
                  </button>

                  <button
                    type="button"
                    onClick={() => void handleOpenRemovePlan()}
                    style={{
                      padding: "7px 10px",
                      borderRadius: 6,
                      border: "1px solid #fecaca",
                      backgroundColor: "#fef2f2",
                      color: "#b91c1c",
                      cursor: "pointer",
                      fontSize: 13,
                    }}
                  >
                    移除资产...
                  </button>
                </div>
              </div>
            </aside>
          ) : null}
        </div>
      )}

      {selectedDetail && filterTab !== "unmanaged-external" ? (
        <SkillEditorPanel
          key={selectedDetail.asset.assetId}
          assetId={selectedDetail.asset.assetId}
          skillName={selectedDetail.asset.skillName}
          kind={selectedDetail.asset.kind}
          authoringMode={selectedDetail.asset.authoringMode}
          onAssetForked={handleAssetForked}
          onMutated={onDataMutated}
        />
      ) : null}

      {/* Controlled Two-Step Removal Preview Modal */}
      {removePlan ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="移除受管资产确认"
          style={{
            position: "fixed",
            inset: 0,
            backgroundColor: "rgba(15, 23, 42, 0.45)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            padding: 20,
          }}
        >
          <div
            style={{
              backgroundColor: "#ffffff",
              borderRadius: 10,
              padding: 20,
              maxWidth: 520,
              width: "100%",
              display: "flex",
              flexDirection: "column",
              gap: 12,
            }}
          >
            <h3 style={{ margin: 0, fontSize: 17 }}>移除受管资产预览：{removePlan.skillName}</h3>

            {!removePlan.canRemove ? (
              <div
                style={{
                  padding: 12,
                  borderRadius: 8,
                  backgroundColor: "#fef2f2",
                  border: "1px solid #fecaca",
                  color: "#991b1b",
                  fontSize: 13,
                }}
              >
                <strong>当前无法移除（活跃启用或工作流依赖保护阻断）：</strong>
                {removePlan.blockingEnablements.length > 0 ? (
                  <ul style={{ margin: "6px 0 0", paddingLeft: 18 }}>
                    {removePlan.blockingEnablements.map((item) => (
                      <li key={item.installPath}>
                        仍在宿主启用：{item.hostId} ({item.installPath})
                      </li>
                    ))}
                  </ul>
                ) : null}
                {removePlan.blockingWorkflows.length > 0 ? (
                  <ul style={{ margin: "6px 0 0", paddingLeft: 18 }}>
                    {removePlan.blockingWorkflows.map((wf) => (
                      <li key={`${wf.workflowAssetId}:${wf.slotKey}`}>
                        仍被组合工作流引用：{wf.workflowSkillName} ({wf.workflowAssetId})
                      </li>
                    ))}
                  </ul>
                ) : null}
              </div>
            ) : (
              <div style={{ fontSize: 13, color: "#334155" }}>
                <p style={{ margin: "0 0 6px" }}>
                  预检通过（无活跃宿主启用、无组合工作流反向引用），将清理以下受管目录与元数据：
                </p>
                <ul style={{ margin: 0, paddingLeft: 18 }}>
                  {removePlan.filesToRemove.map((f) => (
                    <li key={f} style={{ wordBreak: "break-all" }}>
                      {f}
                    </li>
                  ))}
                </ul>
              </div>
            )}

            <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
              <button
                type="button"
                onClick={() => setRemovePlan(null)}
                style={{
                  padding: "7px 14px",
                  borderRadius: 6,
                  border: "1px solid #cbd5e1",
                  backgroundColor: "#ffffff",
                  cursor: "pointer",
                }}
              >
                取消
              </button>
              {removePlan.canRemove ? (
                <button
                  type="button"
                  onClick={() => void handleConfirmExecuteRemove()}
                  style={{
                    padding: "7px 14px",
                    borderRadius: 6,
                    border: "none",
                    backgroundColor: "#dc2626",
                    color: "#ffffff",
                    fontWeight: 600,
                    cursor: "pointer",
                  }}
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
