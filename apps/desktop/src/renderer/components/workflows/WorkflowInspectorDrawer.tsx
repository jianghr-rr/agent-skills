import type {
  AssetId,
  AssetManifestEntry,
  PortableDependencySlot,
  WorkflowStage,
} from "@skill-studio/shared";
import { type ReactElement, useEffect, useRef, useState } from "react";
import { StatusBadge, StudioIcon } from "../StudioIcons";
import { TechnicalDetailsDisclosure } from "../TechnicalDetailsDisclosure";
import { StudioSelect, type StudioSelectOption } from "../ui";
import {
  AUTHORING_MODE_LABELS,
  DEFAULT_CHINESE_STOP_CONDITION,
  formatAssetOptionMeta,
  type PendingSlotBindings,
  parseMultilineItems,
  resolveSlotVisualState,
  type WorkflowCanvasSelection,
  type WorkflowDagReportView,
  type WorkflowDocumentView,
} from "./workflow-types";

export interface WorkflowInspectorDrawerProps {
  readonly doc: WorkflowDocumentView;
  readonly dagReport: WorkflowDagReportView | null;
  readonly allAssets: readonly AssetManifestEntry[];
  readonly selection: WorkflowCanvasSelection;
  readonly editDescription: string;
  readonly editSlots: readonly PortableDependencySlot[];
  readonly editStages: readonly WorkflowStage[];
  readonly pendingBindings: PendingSlotBindings;
  readonly selectedCandidateBySlot: Readonly<Record<string, AssetId>>;
  readonly onChangeDescription: (next: string) => void;
  readonly onQuickAddLibraryAsset: (asset: AssetManifestEntry) => void;
  readonly onManualAddUncollectedSkill: (input: {
    readonly skillName: string;
    readonly sourceHint?: string;
  }) => boolean;
  readonly onRemoveSlot: (slotKey: string) => void;
  readonly onSelectCandidateForSlot: (slotKey: string, targetAssetId: AssetId) => void;
  readonly onConfirmBindSlot: (slotKey: string) => Promise<void>;
  readonly onUpdateStageAt: (stageIndex: number, patch: Partial<WorkflowStage>) => void;
  readonly onQuickPickAssetForStage: (stageIndex: number, asset: AssetManifestEntry) => void;
  readonly onMoveStage: (fromIdx: number, toIdx: number) => void;
  readonly onDeleteStage: (stageIndex: number) => void;
  readonly onOpenInLibrary?: () => void;
}

