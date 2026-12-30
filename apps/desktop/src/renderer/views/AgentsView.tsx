import {
  type AssetId,
  type AssetManifestEntry,
  type HostEnablementEvaluation,
  type RegisteredLibrary,
  type RegisteredProject,
  STUDIO_HOST_IDS,
  type StudioHostId,
  type StudioHostScope,
} from "@skill-studio/shared";
import { type FormEvent, type ReactElement, useCallback, useEffect, useRef, useState } from "react";
import {
  EnablementPlanModal,
  type EnablementPlanViewData,
} from "../components/EnablementPlanModal";
import { type SemanticBadgeTone, StatusBadge, StudioIcon } from "../components/StudioIcons";
import { HOST_DISPLAY_NAMES, OWNERSHIP_LABELS, OWNERSHIP_TONES } from "./OverviewView";

interface HostMatrixResponse {
  readonly activeLibrary: RegisteredLibrary | null;
  readonly hosts: Array<{
    readonly id: StudioHostId;
    readonly displayName: string;
    readonly isPrimaryHost: boolean;
  }>;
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
  enabled: "已启用",
  conflict: "异常冲突",
  disabled: "未启用",
};

const ENABLE_STATE_TONES: Readonly<
  Record<HostEnablementEvaluation["enableState"], SemanticBadgeTone>
