import {
  type AssetId,
  type AssetKind,
  type AssetManifestEntry,
  type HostEnablementEvaluation,
  type RegisteredLibrary,
  type RegisteredProject,
  type SkillPreset,
  STUDIO_HOST_IDS,
  type StudioHostId,
  type StudioHostScope,
} from "@skill-studio/shared";
import { type FormEvent, type ReactElement, useCallback, useEffect, useRef, useState } from "react";
import {
  EnablementPlanModal,
  type EnablementPlanViewData,
} from "../components/EnablementPlanModal";
import { PresetManagerPanel } from "../components/PresetManagerPanel";
import { type SemanticBadgeTone, StatusBadge, StudioIcon } from "../components/StudioIcons";
import { TechnicalDetailsDisclosure } from "../components/TechnicalDetailsDisclosure";
import { HOST_DISPLAY_NAMES, OWNERSHIP_LABELS, OWNERSHIP_TONES } from "./OverviewView";

interface DetectedHostItem {
  readonly id: StudioHostId;
  readonly displayName: string;
  readonly isPrimaryHost: boolean;
  readonly detectedOnMachine?: boolean;
  readonly statusHint?: string | null;
}

interface HostMatrixResponse {
  readonly activeLibrary: RegisteredLibrary | null;
  readonly hosts: DetectedHostItem[];
  readonly projects: RegisteredProject[];
  readonly assets: AssetManifestEntry[];
  readonly evaluations: HostEnablementEvaluation[];
}

interface PendingEnablementRequest {
  readonly action: "enable" | "disable";
  readonly assetId: AssetId;
  readonly targets: StudioHostId[];
  readonly scope: StudioHostScope;
  readonly projectDir?: string;
  readonly mode: "stable" | "dev";
}

const ENABLE_STATE_LABELS: Readonly<Record<HostEnablementEvaluation["enableState"], string>> = {
  enabled: "已开启",
  conflict: "存在冲突",
  disabled: "未开启",
};

const ENABLE_STATE_TONES: Readonly<
  Record<HostEnablementEvaluation["enableState"], SemanticBadgeTone>
> = {
  enabled: "success",
  conflict: "danger",
  disabled: "neutral",
};

const KIND_SHORT_LABELS: Readonly<Record<AssetKind, string>> = {
  native: "自建",
  adapted: "我的修改版",
  external: "收藏原版",
  composite: "组合工作流",
};

