import type {
  AssetId,
  AssetManifestEntry,
  PresetId,
  RegisteredProject,
  SkillPreset,
  StudioHostId,
  StudioHostScope,
} from "@skill-studio/shared";
import { type FormEvent, type ReactElement, useCallback, useEffect, useState } from "react";
import { HOST_DISPLAY_NAMES } from "../views/OverviewView";
import type { EnablementPlanViewItem } from "./EnablementPlanModal";
import { StatusBadge, StudioIcon } from "./StudioIcons";
import { TechnicalDetailsDisclosure } from "./TechnicalDetailsDisclosure";

interface PresetEnablementPlanView {
  readonly action: "enable" | "disable";
  readonly libraryId: string;
  readonly presetId: PresetId;
  readonly presetName: string;
  readonly mode: "stable" | "dev";
  readonly allowSwitchConflict: boolean;
  readonly missingItems: Array<{ assetId: AssetId; skillName: string }>;
  readonly resolvedAssetIds: AssetId[];
  readonly canExecute: boolean;
  readonly items: EnablementPlanViewItem[];
  readonly warnings: string[];
  readonly planDigest: string;
}

export interface PresetManagerPanelProps {
  readonly assets: readonly AssetManifestEntry[];
  readonly projects: readonly RegisteredProject[];
  readonly selectedHosts: readonly StudioHostId[];
  readonly scope: StudioHostScope;
  readonly selectedProjectDir: string;
  readonly onExportPresetZip?: (preset: SkillPreset) => Promise<void> | void;
  readonly onMutated: () => Promise<void>;
}

const OP_LABELS: Readonly<Record<string, string>> = {
  "create-symlink": "新开启使用",
  "switch-managed-symlink": "切换为本组合版本",
  "remove-symlink": "关闭使用",
  "noop-already-enabled": "已开启（保留现状）",
  "noop-not-enabled": "未开启（无需改动）",
  "conflict-managed-switchable": "已有其他同名版本（可确认替换）",
  "conflict-blocked": "存在冲突（受保护不覆盖）",
};

/**
 * Portable Preset ("常用技能组合") manager & 1-click additive apply / batch disable panel (`FR-008`, `FR-009`).
 */