> = {
  enabled: "success",
  conflict: "danger",
  disabled: "neutral",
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
    return { label: "已核实", tone: "success" };
  }
  return { label: "未知", tone: "neutral" };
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
      title: "选择要登记的业务项目目录",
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
      setErrorMessage("请输入要登记的项目目录路径");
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
      setStatusMessage(`已登记项目：${resp.data.displayName} (${resp.data.rootPath})`);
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
        setErrorMessage(resp.error?.message ?? "移除项目登记失败");
        return;
      }
      setStatusMessage("已移除项目登记（原项目目录内现有链接未作改动）");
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

  async function openPlanPreview(req: PendingEnablementRequest): Promise<void> {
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
        setErrorMessage(resp.error?.message ?? "生成启停预览计划失败");
        return;
      }
      setPendingRequest(req);
      setActivePlan(resp.data);
    } finally {
      setBusy(false);
    }
  }

  async function handleTriggerBarPreview(action: "enable" | "disable"): Promise<void> {
    if (!selectedAssetId) {
      setErrorMessage("请先选择目标受管资产");
      return;
    }
    if (selectedHosts.length === 0) {
      setErrorMessage("请至少勾选一个目标宿主");
      return;
    }
    if (scope === "project" && !selectedProjectDir) {
      setErrorMessage("项目级作用域请先登记并选择目标项目目录");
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
        setErrorMessage(resp.error?.message ?? "执行启停变更失败");
        return;
      }
      setStatusMessage(
        `已完成${pendingRequest.action === "enable" ? "启用" : "停用"}：${activePlan.skillName}（底层物理写入数: ${resp.data.changedInstallPaths.length}）`,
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
        setErrorMessage(switchPlanResp.error?.message ?? "生成同名切换计划失败");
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
        setErrorMessage(execResp.error?.message ?? "执行同名原子切换失败");
        return;
      }

      setStatusMessage(
        `已完成同名受管资产一步原子切换：${switchPlanResp.data.skillName} -> ${pendingRequest.assetId}`,
      );
      setActivePlan(null);
      setPendingRequest(null);
      await loadMatrix();
      await onDataMutated();
    } finally {
      setBusy(false);
    }
  }

  const assets = matrix?.assets ?? [];
  const projects = matrix?.projects ?? [];
  const evaluations = matrix?.evaluations ?? [];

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
        <section aria-label="多宿主精细启停控制" className="ag-card">
          <h2 className="ag-section-title">按宿主与作用域精细启停（先预览影响，后执行）</h2>

          {assets.length === 0 ? (
            <p className="ag-muted" style={{ margin: 0 }}>
              当前资产库暂无受管资产，请先在“来源”页按需收藏 Skill。
            </p>
          ) : (
            <div className="ag-stack-sm">
              <div className="ag-row" style={{ alignItems: "flex-end" }}>
                <label className="ag-field" style={{ flex: 1, minWidth: 240 }}>
                  <span className="ag-field__label">目标受管资产</span>
                  <select
                    aria-label="选择目标受管资产"
                    value={selectedAssetId}
                    onChange={(e) => setSelectedAssetId(e.target.value)}
                    className="ag-select ag-mono"
                  >
                    {assets.map((asset) => (
                      <option key={asset.assetId} value={asset.assetId}>
                        {asset.skillName} · {asset.assetId} (
                        {asset.upstreamOrigin?.repoUrl ?? asset.sourceRef})
                      </option>
                    ))}
                  </select>
                </label>

                <label className="ag-field">
                  <span className="ag-field__label">安装作用域</span>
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
                    <option value="global">全局宿主 (Global)</option>
                    <option value="project">项目级作用域 (Project)</option>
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
                        <option value="">-- 请选择已登记项目 --</option>
                        {projects.map((p) => (
                          <option key={p.projectId} value={p.rootPath}>
                            {p.displayName} ({p.rootPath})
                          </option>
                        ))}
                      </select>
                    </label>

                    <label className="ag-field">
                      <span className="ag-field__label">启用模式</span>
                      <select
                        aria-label="选择启用模式"
                        value={enableMode}
                        onChange={(e) => setEnableMode(e.target.value as "stable" | "dev")}
                        className="ag-select"
                      >
                        <option value="stable">稳定快照模式 (stable)</option>
                        <option value="dev">开发实时联调 (dev)</option>
                      </select>
                    </label>
                  </>
                ) : null}
              </div>

              <div className="ag-row-between" style={{ paddingTop: 4 }}>
                <div className="ag-row" style={{ gap: 14 }}>
                  {STUDIO_HOST_IDS.map((hostId) => (
                    <label key={hostId} className="ag-checkbox-label">
                      <input
                        type="checkbox"
                        aria-label={`勾选目标宿主 ${hostId}`}
                        checked={selectedHosts.includes(hostId)}
                        onChange={() => toggleHostTarget(hostId)}
                      />
                      <span>{HOST_DISPLAY_NAMES[hostId]}</span>
                    </label>
                  ))}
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
      ) : null}

      <section aria-label="项目级目标管理" className="ag-card">
        <h2 className="ag-section-title">已登记业务项目目录（{projects.length}）</h2>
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
                  <span>
                    <strong>{proj.displayName}</strong> —{" "}
                    <code className="ag-break-all">{proj.rootPath}</code>
                  </span>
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
              宿主与项目启用状态矩阵（共 {evaluations.length} 项现场安装）
            </h2>
            <p className="ag-section-subtitle">
              严格区分“已安装 / 已启用 /
              宿主实际加载（缺乏宿主实证时如实标为未知）”及“其他已登记库受管”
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
            当前全局宿主与已登记项目目录中暂无已启用或外部安装的 Skill。
          </p>
        ) : (
          <div className="ag-table-wrap">
            <table aria-label="宿主与项目启用状态矩阵" className="ag-table">
              <thead>
                <tr>
                  <th>宿主 / 共享联动</th>
                  <th>作用域</th>
                  <th>Skill 名称 & 资产 ID</th>
                  <th>归属标记</th>
                  <th>安装 / 启用 / 宿主实际加载</th>
                </tr>
              </thead>
              <tbody>
                {evaluations.map((ev) => {
                  const loadInfo = formatMatrixHostLoadState(ev);
                  return (
                    <tr key={ev.installPath}>
                      <td>
                        {ev.sharedHosts.length > 1
                          ? `${ev.sharedHosts.map((h) => HOST_DISPLAY_NAMES[h]).join(" + ")} (共享目录)`
                          : HOST_DISPLAY_NAMES[ev.hostId]}
                      </td>
                      <td>
                        {ev.scope === "global" ? (
                          <StatusBadge tone="neutral" dot={false}>
                            全局
                          </StatusBadge>
                        ) : (
                          <span>
                            项目 (<code>{ev.projectPath ?? ""}</code>)
                          </span>
                        )}
                      </td>
                      <td>
                        <strong className="ag-mono">{ev.skillName}</strong>
                        {ev.managedAssetId ? (
                          <div className="ag-muted ag-mono">{ev.managedAssetId}</div>
                        ) : null}
                      </td>
                      <td>
                        <StatusBadge tone={OWNERSHIP_TONES[ev.ownership]}>
                          {OWNERSHIP_LABELS[ev.ownership]}
                        </StatusBadge>
                      </td>
                      <td>
                        <div className="ag-row" style={{ gap: 6 }}>
                          <StatusBadge
                            tone={ev.installState === "installed" ? "primary" : "neutral"}
                            dot={false}
                          >
                            {ev.installState === "installed" ? "已安装" : "未安装"}
                          </StatusBadge>
                          <StatusBadge tone={ENABLE_STATE_TONES[ev.enableState]}>
                            {ENABLE_STATE_LABELS[ev.enableState]}
                          </StatusBadge>
                          <StatusBadge tone={loadInfo.tone}>宿主加载：{loadInfo.label}</StatusBadge>
                        </div>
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