function formatMatrixHostLoadState(ev: HostEnablementEvaluation): {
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

function formatAssetOptionLabel(asset: AssetManifestEntry, duplicateCount: number): string {
  const kindLabel = KIND_SHORT_LABELS[asset.kind];
  if (duplicateCount <= 1) {
    return `${asset.skillName}（${kindLabel}）`;
  }
  const sourceLabel = asset.upstreamOrigin?.repoUrl
    ? `${asset.upstreamOrigin.repoUrl}${asset.upstreamOrigin.subPath ? `#${asset.upstreamOrigin.subPath}` : ""}`
    : asset.sourceRef;
  return `${asset.skillName}（${kindLabel} · 来源 ${sourceLabel}）`;
}

export interface AgentsViewProps {
  readonly activeLibrary: RegisteredLibrary | null;
  readonly initialFocusedAssetId?: AssetId | null;
  readonly onDataMutated: () => Promise<void>;
}

export function AgentsView(props: AgentsViewProps): ReactElement {
  const { activeLibrary, initialFocusedAssetId, onDataMutated } = props;

  const [matrix, setMatrix] = useState<HostMatrixResponse | null>(null);

  const [projectDirInput, setProjectDirInput] = useState("");
  const [projectNameInput, setProjectNameInput] = useState("");

  const [selectedAssetId, setSelectedAssetId] = useState<string>(initialFocusedAssetId ?? "");
  const [scope, setScope] = useState<StudioHostScope>("global");
  const [enableMode, setEnableMode] = useState<"stable" | "dev">("stable");
  const [selectedProjectDir, setSelectedProjectDir] = useState<string>("");
  const [selectedHosts, setSelectedHosts] = useState<StudioHostId[]>(["codex"]);

  const [pendingRequest, setPendingRequest] = useState<PendingEnablementRequest | null>(null);
  const [activePlan, setActivePlan] = useState<EnablementPlanViewData | null>(null);

  const [busy, setBusy] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const matrixReqSeqRef = useRef(0);

  const loadMatrix = useCallback(async () => {
    const reqSeq = ++matrixReqSeqRef.current;
    const resp = await window.skillStudio.invoke<HostMatrixResponse>("host:listMatrix");
    if (reqSeq !== matrixReqSeqRef.current) {
      return;
    }
    if (resp.ok && resp.data) {
      const nextMatrix = resp.data;
      setMatrix(nextMatrix);
      const firstAsset = nextMatrix.assets[0];
      if (firstAsset) {
        setSelectedAssetId((prev) => prev || firstAsset.assetId);
      }
      const firstProject = nextMatrix.projects[0];
      if (firstProject) {
        setSelectedProjectDir((prev) => prev || firstProject.rootPath);
      }
    }
  }, []);

  useEffect(() => {
    void loadMatrix();
  }, [loadMatrix]);

  useEffect(() => {
    if (initialFocusedAssetId) {
      setSelectedAssetId(initialFocusedAssetId);
    }
  }, [initialFocusedAssetId]);

  async function handlePickProjectDir(): Promise<void> {
    const resp = await window.skillStudio.invoke<{
      canceled: boolean;
      directoryPath: string | null;
    }>("dialog:pickDirectory", {
      title: "选择要添加的业务项目文件夹",
      allowCreate: false,
    });
    if (resp.ok && resp.data && !resp.data.canceled && resp.data.directoryPath) {
      setProjectDirInput(resp.data.directoryPath);
    }
  }

  async function handleRegisterProject(event: FormEvent): Promise<void> {
    event.preventDefault();
    const trimmed = projectDirInput.trim();
    if (!trimmed) {
      setErrorMessage("请输入要添加的项目文件夹路径");
      return;
    }
    setErrorMessage(null);
    setStatusMessage(null);
    setBusy(true);
    try {
      const resp = await window.skillStudio.invoke<RegisteredProject>("project:register", {
        dir: trimmed,
        ...(projectNameInput.trim() ? { name: projectNameInput.trim() } : {}),
      });
      if (!resp.ok || !resp.data) {
        setErrorMessage(resp.error?.message ?? "登记项目失败");
        return;
      }
      setProjectDirInput("");
      setProjectNameInput("");
      setSelectedProjectDir(resp.data.rootPath);
      setStatusMessage(`已登记项目：${resp.data.displayName}`);
      await loadMatrix();
    } finally {
      setBusy(false);
    }
  }

  async function handleUnregisterProject(projectId: string): Promise<void> {
    setErrorMessage(null);
    setBusy(true);
    try {
      const resp = await window.skillStudio.invoke("project:unregister", { idOrDir: projectId });
      if (!resp.ok) {
        setErrorMessage(resp.error?.message ?? "移除项目失败");
        return;
      }
      setStatusMessage("已从项目列表中移除（原项目文件夹里的技能连接保持不变）");
      await loadMatrix();
    } finally {
      setBusy(false);
    }
  }

  function toggleHostTarget(hostId: StudioHostId): void {
    setSelectedHosts((prev) =>
      prev.includes(hostId) ? prev.filter((h) => h !== hostId) : [...prev, hostId],
    );
  }

  async function openPlanPreview(
    req: PendingEnablementRequest,
    instantWhenSafe = false,
  ): Promise<void> {
    setErrorMessage(null);
    setStatusMessage(null);
    setBusy(true);
    try {
      const resp = await window.skillStudio.invoke<EnablementPlanViewData>("enablement:plan", {
        action: req.action,
        assetId: req.assetId,
        targets: req.targets,
        scope: req.scope,
        ...(req.scope === "project" && req.projectDir ? { projectDir: req.projectDir } : {}),
        mode: req.mode,
        allowSwitchConflict: false,
      });
      if (!resp.ok || !resp.data) {
        setErrorMessage(resp.error?.message ?? "检查开关影响失败");
        return;
      }
      const plan = resp.data;
      if (instantWhenSafe && plan.requiresConfirmation === false && plan.canExecute) {
        const execResp = await window.skillStudio.invoke<{ changedInstallPaths: string[] }>(
          "enablement:execute",
          {
            action: req.action,
            assetId: req.assetId,
            targets: req.targets,
            scope: req.scope,
            ...(req.scope === "project" && req.projectDir ? { projectDir: req.projectDir } : {}),
            mode: req.mode,
            allowSwitchConflict: false,
            planDigest: plan.planDigest,
          },
        );
        if (!execResp.ok) {
          setErrorMessage(execResp.error?.message ?? "切换开关失败");
          return;
        }
        setStatusMessage(`已完成${req.action === "enable" ? "启用" : "停用"}：${plan.skillName}`);
        await loadMatrix();
        await onDataMutated();
        return;
      }

      setPendingRequest(req);
      setActivePlan(plan);
    } finally {
      setBusy(false);
    }
  }

  async function handleTriggerBarPreview(action: "enable" | "disable"): Promise<void> {
    if (!selectedAssetId) {
      setErrorMessage("请先选择要设置的技能");
      return;
    }
    if (selectedHosts.length === 0) {
      setErrorMessage("请至少勾选一个 AI 工具");
      return;
    }
    if (scope === "project" && !selectedProjectDir) {
      setErrorMessage("选择了项目范围，请先添加并选择目标项目");
      return;
    }

    await openPlanPreview({
      action,
      assetId: selectedAssetId as AssetId,
      targets: selectedHosts,
      scope,
      ...(scope === "project" ? { projectDir: selectedProjectDir } : {}),
      mode: scope === "project" ? enableMode : "stable",
    });
  }

  async function handleConfirmExecutePlan(): Promise<void> {
    if (!activePlan || !pendingRequest) return;
    setErrorMessage(null);
    setBusy(true);
    try {
      const resp = await window.skillStudio.invoke<{ changedInstallPaths: string[] }>(
        "enablement:execute",
        {
          action: pendingRequest.action,
          assetId: pendingRequest.assetId,
          targets: pendingRequest.targets,
          scope: pendingRequest.scope,
          ...(pendingRequest.scope === "project" && pendingRequest.projectDir
            ? { projectDir: pendingRequest.projectDir }
            : {}),
          mode: pendingRequest.mode,
          allowSwitchConflict: activePlan.allowSwitchConflict,
          planDigest: activePlan.planDigest,
        },
      );
      if (!resp.ok || !resp.data) {
        setErrorMessage(resp.error?.message ?? "执行开关变更失败");
        return;
      }
      setStatusMessage(
        `已完成${pendingRequest.action === "enable" ? "启用" : "停用"}：${activePlan.skillName}（共更新 ${resp.data.changedInstallPaths.length} 处目录）`,
      );
      setActivePlan(null);
      setPendingRequest(null);
      await loadMatrix();
      await onDataMutated();
    } finally {
      setBusy(false);
    }
  }

  async function handleConfirmSwitchAndExecute(): Promise<void> {
    if (!pendingRequest) return;
    setErrorMessage(null);
    setBusy(true);
    try {
      const switchPlanResp = await window.skillStudio.invoke<EnablementPlanViewData>(
        "enablement:plan",
        {
          action: "enable",
          assetId: pendingRequest.assetId,
          targets: pendingRequest.targets,
          scope: pendingRequest.scope,
          ...(pendingRequest.scope === "project" && pendingRequest.projectDir
            ? { projectDir: pendingRequest.projectDir }
            : {}),
          mode: pendingRequest.mode,
          allowSwitchConflict: true,
        },
      );
      if (!switchPlanResp.ok || !switchPlanResp.data) {
        setErrorMessage(switchPlanResp.error?.message ?? "生成同名版本替换计划失败");
        return;
      }

      const execResp = await window.skillStudio.invoke<{ changedInstallPaths: string[] }>(
        "enablement:execute",
        {
          action: "enable",
          assetId: pendingRequest.assetId,
          targets: pendingRequest.targets,
          scope: pendingRequest.scope,
          ...(pendingRequest.scope === "project" && pendingRequest.projectDir
            ? { projectDir: pendingRequest.projectDir }
            : {}),
          mode: pendingRequest.mode,
          allowSwitchConflict: true,
          planDigest: switchPlanResp.data.planDigest,
        },
      );
      if (!execResp.ok || !execResp.data) {
        setErrorMessage(execResp.error?.message ?? "切换同名技能版本失败");
        return;
      }

      setStatusMessage(`已完成同名技能版本切换：${switchPlanResp.data.skillName}`);
      setActivePlan(null);
      setPendingRequest(null);
      await loadMatrix();
      await onDataMutated();
    } finally {
      setBusy(false);
    }
  }

  async function handleExportPresetZip(preset: SkillPreset): Promise<void> {
    setErrorMessage(null);
    setStatusMessage(null);
    const pickResp = await window.skillStudio.invoke<{
      canceled: boolean;
      filePath: string | null;
    }>("dialog:saveFile", {
      title: `导出常用组合“${preset.name}”干净 .zip 分享包`,
      defaultPath: `${preset.name}.skill-share.zip`,
      filters: [{ name: "ZIP 技能分享包 (.zip)", extensions: ["zip"] }],
    });
    if (!pickResp.ok || !pickResp.data || pickResp.data.canceled || !pickResp.data.filePath) {
      return;
    }

    const expResp = await window.skillStudio.invoke<{
      skillCount: number;
      exportedSkills: Array<{ skillName: string }>;
    }>("share:exportZip", {
      outputZipPath: pickResp.data.filePath,
      presetId: preset.presetId,
    });
    if (!expResp.ok || !expResp.data) {
      setErrorMessage(expResp.error?.message ?? "导出组合分享包失败");
      return;
    }
    setStatusMessage(
      `已导出组合“${preset.name}”的干净 .zip 分享包（包含 ${expResp.data.exportedSkills.length} 项技能，零私人备注泄露）`,
    );
  }

  const assets = matrix?.assets ?? [];
  const hosts = matrix?.hosts ?? [];
  const projects = matrix?.projects ?? [];
  const evaluations = matrix?.evaluations ?? [];

  const nameCounts = new Map<string, number>();
  for (const a of assets) {
    nameCounts.set(a.skillName, (nameCounts.get(a.skillName) ?? 0) + 1);
  }

  const hostMap = new Map<StudioHostId, DetectedHostItem>();
  for (const h of hosts) {
    hostMap.set(h.id, h);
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

      {activeLibrary ? (
        <>
          <section aria-label="多宿主精细启停控制" className="ag-card">
            <div>
              <h2 className="ag-section-title">按 AI 工具与项目开启或关闭技能</h2>
              <p className="ag-section-subtitle">
                您可以为全局或单个项目灵活开关任意技能；若技能刚开启后当前聊天窗未立即识别，在工具里新建一个对话即可生效。
              </p>
            </div>

            {assets.length === 0 ? (
              <p className="ag-muted" style={{ margin: 0 }}>
                当前技能库还没有技能，请先在“技能库”新建或在“来源”页收藏技能。
              </p>
            ) : (
              <div className="ag-stack-sm">
                <div className="ag-row" style={{ alignItems: "flex-end" }}>
                  <label className="ag-field" style={{ flex: 1, minWidth: 240 }}>
                    <span className="ag-field__label">选择要设置的技能</span>
                    <select
                      aria-label="选择目标受管资产"
                      value={selectedAssetId}
                      onChange={(e) => setSelectedAssetId(e.target.value)}
                      className="ag-select"
                    >
                      {assets.map((asset) => (
                        <option key={asset.assetId} value={asset.assetId}>
                          {formatAssetOptionLabel(asset, nameCounts.get(asset.skillName) ?? 1)}
                        </option>
                      ))}
                    </select>
                  </label>

                  <label className="ag-field">
                    <span className="ag-field__label">生效范围</span>
                    <select
                      aria-label="选择安装作用域"
                      value={scope}
                      onChange={(e) => {
                        const nextScope = e.target.value as StudioHostScope;
                        setScope(nextScope);
                        if (nextScope === "global") {
                          setEnableMode("stable");
                        }
                      }}
                      className="ag-select"
                    >
                      <option value="global">所有项目通用（全局）</option>
                      <option value="project">仅指定项目</option>
                    </select>
                  </label>

                  {scope === "project" ? (
                    <>
                      <label className="ag-field" style={{ minWidth: 220 }}>
                        <span className="ag-field__label">目标项目</span>
                        <select
                          aria-label="选择目标项目"
                          value={selectedProjectDir}
                          onChange={(e) => setSelectedProjectDir(e.target.value)}
                          className="ag-select"
                        >
                          <option value="">-- 请选择下方已添加的项目 --</option>
                          {projects.map((p) => (
                            <option key={p.projectId} value={p.rootPath}>
                              {p.displayName}
                            </option>
                          ))}
                        </select>
                      </label>

                      <label className="ag-field">
                        <span className="ag-field__label">使用版本</span>
                        <select
                          aria-label="选择启用模式"
                          value={enableMode}
                          onChange={(e) => setEnableMode(e.target.value as "stable" | "dev")}
                          className="ag-select"
                        >
                          <option value="stable">正式稳定版</option>
                          <option value="dev">草稿实时调试</option>
                        </select>
                      </label>
                    </>
                  ) : null}
                </div>

                <div className="ag-row-between" style={{ paddingTop: 4 }}>
                  <div className="ag-row" style={{ gap: 12 }}>
                    {STUDIO_HOST_IDS.map((hostId) => {
                      const info = hostMap.get(hostId);
                      const notDetected = info?.detectedOnMachine === false;
                      return (
                        <label
                          key={hostId}
                          className="ag-checkbox-label"
                          title={info?.statusHint ?? undefined}
                        >
                          <input
                            type="checkbox"
                            aria-label={`勾选目标宿主 ${hostId}`}
                            checked={selectedHosts.includes(hostId)}
                            onChange={() => toggleHostTarget(hostId)}
                          />
                          <span>{HOST_DISPLAY_NAMES[hostId]}</span>
                          {notDetected ? (
                            <span className="ag-muted" style={{ fontSize: 11 }}>
                              （暂未检测到此工具，仍可提前配置）
                            </span>
                          ) : null}
                        </label>
                      );
                    })}
                  </div>

                  <div className="ag-row">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleTriggerBarPreview("enable")}
                      className="ag-btn ag-btn--primary"
                    >
                      预览并启用...
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleTriggerBarPreview("disable")}
                      className="ag-btn ag-btn--danger-outline"
                    >
                      预览并停用...
                    </button>
                  </div>
                </div>
              </div>
            )}
          </section>

          <PresetManagerPanel
            assets={assets}
            projects={projects}
            selectedHosts={selectedHosts}
            scope={scope}
            selectedProjectDir={selectedProjectDir}
            onExportPresetZip={handleExportPresetZip}
            onMutated={async () => {
              await loadMatrix();
              await onDataMutated();
            }}
          />
        </>
      ) : null}

      <section aria-label="项目级目标管理" className="ag-card">
        <h2 className="ag-section-title">常用业务项目列表（{projects.length}）</h2>
        <form onSubmit={(e) => void handleRegisterProject(e)} className="ag-row">
          <input
            aria-label="登记项目目录路径"
            type="text"
            value={projectDirInput}
            onChange={(e) => setProjectDirInput(e.target.value)}
            placeholder="/path/to/your-project"
            className="ag-input ag-mono"
            style={{ flex: 1, minWidth: 240 }}
          />
          <button type="button" onClick={() => void handlePickProjectDir()} className="ag-btn">
            <StudioIcon name="folder" size={14} />
            <span>选择目录...</span>
          </button>
          <input
            aria-label="项目显示名称"
            type="text"
            value={projectNameInput}
            onChange={(e) => setProjectNameInput(e.target.value)}
            placeholder="项目名称（可选）"
            className="ag-input"
            style={{ width: 160 }}
          />
          <button type="submit" disabled={busy} className="ag-btn ag-btn--soft">
            登记项目
          </button>
        </form>

        {projects.length > 0 ? (
          <div className="ag-stack-sm">
            {projects.map((proj) => (
              <div key={proj.projectId} className="ag-subcard">
                <div className="ag-row-between">
                  <div>
                    <strong>{proj.displayName}</strong>
                    <TechnicalDetailsDisclosure
                      summaryLabel="查看项目文件夹路径"
                      items={[{ label: "项目目录", value: proj.rootPath }]}
                    />
                  </div>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleUnregisterProject(proj.projectId)}
                    className="ag-btn ag-btn--sm"
                  >
                    移除登记
                  </button>
                </div>
              </div>
            ))}
          </div>
        ) : null}
      </section>

      <section aria-label="宿主与项目现场安装状态面板" className="ag-card">
        <div className="ag-section-header">
          <div>
            <h2 className="ag-section-title">
              当前工具与项目已开启技能一览（共 {evaluations.length} 项）
            </h2>
            <p className="ag-section-subtitle">
              本技能库管理的独立目录技能支持原位点一下直接关闭；涉及共用文件夹或关联依赖时会自动弹窗提醒确认。
            </p>
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={() => void loadMatrix()}
            className="ag-btn ag-btn--sm"
          >
            <StudioIcon name="refresh" size={13} />
            <span>重新核验现场</span>
          </button>
        </div>

        {evaluations.length === 0 ? (
          <p className="ag-muted" style={{ margin: 0 }}>
            当前电脑的 AI 工具和已添加项目中还没有开启任何技能。
          </p>
        ) : (
          <div className="ag-table-wrap">
            <table aria-label="宿主与项目启用状态矩阵" className="ag-table">
              <thead>
                <tr>
                  <th>AI 工具 / 共用关系</th>
                  <th>作用范围</th>
                  <th>技能名称</th>
                  <th>管理状态</th>
                  <th>当前状态与工具识别</th>
                  <th>快捷操作</th>
                </tr>
              </thead>
              <tbody>
                {evaluations.map((ev) => {
                  const loadInfo = formatMatrixHostLoadState(ev);
                  const canQuickToggle =
                    ev.ownership === "managed-active-library" &&
                    ev.managedAssetId !== null &&
                    ev.enableState === "enabled";
                  const managedId = ev.managedAssetId;
                  return (
                    <tr key={ev.installPath}>
                      <td>
                        {ev.sharedHosts.length > 1
                          ? `${ev.sharedHosts.map((h) => HOST_DISPLAY_NAMES[h]).join(" + ")} (共用文件夹)`
                          : HOST_DISPLAY_NAMES[ev.hostId]}
                      </td>
                      <td>
                        {ev.scope === "global" ? (
                          <StatusBadge tone="neutral" dot={false}>
                            全局
                          </StatusBadge>
                        ) : (
                          <StatusBadge tone="accent" dot={false}>
                            项目：
                            {projects.find((p) => p.rootPath === ev.projectPath)?.displayName ??
                              "已添加项目"}
                          </StatusBadge>
                        )}
                      </td>
                      <td>
                        <strong className="ag-mono">{ev.skillName}</strong>
                        <TechnicalDetailsDisclosure
                          items={[
                            { label: "目录位置", value: ev.installPath },
                            ...(ev.managedAssetId
                              ? [{ label: "技能编号", value: ev.managedAssetId }]
                              : []),
                          ]}
                        />
                      </td>
                      <td>
                        <StatusBadge tone={OWNERSHIP_TONES[ev.ownership]}>
                          {OWNERSHIP_LABELS[ev.ownership]}
                        </StatusBadge>
                      </td>
                      <td>
                        <div className="ag-row" style={{ gap: 6 }}>
                          <StatusBadge tone={ENABLE_STATE_TONES[ev.enableState]}>
                            {ENABLE_STATE_LABELS[ev.enableState]}
                          </StatusBadge>
                          <StatusBadge tone={loadInfo.tone}>宿主加载：{loadInfo.label}</StatusBadge>
                        </div>
                      </td>
                      <td>
                        {canQuickToggle && managedId ? (
                          <button
                            type="button"
                            role="switch"
                            aria-checked={true}
                            aria-label={`关闭 ${ev.skillName} (${HOST_DISPLAY_NAMES[ev.hostId]})`}
                            disabled={busy}
                            onClick={() =>
                              void openPlanPreview(
                                {
                                  action: "disable",
                                  assetId: managedId,
                                  targets: [ev.hostId],
                                  scope: ev.scope,
                                  ...(ev.projectPath ? { projectDir: ev.projectPath } : {}),
                                  mode: "stable",
                                },
                                true,
                              )
                            }
                            className="ag-toggle-pill ag-toggle-pill--on"
                          >
                            <span className="ag-toggle-pill__switch" aria-hidden="true">
                              <span className="ag-toggle-pill__knob" />
                            </span>
                            <span>已开</span>
                          </button>
                        ) : (
                          <span className="ag-muted">—</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {activePlan ? (
        <EnablementPlanModal
          plan={activePlan}
          busy={busy}
          onCancel={() => {
            setActivePlan(null);
            setPendingRequest(null);
          }}
          onConfirmExecute={handleConfirmExecutePlan}
          onConfirmSwitchAndExecute={handleConfirmSwitchAndExecute}
        />
      ) : null}
    </div>
  );
}