export function WorkflowInspectorDrawer(props: WorkflowInspectorDrawerProps): ReactElement {
  const {
    doc,
    dagReport,
    allAssets,
    selection,
    editDescription,
    editSlots,
    editStages,
    pendingBindings,
    selectedCandidateBySlot,
    onChangeDescription,
    onQuickAddLibraryAsset,
    onManualAddUncollectedSkill,
    onRemoveSlot,
    onSelectCandidateForSlot,
    onConfirmBindSlot,
    onUpdateStageAt,
    onQuickPickAssetForStage,
    onMoveStage,
    onDeleteStage,
    onOpenInLibrary,
  } = props;

  const [manualOpen, setManualOpen] = useState(false);
  const [manualSkillName, setManualSkillName] = useState("");
  const [manualSourceHint, setManualSourceHint] = useState("");
  const [ioExpanded, setIoExpanded] = useState(false);
  const slotCardRefs = useRef<Record<string, HTMLElement | null>>({});

  const focusedHandwrittenSlotKey =
    selection.kind === "handwritten-slot" ? selection.slotKey : null;

  useEffect(() => {
    if (!focusedHandwrittenSlotKey) {
      return;
    }
    const targetEl = slotCardRefs.current[focusedHandwrittenSlotKey];
    targetEl?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [focusedHandwrittenSlotKey]);

  const selectableLibraryAssets = allAssets.filter((a) => a.assetId !== doc.asset.assetId);

  const quickAddOptions: StudioSelectOption[] = [
    { value: "", label: "从技能库选择并添加子技能..." },
    ...selectableLibraryAssets.map((asset) => ({
      value: asset.assetId,
      label: asset.skillName,
      description: formatAssetOptionMeta(asset),
    })),
  ];

  function handleQuickSelectLibrarySkill(selectedAssetId: string): void {
    if (!selectedAssetId) {
      return;
    }
    const asset = selectableLibraryAssets.find((a) => a.assetId === selectedAssetId);
    if (!asset) {
      return;
    }
    onQuickAddLibraryAsset(asset);
  }

  function handleManualAddClick(): void {
    const trimmedSkill = manualSkillName.trim();
    const trimmedHint = manualSourceHint.trim();
    if (!trimmedSkill) {
      return;
    }
    const ok = onManualAddUncollectedSkill({
      skillName: trimmedSkill,
      ...(trimmedHint ? { sourceHint: trimmedHint } : {}),
    });
    if (ok) {
      setManualSkillName("");
      setManualSourceHint("");
    }
  }

  function renderDependencyManagerSection(): ReactElement {
    return (
      <div className="ag-stack-sm">
        <div className="ag-row-between">
          <strong style={{ fontSize: 13 }}>用到的子技能（{editSlots.length}）</strong>
        </div>

        <StudioSelect
          aria-label="从技能库选择子技能"
          value=""
          onValueChange={handleQuickSelectLibrarySkill}
          options={quickAddOptions}
        />

        {editSlots.length === 0 ? (
          <p className="ag-muted" style={{ margin: 0, fontSize: 12 }}>
            暂未添加子技能。可直接从上方下拉列表点选技能库中已有的技能。
          </p>
        ) : (
          <div className="ag-stack-sm">
            {editSlots.map((slot) => {
              const persistedRes =
                dagReport?.slotResolutions.find(
                  (r) => r.slotKey === slot.slotKey && r.expectedSkillName === slot.skillName,
                ) ?? null;
              const matchingCandidates = selectableLibraryAssets.filter(
                (a) => a.skillName === slot.skillName,
              );
              const visualState = resolveSlotVisualState({
                slot,
                dagReport,
                pendingBindings,
                allAssets: selectableLibraryAssets,
              });
              const isFocused = focusedHandwrittenSlotKey === slot.slotKey;
              const showVersionPicker =
                persistedRes !== null &&
                matchingCandidates.length > 0 &&
                (matchingCandidates.length >= 2 ||
                  persistedRes.status === "UNBOUND_AMBIGUOUS" ||
                  persistedRes.status === "BROKEN_BINDING");

              return (
                <section
                  key={slot.slotKey}
                  ref={(el) => {
                    slotCardRefs.current[slot.slotKey] = el;
                  }}
                  aria-label={`子技能 ${slot.skillName}`}
                  className={`ag-wf-slot-card${isFocused ? " ag-wf-slot-card--focused" : ""}`}
                >
                  <div className="ag-row-between">
                    <div className="ag-row" style={{ gap: 6, minWidth: 0 }}>
                      <span
                        aria-hidden="true"
                        className={`ag-wf-traffic-dot ag-wf-traffic-dot--${visualState.traffic}`}
                      />
                      <code style={{ fontWeight: 600 }}>{slot.skillName}</code>
                    </div>
                    <button
                      type="button"
                      aria-label={`移除子技能 ${slot.skillName}`}
                      onClick={() => onRemoveSlot(slot.slotKey)}
                      className="ag-btn ag-btn--sm"
                      style={{ padding: "2px 8px", fontSize: 11.5 }}
                    >
                      移除
                    </button>
                  </div>

                  <div className="ag-row" style={{ gap: 6 }}>
                    <StatusBadge tone={visualState.tone}>{visualState.label}</StatusBadge>
                  </div>

                  {slot.sourceHint ? (
                    <div className="ag-muted ag-break-all" style={{ fontSize: 11.5 }}>
                      推荐来源：{slot.sourceHint}
                    </div>
                  ) : null}

                  {showVersionPicker ? (
                    <div className="ag-stack-sm" style={{ marginTop: 2 }}>
                      <StudioSelect
                        aria-label={`选择 ${slot.skillName} 的版本`}
                        value={
                          selectedCandidateBySlot[slot.slotKey] ??
                          matchingCandidates[0]?.assetId ??
                          ""
                        }
                        onValueChange={(nextId) =>
                          onSelectCandidateForSlot(slot.slotKey, nextId as AssetId)
                        }
                        options={matchingCandidates.map((cand) => ({
                          value: cand.assetId,
                          label: `${cand.skillName}（${formatAssetOptionMeta(cand)}）`,
                        }))}
                      />
                      <button
                        type="button"
                        onClick={() => void onConfirmBindSlot(slot.slotKey)}
                        className="ag-btn ag-btn--sm ag-btn--primary"
                      >
                        {persistedRes.status === "RESOLVED_BOUND"
                          ? "切换为此版本"
                          : "确认使用此版本"}
                      </button>
                    </div>
                  ) : null}
                </section>
              );
            })}
          </div>
        )}

        <div className="ag-wf-fold">
          <button
            type="button"
            aria-expanded={manualOpen}
            onClick={() => setManualOpen((prev) => !prev)}
            className="ag-wf-fold__trigger"
          >
            <span>高级：手动添加未入库技能</span>
            <span aria-hidden="true">{manualOpen ? "▴" : "▾"}</span>
          </button>

          {manualOpen ? (
            <div className="ag-wf-fold__body">
              <p className="ag-muted" style={{ margin: 0, fontSize: 11.5 }}>
                若某个依赖技能目前尚未收入本地技能库，可先在此声明名称与推荐获取地址。
              </p>
              <label className="ag-field">
                <span className="ag-field__label">技能英文名称</span>
                <input
                  aria-label="未入库技能名称"
                  placeholder="例如 code-reviewer"
                  value={manualSkillName}
                  onChange={(event) => setManualSkillName(event.target.value)}
                  className="ag-input ag-mono"
                />
              </label>
              <label className="ag-field">
                <span className="ag-field__label">推荐来源地址（可选）</span>
                <input
                  aria-label="推荐来源地址（可选）"
                  placeholder="例如 https://github.com/..."
                  value={manualSourceHint}
                  onChange={(event) => setManualSourceHint(event.target.value)}
                  className="ag-input ag-mono"
                />
              </label>
              <button
                type="button"
                disabled={!manualSkillName.trim()}
                onClick={handleManualAddClick}
                className="ag-btn ag-btn--sm"
              >
                添加到依赖清单
              </button>
            </div>
          ) : null}
        </div>
      </div>
    );
  }

  function renderTechnicalDisclosure(): ReactElement {
    const validationSummary = dagReport
      ? dagReport.valid
        ? "通过（无循环引用，依赖已就绪）"
        : dagReport.issues.map((item) => item.message).join("；") || "存在待处理依赖"
      : "";

    return (
      <TechnicalDetailsDisclosure
        items={[
          { label: "工作流编号", value: doc.asset.assetId },
          { label: "源码目录", value: doc.sourceDir },
          { label: "文档校验摘要", value: doc.diskSkillMdSha256 },
          ...(dagReport
            ? [
                {
                  label: "组合嵌套层级",
                  value: `${dagReport.compositeLayer} / 2 层`,
                },
                {
                  label: "依赖关系检查",
                  value: validationSummary,
                  mono: false,
                },
              ]
            : []),
        ]}
      />
    );
  }

  // Stage Node Inspector (Visual Mode)
  if (doc.authoringMode === "visual" && selection.kind === "stage") {
    const stageIndex = editStages.findIndex((s) => s.stageId === selection.stageId);
    const stage = stageIndex >= 0 ? editStages[stageIndex] : undefined;

    if (stage) {
      const addedSkillNames = new Set(editSlots.map((s) => s.skillName));
      const unaddedLibraryAssets = selectableLibraryAssets.filter((asset) => {
        // Keep assets whose exact assetId isn't already pending-bound, or whose skillName isn't added yet
        const alreadyPending = Object.values(pendingBindings).includes(asset.assetId);
        if (alreadyPending) {
          return false;
        }
        const sameNameCount = selectableLibraryAssets.filter(
          (cand) => cand.skillName === asset.skillName,
        ).length;
        return !addedSkillNames.has(asset.skillName) || sameNameCount > 1;
      });

      const stageSkillOptions: StudioSelectOption[] = [
        { value: "", label: "不调用子技能（仅执行本步说明）" },
        ...editSlots.map((slot, idx) => {
          const duplicateCount = editSlots.filter((s) => s.skillName === slot.skillName).length;
          const suffix = duplicateCount > 1 ? ` #${idx + 1}` : "";
          return {
            value: `slot:${slot.slotKey}`,
            label: `${slot.skillName}${suffix}`,
            description: "已添加的子技能",
          };
        }),
        ...unaddedLibraryAssets.map((asset) => ({
          value: `asset:${asset.assetId}`,
          label: `+ 从技能库选用：${asset.skillName}`,
          description: formatAssetOptionMeta(asset),
        })),
      ];

      const currentStageSkillValue = stage.dependencySlotKey
        ? `slot:${stage.dependencySlotKey}`
        : "";

      function handleStageSkillChange(selected: string): void {
        if (!selected) {
          onUpdateStageAt(stageIndex, { dependencySlotKey: "" });
          return;
        }
        if (selected.startsWith("slot:")) {
          const slotKey = selected.slice("slot:".length);
          onUpdateStageAt(stageIndex, { dependencySlotKey: slotKey });
          return;
        }
        if (selected.startsWith("asset:")) {
          const assetId = selected.slice("asset:".length);
          const asset = selectableLibraryAssets.find((a) => a.assetId === assetId);
          if (asset) {
            onQuickPickAssetForStage(stageIndex, asset);
          }
        }
      }

      const canDeleteStage = editStages.length > 1;

      return (
        <aside
          aria-label="节点属性配置"
          data-testid="workflow-inspector"
          className="ag-wf-inspector"
        >
          <div className="ag-wf-inspector__header">
            <div>
              <h3 className="ag-wf-inspector__title">步骤 #{stage.order} 配置</h3>
              <p className="ag-wf-inspector__subtitle">
                只专注编辑当前步骤的目标、调用技能与确认要求
              </p>
            </div>
            <div className="ag-row" style={{ gap: 4 }}>
              <button
                type="button"
                aria-label="上移步骤"
                title="将当前步骤前移一位"
                disabled={stageIndex === 0}
                onClick={() => onMoveStage(stageIndex, stageIndex - 1)}
                className="ag-btn ag-btn--sm"
              >
                <StudioIcon name="arrow-up" size={13} />
                <span>上移</span>
              </button>
              <button
                type="button"
                aria-label="下移步骤"
                title="将当前步骤后移一位"
                disabled={stageIndex === editStages.length - 1}
                onClick={() => onMoveStage(stageIndex, stageIndex + 1)}
                className="ag-btn ag-btn--sm"
              >
                <StudioIcon name="arrow-down" size={13} />
                <span>下移</span>
              </button>
              <button
                type="button"
                aria-label="删除步骤"
                title={canDeleteStage ? "删除当前步骤" : "工作流至少需要保留 1 个步骤"}
                disabled={!canDeleteStage}
                onClick={() => onDeleteStage(stageIndex)}
                className="ag-btn ag-btn--sm ag-btn--danger-outline"
              >
                <StudioIcon name="trash" size={13} />
              </button>
            </div>
          </div>

          <label className="ag-field">
            <span className="ag-field__label">步骤标题</span>
            <input
              aria-label="步骤标题"
              placeholder="例如：审查代码变更"
              value={stage.title}
              onChange={(event) => onUpdateStageAt(stageIndex, { title: event.target.value })}
              className="ag-input"
            />
          </label>

          <div className="ag-field">
            <span className="ag-field__label">调用的子技能（可选）</span>
            <StudioSelect
              aria-label="调用的子技能"
              value={currentStageSkillValue}
              onValueChange={handleStageSkillChange}
              options={stageSkillOptions}
            />
          </div>

          <label className="ag-field">
            <span className="ag-field__label">本步目标</span>
            <textarea
              aria-label="本步目标"
              rows={3}
              placeholder="清晰说明本步骤要达成的结果或判断标准"
              value={stage.goal}
              onChange={(event) => onUpdateStageAt(stageIndex, { goal: event.target.value })}
              className="ag-textarea"
            />
          </label>

          <div className="ag-subcard" style={{ padding: "10px 12px" }}>
            <div className="ag-row-between">
              <label className="ag-checkbox-label">
                <input
                  type="checkbox"
                  aria-label="需要人工确认"
                  checked={stage.requiresHumanConfirmation}
                  onChange={(event) =>
                    onUpdateStageAt(stageIndex, {
                      requiresHumanConfirmation: event.target.checked,
                    })
                  }
                />
                <span>完成本步后暂停，等待人工确认再继续</span>
              </label>
              <StatusBadge tone={stage.requiresHumanConfirmation ? "warning" : "neutral"}>
                {stage.requiresHumanConfirmation ? "⏸ 人工确认" : "自动下一步"}
              </StatusBadge>
            </div>
          </div>

          <div className="ag-wf-fold">
            <button
              type="button"
              aria-expanded={ioExpanded}
              onClick={() => setIoExpanded((prev) => !prev)}
              className="ag-wf-fold__trigger"
            >
              <span>阶段输入、交接输出与停止条件</span>
              <span aria-hidden="true">{ioExpanded ? "▴" : "▾"}</span>
            </button>

            {ioExpanded ? (
              <div className="ag-wf-fold__body">
                <div className="ag-grid-2">
                  <label className="ag-field">
                    <span className="ag-field__label">阶段输入（每行一条）</span>
                    <textarea
                      aria-label="阶段输入"
                      rows={2}
                      value={stage.inputs.join("\n")}
                      onChange={(event) =>
                        onUpdateStageAt(stageIndex, {
                          inputs: parseMultilineItems(event.target.value),
                        })
                      }
                      className="ag-textarea"
                    />
                  </label>

                  <label className="ag-field">
                    <span className="ag-field__label">交接输出（每行一条）</span>
                    <textarea
                      aria-label="交接输出"
                      rows={2}
                      value={stage.outputs.join("\n")}
                      onChange={(event) =>
                        onUpdateStageAt(stageIndex, {
                          outputs: parseMultilineItems(event.target.value),
                        })
                      }
                      className="ag-textarea"
                    />
                  </label>
                </div>

                <label className="ag-field">
                  <span className="ag-field__label">停止条件（必填，每行一条）</span>
                  <textarea
                    aria-label="停止条件"
                    rows={2}
                    value={stage.stopConditions.join("\n")}
                    onChange={(event) =>
                      onUpdateStageAt(stageIndex, {
                        stopConditions: parseMultilineItems(
                          event.target.value,
                          DEFAULT_CHINESE_STOP_CONDITION,
                        ),
                      })
                    }
                    className="ag-textarea"
                  />
                </label>
              </div>
            ) : null}
          </div>
        </aside>
      );
    }
  }

  // Handwritten Mode Inspector
  if (doc.authoringMode === "handwritten") {
    return (
      <aside aria-label="节点属性配置" data-testid="workflow-inspector" className="ag-wf-inspector">
        <div className="ag-wf-inspector__header">
          <div>
            <h3 className="ag-wf-inspector__title">手写工作流依赖配置</h3>
            <p className="ag-wf-inspector__subtitle">
              <code>{doc.asset.skillName}</code> · {AUTHORING_MODE_LABELS.handwritten}
            </p>
          </div>
          {onOpenInLibrary ? (
            <button
              type="button"
              onClick={onOpenInLibrary}
              className="ag-btn ag-btn--sm ag-btn--soft"
            >
              <StudioIcon name="external-link" size={12} />
              <span>前往技能库编辑正文</span>
            </button>
          ) : null}
        </div>

        <div className="ag-banner ag-banner--neutral" style={{ fontSize: 12 }}>
          <span>
            当前工作流采用手写文档模式，保存依赖配置仅更新子技能清单，绝不覆盖你的{" "}
            <code>SKILL.md</code> 正文。
          </span>
        </div>

        {renderDependencyManagerSection()}
        {renderTechnicalDisclosure()}
      </aside>
    );
  }

  // Visual Mode Trigger Node Inspector (Default)
  return (
    <aside aria-label="节点属性配置" data-testid="workflow-inspector" className="ag-wf-inspector">
      <div className="ag-wf-inspector__header">
        <div>
          <h3 className="ag-wf-inspector__title">起点与整体配置</h3>
          <p className="ag-wf-inspector__subtitle">
            <code>{doc.asset.skillName}</code> · 共 {editStages.length} 个执行步骤
          </p>
        </div>
      </div>

      <label className="ag-field">
        <span className="ag-field__label">工作流触发时机与用途说明</span>
        <textarea
          aria-label="工作流触发描述"
          rows={3}
          placeholder="用通俗语言说明什么时候应该触发本工作流、整体解决什么问题"
          value={editDescription}
          onChange={(event) => onChangeDescription(event.target.value)}
          className="ag-textarea"
        />
      </label>

      {renderDependencyManagerSection()}
      {renderTechnicalDisclosure()}
    </aside>
  );
}