export function PresetManagerPanel(props: PresetManagerPanelProps): ReactElement {
  const {
    assets,
    projects,
    selectedHosts,
    scope,
    selectedProjectDir,
    onExportPresetZip,
    onMutated,
  } = props;

  const [presets, setPresets] = useState<SkillPreset[]>([]);
  const [editingPresetId, setEditingPresetId] = useState<PresetId | null>(null);
  const [nameInput, setNameInput] = useState("");
  const [descInput, setDescInput] = useState("");
  const [checkedAssetIds, setCheckedAssetIds] = useState<AssetId[]>([]);
  const [creatorOpen, setCreatorOpen] = useState(false);

  const [activePlan, setActivePlan] = useState<PresetEnablementPlanView | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadPresets = useCallback(async () => {
    const resp = await window.skillStudio.invoke<SkillPreset[]>("preset:list");
    if (resp.ok && resp.data) {
      setPresets(resp.data);
    }
  }, []);

  useEffect(() => {
    void loadPresets();
  }, [loadPresets]);

  function toggleCheckedAsset(assetId: AssetId): void {
    setCheckedAssetIds((prev) =>
      prev.includes(assetId) ? prev.filter((id) => id !== assetId) : [...prev, assetId],
    );
  }

  function startEditPreset(preset: SkillPreset): void {
    setEditingPresetId(preset.presetId);
    setNameInput(preset.name);
    setDescInput(preset.description ?? "");
    setCheckedAssetIds(preset.items.map((i) => i.assetId));
    setCreatorOpen(true);
    setError(null);
  }

  function resetForm(): void {
    setEditingPresetId(null);
    setNameInput("");
    setDescInput("");
    setCheckedAssetIds([]);
    setCreatorOpen(false);
  }

  async function handleSavePreset(event: FormEvent): Promise<void> {
    event.preventDefault();
    setError(null);
    setMessage(null);
    setBusy(true);
    try {
      const resp = await window.skillStudio.invoke<{ preset: SkillPreset }>("preset:save", {
        ...(editingPresetId ? { presetId: editingPresetId } : {}),
        name: nameInput.trim(),
        ...(descInput.trim() ? { description: descInput.trim() } : {}),
        assetIds: checkedAssetIds,
      });
      if (!resp.ok || !resp.data) {
        setError(resp.error?.message ?? "保存常用组合失败");
        return;
      }
      setMessage(
        `已保存常用组合“${resp.data.preset.name}”（随技能库文件夹保存，换电脑打开也可直接使用）`,
      );
      resetForm();
      await loadPresets();
    } finally {
      setBusy(false);
    }
  }

  async function handleDeletePreset(preset: SkillPreset): Promise<void> {
    setError(null);
    setBusy(true);
    try {
      const resp = await window.skillStudio.invoke("preset:delete", { presetId: preset.presetId });
      if (!resp.ok) {
        setError(resp.error?.message ?? "删除常用组合失败");
        return;
      }
      setMessage(`已删除常用组合“${preset.name}”（已开启的技能保持不变）`);
      await loadPresets();
    } finally {
      setBusy(false);
    }
  }

  async function handleOpenPresetPlan(
    presetId: PresetId,
    action: "enable" | "disable",
  ): Promise<void> {
    setError(null);
    setMessage(null);
    if (selectedHosts.length === 0) {
      setError("请先在上方勾选要应用到的 AI 工具");
      return;
    }
    if (scope === "project" && !selectedProjectDir) {
      setError("选择了“仅指定项目”，请先选择目标业务项目");
      return;
    }
    setBusy(true);
    try {
      const resp = await window.skillStudio.invoke<PresetEnablementPlanView>(
        "preset:planEnablement",
        {
          action,
          presetId,
          targets: [...selectedHosts],
          scope,
          ...(scope === "project" ? { projectDir: selectedProjectDir } : {}),
          mode: "stable",
          allowSwitchConflict: false,
        },
      );
      if (!resp.ok || !resp.data) {
        setError(resp.error?.message ?? "生成常用组合预览计划失败");
        return;
      }
      setActivePlan(resp.data);
    } finally {
      setBusy(false);
    }
  }

  async function handleConfirmExecutePreset(allowSwitch = false): Promise<void> {
    if (!activePlan) return;
    setError(null);
    setBusy(true);
    try {
      let planToRun = activePlan;
      if (allowSwitch && !activePlan.allowSwitchConflict) {
        const switchResp = await window.skillStudio.invoke<PresetEnablementPlanView>(
          "preset:planEnablement",
          {
            action: "enable",
            presetId: activePlan.presetId,
            targets: [...selectedHosts],
            scope,
            ...(scope === "project" ? { projectDir: selectedProjectDir } : {}),
            mode: "stable",
            allowSwitchConflict: true,
          },
        );
        if (!switchResp.ok || !switchResp.data) {
          setError(switchResp.error?.message ?? "生成同名版本替换计划失败");
          return;
        }
        planToRun = switchResp.data;
      }

      const execResp = await window.skillStudio.invoke<{ changedInstallPaths: string[] }>(
        "preset:executeEnablement",
        {
          action: planToRun.action,
          presetId: planToRun.presetId,
          targets: [...selectedHosts],
          scope,
          ...(scope === "project" ? { projectDir: selectedProjectDir } : {}),
          mode: "stable",
          allowSwitchConflict: planToRun.allowSwitchConflict,
          planDigest: planToRun.planDigest,
        },
      );
      if (!execResp.ok || !execResp.data) {
        setError(execResp.error?.message ?? "执行常用组合操作失败");
        return;
      }
      setMessage(
        planToRun.action === "enable"
          ? `已套用常用组合“${planToRun.presetName}”（只补齐了组合内技能，未改动项目里原有的其他技能）`
          : `已一键关闭常用组合“${planToRun.presetName}”内的技能`,
      );
      setActivePlan(null);
      await onMutated();
    } finally {
      setBusy(false);
    }
  }

  const targetSummaryText =
    scope === "global"
      ? `全局（${selectedHosts.map((h) => HOST_DISPLAY_NAMES[h]).join("、") || "未选工具"}）`
      : `项目 ${projects.find((p) => p.rootPath === selectedProjectDir)?.displayName ?? selectedProjectDir}（${selectedHosts.map((h) => HOST_DISPLAY_NAMES[h]).join("、") || "未选工具"}）`;

  const hasHardBlock =
    activePlan?.items.some((i) => i.blocked && !i.canSwitchWithConfirmation) ?? false;
  const hasSwitchable =
    !hasHardBlock &&
    (activePlan?.items.some((i) => i.blocked && i.canSwitchWithConfirmation) ?? false);

  return (
    <section aria-label="常用技能组合管理" className="ag-card">
      <div className="ag-section-header">
        <div>
          <h2 className="ag-section-title">常用技能组合（一键成套配项目）</h2>
          <p className="ag-section-subtitle">
            把经常搭配使用的几个技能存成一组，跟着技能库一起保存；套用到项目时只增补组合里的技能，不会误关项目原本开着的其他技能。当前作用目标：
            <strong>{targetSummaryText}</strong>
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            if (creatorOpen) {
              resetForm();
            } else {
              setCreatorOpen(true);
            }
          }}
          className="ag-btn ag-btn--accent"
        >
          <StudioIcon name="plus" size={14} />
          <span>{creatorOpen ? "收起新建面板" : "新建常用组合"}</span>
        </button>
      </div>

      {error ? (
        <div role="alert" className="ag-banner ag-banner--danger">
          <span>{error}</span>
        </div>
      ) : null}

      {message ? (
        <output className="ag-banner ag-banner--success">
          <span>{message}</span>
        </output>
      ) : null}

      {creatorOpen ? (
        <form onSubmit={(e) => void handleSavePreset(e)} className="ag-subcard">
          <div className="ag-grid-2">
            <label className="ag-field">
              <span className="ag-field__label">组合名称</span>
              <input
                aria-label="常用组合名称"
                placeholder="例如：前端新项目常用包"
                value={nameInput}
                onChange={(e) => setNameInput(e.target.value)}
                className="ag-input"
              />
            </label>
            <label className="ag-field">
              <span className="ag-field__label">一句话说明（可选）</span>
              <input
                aria-label="常用组合说明"
                placeholder="例如：需求探索 + 前端初始化 + 日志规范"
                value={descInput}
                onChange={(e) => setDescInput(e.target.value)}
                className="ag-input"
              />
            </label>
          </div>

          <div className="ag-stack-sm">
            <span className="ag-field__label">
              勾选要放进此组合的技能（已选 {checkedAssetIds.length} 项）：
            </span>
            {assets.length === 0 ? (
              <span className="ag-muted">技能库中还没有技能，请先新建或收藏技能。</span>
            ) : (
              <div className="ag-row" style={{ gap: 6 }}>
                {assets.map((asset) => {
                  const checked = checkedAssetIds.includes(asset.assetId);
                  return (
                    <label
                      key={asset.assetId}
                      className={`ag-host-check ${checked ? "ag-host-check--active" : ""}`}
                    >
                      <input
                        type="checkbox"
                        aria-label={`组合勾选 ${asset.skillName}`}
                        checked={checked}
                        onChange={() => toggleCheckedAsset(asset.assetId)}
                      />
                      <span>
                        {asset.skillName}
                        {asset.kind === "adapted"
                          ? " (我的修改版)"
                          : asset.kind === "external"
                            ? " (收藏原版)"
                            : ""}
                      </span>
                    </label>
                  );
                })}
              </div>
            )}
          </div>

          <div className="ag-row">
            <button
              type="submit"
              disabled={busy || nameInput.trim().length === 0 || checkedAssetIds.length === 0}
              className="ag-btn ag-btn--primary"
            >
              {editingPresetId ? "保存组合修改" : "保存为常用组合"}
            </button>
            <button type="button" onClick={resetForm} className="ag-btn">
              取消
            </button>
          </div>
        </form>
      ) : null}

      {presets.length === 0 ? (
        <div className="ag-muted">
          还没有保存常用技能组合。点右上角“新建常用组合”把常用的几个技能编成一组，以后新开项目就能一键配齐。
        </div>
      ) : (
        <div className="ag-grid-auto">
          {presets.map((preset) => (
            <article
              key={preset.presetId}
              aria-label={`常用组合卡片 ${preset.name}`}
              className="ag-subcard"
            >
              <div className="ag-row-between">
                <strong>{preset.name}</strong>
                <StatusBadge tone="primary">{preset.items.length} 项技能</StatusBadge>
              </div>
              {preset.description ? (
                <div className="ag-secondary" style={{ fontSize: 12.5 }}>
                  {preset.description}
                </div>
              ) : null}
              <div className="ag-row" style={{ gap: 5 }}>
                {preset.items.map((item) => (
                  <StatusBadge key={item.assetId} tone="neutral" dot={false}>
                    {item.skillName}
                  </StatusBadge>
                ))}
              </div>
              <div className="ag-row" style={{ marginTop: 4 }}>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleOpenPresetPlan(preset.presetId, "enable")}
                  className="ag-btn ag-btn--primary ag-btn--sm"
                >
                  套用此组合
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleOpenPresetPlan(preset.presetId, "disable")}
                  className="ag-btn ag-btn--sm"
                >
                  一键关闭此组合
                </button>
                {onExportPresetZip ? (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void onExportPresetZip(preset)}
                    className="ag-btn ag-btn--sm"
                  >
                    导出 .zip
                  </button>
                ) : null}
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => startEditPreset(preset)}
                  className="ag-btn ag-btn--sm"
                >
                  编辑
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleDeletePreset(preset)}
                  className="ag-btn ag-btn--sm"
                >
                  删除
                </button>
              </div>
            </article>
          ))}
        </div>
      )}

      {activePlan ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="常用组合批量变更确认"
          className="ag-modal-backdrop"
        >
          <div className="ag-modal ag-modal--lg">
            <div>
              <h3 className="ag-modal__title">
                {activePlan.action === "enable" ? "套用常用组合预览" : "关闭常用组合预览"}：
                {activePlan.presetName}
              </h3>
              <div className="ag-muted" style={{ marginTop: 4 }}>
                {activePlan.action === "enable"
                  ? "只增补开启本组合包含的技能，目标工具或项目中原本开着的其他技能保持不变。"
                  : "仅关闭本组合内当前由本技能库管理、且未被其他工作流占用的技能。"}
              </div>
            </div>

            {activePlan.missingItems.length > 0 ? (
              <div className="ag-banner ag-banner--warning">
                <span>
                  其中 {activePlan.missingItems.length} 项技能当前不在技能库中（
                  {activePlan.missingItems.map((m) => m.skillName).join("、")}
                  ），本次仅处理其余 {activePlan.resolvedAssetIds.length} 项有效技能。
                </span>
              </div>
            ) : null}

            {activePlan.warnings.map((w) => (
              <div key={w} className="ag-banner ag-banner--info">
                <span>{w}</span>
              </div>
            ))}

            <div className="ag-stack-sm">
              {activePlan.items.map((item) => (
                <div key={item.installPath} className="ag-subcard">
                  <div className="ag-row-between">
                    <strong>
                      {item.installPath.split(/[\\/]/).pop()} ·{" "}
                      {item.sharedHosts.map((h) => HOST_DISPLAY_NAMES[h]).join(" + ")}
                    </strong>
                    <StatusBadge
                      tone={
                        item.blocked
                          ? item.canSwitchWithConfirmation
                            ? "warning"
                            : "danger"
                          : "primary"
                      }
                    >
                      {OP_LABELS[item.operation] ?? item.operation}
                    </StatusBadge>
                  </div>
                  {item.conflictMessage ? (
                    <div className="ag-secondary" style={{ fontSize: 12 }}>
                      {item.conflictMessage}
                    </div>
                  ) : null}
                  <TechnicalDetailsDisclosure
                    summaryLabel="查看目录位置详情"
                    items={[{ label: "目标目录", value: item.installPath }]}
                  />
                </div>
              ))}
            </div>

            <div className="ag-modal__footer">
              <button
                type="button"
                disabled={busy}
                onClick={() => setActivePlan(null)}
                className="ag-btn"
              >
                取消
              </button>
              {hasSwitchable ? (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleConfirmExecutePreset(true)}
                  className="ag-btn ag-btn--warning"
                >
                  替换同名版本并套用组合
                </button>
              ) : activePlan.canExecute && !hasHardBlock ? (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleConfirmExecutePreset(false)}
                  className={
                    activePlan.action === "enable"
                      ? "ag-btn ag-btn--primary"
                      : "ag-btn ag-btn--danger"
                  }
                >
                  {activePlan.action === "enable" ? "确认套用此组合" : "确认关闭此组合"}
                </button>
              ) : null}
            </div>
          </div>
        </div>
      ) : null}
    </section>
  );
}
