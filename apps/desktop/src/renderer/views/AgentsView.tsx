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
import { HOST_DISPLAY_NAMES, OWNERSHIP_LABELS } from "./OverviewView";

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

function formatMatrixHostLoadState(ev: HostEnablementEvaluation): string {
  if (ev.hostLoadState === "shadowed") {
    return `同名遮蔽 (被 ${ev.shadowedByHostId ?? "高优先级目录"} 遮蔽)`;
  }
  if (ev.hostLoadState === "verified-loaded") {
    return "已核实";
  }
  return "未知";
}

export interface AgentsViewProps {
  readonly activeLibrary: RegisteredLibrary | null;
  readonly initialFocusedAssetId?: AssetId | null;
  readonly onDataMutated: () => Promise<void>;
}

export function AgentsView(props: AgentsViewProps): ReactElement {
  const { activeLibrary, initialFocusedAssetId, onDataMutated } = props;

  const [matrix, setMatrix] = useState<HostMatrixResponse | null>(null);

  // Project registration form
  const [projectDirInput, setProjectDirInput] = useState("");
  const [projectNameInput, setProjectNameInput] = useState("");

  // Fine-grained multi-host enablement controls
  const [selectedAssetId, setSelectedAssetId] = useState<string>(initialFocusedAssetId ?? "");
  const [scope, setScope] = useState<StudioHostScope>("global");
  const [enableMode, setEnableMode] = useState<"stable" | "dev">("stable");
  const [selectedProjectDir, setSelectedProjectDir] = useState<string>("");
  const [selectedHosts, setSelectedHosts] = useState<StudioHostId[]>(["codex"]);

  // Plan preview modal state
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

      {/* Fine-grained Multi-Host & Project Enablement Action Panel */}
      {activeLibrary ? (
        <section
          aria-label="多宿主精细启停控制"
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
          <h2 style={{ margin: 0, fontSize: 17 }}>按宿主与作用域精细启停（先预览影响，后执行）</h2>

          {assets.length === 0 ? (
            <p style={{ margin: 0, fontSize: 13, color: "#64748b" }}>
              当前资产库暂无受管资产，请先在“来源”页按需收藏 Skill。
            </p>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
              <div style={{ display: "flex", gap: 12, flexWrap: "wrap", alignItems: "center" }}>
                <label style={{ display: "flex", flexDirection: "column", gap: 4, flex: 1 }}>
                  <span style={{ fontSize: 12, color: "#475569" }}>目标受管资产</span>
                  <select
                    aria-label="选择目标受管资产"
                    value={selectedAssetId}
                    onChange={(e) => setSelectedAssetId(e.target.value)}
                    style={{
                      padding: "8px 10px",
                      borderRadius: 6,
                      border: "1px solid #cbd5e1",
                      backgroundColor: "#ffffff",
                    }}
                  >
                    {assets.map((asset) => (
                      <option key={asset.assetId} value={asset.assetId}>
                        {asset.skillName} · {asset.assetId} (
                        {asset.upstreamOrigin?.repoUrl ?? asset.sourceRef})
                      </option>
                    ))}
                  </select>
                </label>

                <label style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                  <span style={{ fontSize: 12, color: "#475569" }}>安装作用域</span>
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
                    style={{
                      padding: "8px 10px",
                      borderRadius: 6,
                      border: "1px solid #cbd5e1",
                      backgroundColor: "#ffffff",
                    }}
                  >
                    <option value="global">全局宿主 (Global)</option>
                    <option value="project">项目级作用域 (Project)</option>
                  </select>
                </label>

                {scope === "project" ? (
                  <>
                    <label
                      style={{ display: "flex", flexDirection: "column", gap: 4, minWidth: 220 }}
                    >
                      <span style={{ fontSize: 12, color: "#475569" }}>目标项目</span>
                      <select
                        aria-label="选择目标项目"
                        value={selectedProjectDir}
                        onChange={(e) => setSelectedProjectDir(e.target.value)}
                        style={{
                          padding: "8px 10px",
                          borderRadius: 6,
                          border: "1px solid #cbd5e1",
                          backgroundColor: "#ffffff",
                        }}
                      >
                        <option value="">-- 请选择已登记项目 --</option>
                        {projects.map((p) => (
                          <option key={p.projectId} value={p.rootPath}>
                            {p.displayName} ({p.rootPath})
                          </option>
                        ))}
                      </select>
                    </label>

                    <label style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                      <span style={{ fontSize: 12, color: "#475569" }}>启用模式</span>
                      <select
                        aria-label="选择启用模式"
                        value={enableMode}
                        onChange={(e) => setEnableMode(e.target.value as "stable" | "dev")}
                        style={{
                          padding: "8px 10px",
                          borderRadius: 6,
                          border: "1px solid #cbd5e1",
                          backgroundColor: "#ffffff",
                        }}
                      >
                        <option value="stable">稳定快照模式 (stable)</option>
                        <option value="dev">开发实时联调 (dev)</option>
                      </select>
                    </label>
                  </>
                ) : null}
              </div>

              <div
                style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}
              >
                <div style={{ display: "flex", gap: 14, flexWrap: "wrap" }}>
                  {STUDIO_HOST_IDS.map((hostId) => (
                    <label
                      key={hostId}
                      style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 13 }}
                    >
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

                <div style={{ display: "flex", gap: 8 }}>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleTriggerBarPreview("enable")}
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
                    预览并启用...
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleTriggerBarPreview("disable")}
                    style={{
                      padding: "8px 14px",
                      borderRadius: 6,
                      border: "1px solid #fecaca",
                      backgroundColor: "#fef2f2",
                      color: "#b91c1c",
                      fontWeight: 600,
                      cursor: "pointer",
                      fontSize: 13,
                    }}
                  >
                    预览并停用...
                  </button>
                </div>
              </div>
            </div>
          )}
        </section>
      ) : null}

      {/* Registered Projects Panel */}
      <section
        aria-label="项目级目标管理"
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
        <h2 style={{ margin: 0, fontSize: 16 }}>已登记业务项目目录（{projects.length}）</h2>
        <form
          onSubmit={(e) => void handleRegisterProject(e)}
          style={{ display: "flex", gap: 8, flexWrap: "wrap" }}
        >
          <input
            aria-label="登记项目目录路径"
            type="text"
            value={projectDirInput}
            onChange={(e) => setProjectDirInput(e.target.value)}
            placeholder="/path/to/your-project"
            style={{
              flex: 1,
              minWidth: 240,
              padding: "8px 10px",
              borderRadius: 6,
              border: "1px solid #cbd5e1",
              fontSize: 13,
            }}
          />
          <button
            type="button"
            onClick={() => void handlePickProjectDir()}
            style={{
              padding: "8px 12px",
              borderRadius: 6,
              border: "1px solid #cbd5e1",
              backgroundColor: "#f8fafc",
              cursor: "pointer",
              fontSize: 13,
            }}
          >
            选择目录...
          </button>
          <input
            aria-label="项目显示名称"
            type="text"
            value={projectNameInput}
            onChange={(e) => setProjectNameInput(e.target.value)}
            placeholder="项目名称（可选）"
            style={{
              width: 160,
              padding: "8px 10px",
              borderRadius: 6,
              border: "1px solid #cbd5e1",
              fontSize: 13,
            }}
          />
          <button
            type="submit"
            disabled={busy}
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
            登记项目
          </button>
        </form>

        {projects.length > 0 ? (
          <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
            {projects.map((proj) => (
              <div
                key={proj.projectId}
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  padding: "8px 10px",
                  borderRadius: 6,
                  border: "1px solid #f1f5f9",
                  backgroundColor: "#f8fafc",
                  fontSize: 13,
                }}
              >
                <span>
                  <strong>{proj.displayName}</strong> — {proj.rootPath}
                </span>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleUnregisterProject(proj.projectId)}
                  style={{
                    padding: "4px 8px",
                    borderRadius: 6,
                    border: "1px solid #cbd5e1",
                    backgroundColor: "#ffffff",
                    cursor: "pointer",
                    fontSize: 12,
                  }}
                >
                  移除登记
                </button>
              </div>
            ))}
          </div>
        ) : null}
      </section>

      {/* Live Host & Project Enablement Status Matrix */}
      <section
        aria-label="宿主与项目现场安装状态面板"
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
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <div>
            <h2 style={{ margin: 0, fontSize: 16 }}>
              宿主与项目启用状态矩阵（共 {evaluations.length} 项现场安装）
            </h2>
            <div style={{ fontSize: 12, color: "#64748b", marginTop: 2 }}>
              严格区分“已安装 / 已启用 /
              宿主实际加载（缺乏宿主实证时如实标为未知）”及“其他已登记库受管”
            </div>
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={() => void loadMatrix()}
            style={{
              padding: "6px 12px",
              borderRadius: 6,
              border: "1px solid #cbd5e1",
              backgroundColor: "#ffffff",
              cursor: "pointer",
              fontSize: 13,
            }}
          >
            重新核验现场
          </button>
        </div>

        {evaluations.length === 0 ? (
          <p style={{ margin: 0, fontSize: 13, color: "#64748b" }}>
            当前全局宿主与已登记项目目录中暂无已启用或外部安装的 Skill。
          </p>
        ) : (
          <table
            aria-label="宿主与项目启用状态矩阵"
            style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}
          >
            <thead>
              <tr style={{ borderBottom: "1px solid #e2e8f0", textAlign: "left" }}>
                <th style={{ padding: "8px 6px" }}>宿主 / 共享联动</th>
                <th style={{ padding: "8px 6px" }}>作用域</th>
                <th style={{ padding: "8px 6px" }}>Skill 名称 & 资产 ID</th>
                <th style={{ padding: "8px 6px" }}>归属标记</th>
                <th style={{ padding: "8px 6px" }}>安装 / 启用 / 宿主实际加载</th>
              </tr>
            </thead>
            <tbody>
              {evaluations.map((ev) => (
                <tr key={ev.installPath} style={{ borderBottom: "1px solid #f1f5f9" }}>
                  <td style={{ padding: "8px 6px" }}>
                    {ev.sharedHosts.length > 1
                      ? `${ev.sharedHosts.map((h) => HOST_DISPLAY_NAMES[h]).join(" + ")} (共享目录)`
                      : HOST_DISPLAY_NAMES[ev.hostId]}
                  </td>
                  <td style={{ padding: "8px 6px" }}>
                    {ev.scope === "global" ? "全局" : `项目 (${ev.projectPath ?? ""})`}
                  </td>
                  <td style={{ padding: "8px 6px" }}>
                    <strong>{ev.skillName}</strong>
                    {ev.managedAssetId ? (
                      <div style={{ fontSize: 11, color: "#64748b" }}>{ev.managedAssetId}</div>
                    ) : null}
                  </td>
                  <td style={{ padding: "8px 6px" }}>{OWNERSHIP_LABELS[ev.ownership]}</td>
                  <td style={{ padding: "8px 6px" }}>
                    {ev.installState === "installed" ? "已安装" : "未安装"} /{" "}
                    {ENABLE_STATE_LABELS[ev.enableState]} / 宿主加载：
                    {formatMatrixHostLoadState(ev)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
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
