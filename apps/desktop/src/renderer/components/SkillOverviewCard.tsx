import type {
  AssetManifestEntry,
  AssetStructuredOverview,
  HostEnablementEvaluation,
  RegisteredProject,
  SkillAuditReport,
  StudioHostId,
  StudioHostScope,
} from "@skill-studio/shared";
import { type ReactElement, useEffect, useState } from "react";
import { HOST_DISPLAY_NAMES } from "../views/OverviewView";
import { EnablementPlanModal, type EnablementPlanViewData } from "./EnablementPlanModal";
import { type SemanticBadgeTone, StatusBadge, StudioIcon } from "./StudioIcons";
import { TechnicalDetailsDisclosure } from "./TechnicalDetailsDisclosure";
import { StudioSelect } from "./ui";

interface DetectedHostInfo {
  readonly id: StudioHostId;
  readonly displayName: string;
  readonly isPrimaryHost: boolean;
  readonly detectedOnMachine?: boolean;
  readonly statusHint?: string | null;
}

interface HostMatrixLightResponse {
  readonly hosts: DetectedHostInfo[];
  readonly projects: RegisteredProject[];
  readonly evaluations: HostEnablementEvaluation[];
}

export interface SkillOverviewCardProps {
  readonly asset: AssetManifestEntry;
  readonly overview: AssetStructuredOverview;
  readonly activeEnablements: readonly HostEnablementEvaluation[];
  readonly onSelectFileInEditor?: (relativePath: string) => void;
  readonly onExportZip: () => Promise<void> | void;
  readonly onMutated: () => Promise<void> | void;
}

function formatAuditSummaryBadge(
  audit: SkillAuditReport,
  acknowledgedRisk: boolean,
): { label: string; tone: SemanticBadgeTone } {
  if (audit.highestLevel === "fatal") {
    return { label: "文件有损坏或越界（不可用）", tone: "danger" };
  }
  if (audit.highestLevel === "security" || acknowledgedRisk) {
    return { label: "含安全风险提醒", tone: "danger" };
  }
  if (audit.highestLevel === "compat") {
    return { label: "体检通过（含兼容小提醒）", tone: "warning" };
  }
  return { label: "安全与质量体检通过", tone: "success" };
}

/**
 * Top human-friendly skill instruction card + in-place smart toggle bar (`FR-010`, `FR-011`, `FR-012`).
 */
export function SkillOverviewCard(props: SkillOverviewCardProps): ReactElement {
  const { asset, overview, activeEnablements, onSelectFileInEditor, onExportZip, onMutated } =
    props;

  const [hosts, setHosts] = useState<DetectedHostInfo[]>([]);
  const [projects, setProjects] = useState<RegisteredProject[]>([]);
  const [evaluations, setEvaluations] = useState<HostEnablementEvaluation[]>([]);
  const [targetScopeValue, setTargetScopeValue] = useState<string>("global");
  const [showAuditDetails, setShowAuditDetails] = useState(false);

  const [pendingToggle, setPendingToggle] = useState<{
    action: "enable" | "disable";
    hostId: StudioHostId;
    scope: StudioHostScope;
    projectDir?: string;
  } | null>(null);
  const [modalPlan, setModalPlan] = useState<EnablementPlanViewData | null>(null);
  const [busy, setBusy] = useState(false);
  const [inlineMsg, setInlineMsg] = useState<string | null>(null);
  const [inlineErr, setInlineErr] = useState<string | null>(null);

  useEffect(() => {
    let mounted = true;
    const triggerKey = `${asset.assetId}:${activeEnablements.length}`;
    void window.skillStudio.invoke<HostMatrixLightResponse>("host:listMatrix").then((resp) => {
      if (!mounted || !resp.ok || !resp.data || !triggerKey) return;
      setHosts(resp.data.hosts.filter((h) => h.isPrimaryHost));
      setProjects(resp.data.projects);
      setEvaluations(resp.data.evaluations);
    });
    return () => {
      mounted = false;
    };
  }, [activeEnablements.length, asset.assetId]);

  const isGlobal = targetScopeValue === "global";
  const currentProjectDir = isGlobal ? undefined : targetScopeValue;

  function isEnabledOnHost(hostId: StudioHostId): boolean {
    return evaluations.some(
      (ev) =>
        ev.ownership === "managed-active-library" &&
        ev.managedAssetId === asset.assetId &&
        ev.enableState === "enabled" &&
        ev.sharedHosts.includes(hostId) &&
        (isGlobal
          ? ev.scope === "global"
          : ev.scope === "project" && ev.projectPath === currentProjectDir),
    );
  }

  async function refreshLocalMatrix(): Promise<void> {
    const resp = await window.skillStudio.invoke<HostMatrixLightResponse>("host:listMatrix");
    if (resp.ok && resp.data) {
      setHosts(resp.data.hosts.filter((h) => h.isPrimaryHost));
      setProjects(resp.data.projects);
      setEvaluations(resp.data.evaluations);
    }
  }

  async function handleSmartToggle(hostId: StudioHostId): Promise<void> {
    const currentlyOn = isEnabledOnHost(hostId);
    const action: "enable" | "disable" = currentlyOn ? "disable" : "enable";
    const scope: StudioHostScope = isGlobal ? "global" : "project";

    setInlineErr(null);
    setInlineMsg(null);
    setBusy(true);
    try {
      const planResp = await window.skillStudio.invoke<EnablementPlanViewData>("enablement:plan", {
        action,
        assetId: asset.assetId,
        targets: [hostId],
        scope,
        ...(currentProjectDir ? { projectDir: currentProjectDir } : {}),
        mode: "stable",
        allowSwitchConflict: false,
      });
      if (!planResp.ok || !planResp.data) {
        setInlineErr(planResp.error?.message ?? "检查开关状态失败");
        return;
      }

      const plan = planResp.data;
      if (plan.requiresConfirmation !== false || !plan.canExecute) {
        setPendingToggle({
          action,
          hostId,
          scope,
          ...(currentProjectDir ? { projectDir: currentProjectDir } : {}),
        });
        setModalPlan(plan);
        return;
      }

      // 1-click instant toggle when zero conflict, zero cross-host side effect, and clean safety!
      const execResp = await window.skillStudio.invoke<{ changedInstallPaths: string[] }>(
        "enablement:execute",
        {
          action,
          assetId: asset.assetId,
          targets: [hostId],
          scope,
          ...(currentProjectDir ? { projectDir: currentProjectDir } : {}),
          mode: "stable",
          allowSwitchConflict: false,
          planDigest: plan.planDigest,
        },
      );
      if (!execResp.ok) {
        setInlineErr(execResp.error?.message ?? "切换开关失败");
        return;
      }
      setInlineMsg(
        `已在 ${HOST_DISPLAY_NAMES[hostId]} 中${action === "enable" ? "开启" : "关闭"}“${asset.skillName}”`,
      );
      await refreshLocalMatrix();
      await onMutated();
    } finally {
      setBusy(false);
    }
  }

  async function handleOpenAssetFolder(): Promise<void> {
    setInlineErr(null);
    setInlineMsg(null);
    try {
      const resp = await window.skillStudio.invoke<{ opened: boolean; path: string }>(
        "shell:openPath",
        { assetId: asset.assetId },
      );
      if (!resp.ok || !resp.data) {
        setInlineErr(resp.error?.message ?? "打开技能所在目录失败");
        return;
      }
      setInlineMsg(`已在访达中打开目录：${resp.data.path}`);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      setInlineErr(
        message.includes("No handler registered")
          ? "桌面端主进程尚未重启（请 Ctrl+C 停止后重新运行 pnpm studio:desktop:dev）"
          : `打开技能所在目录失败：${message}`,
      );
    }
  }

  async function handleConfirmModalExecute(): Promise<void> {
    if (!modalPlan || !pendingToggle) return;
    setBusy(true);
    setInlineErr(null);
    try {
      const execResp = await window.skillStudio.invoke("enablement:execute", {
        action: pendingToggle.action,
        assetId: asset.assetId,
        targets: [pendingToggle.hostId],
        scope: pendingToggle.scope,
        ...(pendingToggle.projectDir ? { projectDir: pendingToggle.projectDir } : {}),
        mode: "stable",
        allowSwitchConflict: modalPlan.allowSwitchConflict,
        planDigest: modalPlan.planDigest,
      });
      if (!execResp.ok) {
        setInlineErr(execResp.error?.message ?? "执行开关变更失败");
        return;
      }
      setInlineMsg(
        `已在 ${HOST_DISPLAY_NAMES[pendingToggle.hostId]} 中${pendingToggle.action === "enable" ? "开启" : "关闭"}“${asset.skillName}”`,
      );
      setModalPlan(null);
      setPendingToggle(null);
      await refreshLocalMatrix();
      await onMutated();
    } finally {
      setBusy(false);
    }
  }

  async function handleConfirmSwitchAndExecute(): Promise<void> {
    if (!pendingToggle) return;
    setBusy(true);
    setInlineErr(null);
    try {
      const switchPlan = await window.skillStudio.invoke<EnablementPlanViewData>(
        "enablement:plan",
        {
          action: "enable",
          assetId: asset.assetId,
          targets: [pendingToggle.hostId],
          scope: pendingToggle.scope,
          ...(pendingToggle.projectDir ? { projectDir: pendingToggle.projectDir } : {}),
          mode: "stable",
          allowSwitchConflict: true,
        },
      );
      if (!switchPlan.ok || !switchPlan.data) {
        setInlineErr(switchPlan.error?.message ?? "生成版本切换计划失败");
        return;
      }
      const execResp = await window.skillStudio.invoke("enablement:execute", {
        action: "enable",
        assetId: asset.assetId,
        targets: [pendingToggle.hostId],
        scope: pendingToggle.scope,
        ...(pendingToggle.projectDir ? { projectDir: pendingToggle.projectDir } : {}),
        mode: "stable",
        allowSwitchConflict: true,
        planDigest: switchPlan.data.planDigest,
      });
      if (!execResp.ok) {
        setInlineErr(execResp.error?.message ?? "切换同名版本失败");
        return;
      }
      setInlineMsg(`已切换并在 ${HOST_DISPLAY_NAMES[pendingToggle.hostId]} 中开启当前版本`);
      setModalPlan(null);
      setPendingToggle(null);
      await refreshLocalMatrix();
      await onMutated();
    } finally {
      setBusy(false);
    }
  }

  const auditBadge = formatAuditSummaryBadge(
    overview.audit,
    asset.securityRiskAcknowledgedAt !== undefined,
  );

  return (
    <section aria-label="技能说明书概览卡" className="ag-card">
      <div className="ag-row-between">
        <div className="ag-row">
          <StudioIcon name="sparkles" size={16} />
          <strong style={{ fontSize: 14.5 }}>技能说明书与快捷开关</strong>
          <StatusBadge tone={overview.invocationMode === "explicit" ? "accent" : "primary"}>
            {overview.invocationLabel}
          </StatusBadge>
          <StatusBadge tone={auditBadge.tone}>{auditBadge.label}</StatusBadge>
          {overview.audit.compatLabels.map((label) => (
            <StatusBadge key={label} tone="neutral" dot={false}>
              {label}
            </StatusBadge>
          ))}
        </div>

        <div className="ag-row">
          {overview.audit.issues.length > 0 ? (
            <button
              type="button"
              onClick={() => setShowAuditDetails((v) => !v)}
              className="ag-btn ag-btn--sm"
            >
              {showAuditDetails ? "收起体检明细" : `查看体检明细 (${overview.audit.issues.length})`}
            </button>
          ) : null}
          <button
            type="button"
            onClick={() => void handleOpenAssetFolder()}
            className="ag-btn ag-btn--sm"
          >
            <StudioIcon name="folder" size={13} />
            <span>打开所在目录</span>
          </button>
          <button type="button" onClick={() => void onExportZip()} className="ag-btn ag-btn--sm">
            导出干净 .zip 分享包
          </button>
        </div>
      </div>

      <p style={{ margin: 0, fontSize: 13.5, lineHeight: 1.55 }} className="ag-secondary">
        {overview.summary}
      </p>

      {showAuditDetails && overview.audit.issues.length > 0 ? (
        <div
          className={
            overview.audit.highestLevel === "security" || overview.audit.highestLevel === "fatal"
              ? "ag-banner ag-banner--danger ag-banner--stack"
              : "ag-banner ag-banner--warning ag-banner--stack"
          }
        >
          <strong>安全与质量体检明细：</strong>
          <ul style={{ margin: 0, paddingLeft: 18 }}>
            {overview.audit.issues.map((issue) => (
              <li
                key={`${issue.ruleId}:${issue.file}:${issue.line ?? 0}:${issue.message}`}
                style={{ marginBottom: 4 }}
              >
                <strong>{issue.title}</strong>（<code>{issue.file}</code>
                {issue.line ? ` 第 ${issue.line} 行` : ""}）：{issue.message}{" "}
                <span className="ag-muted">建议：{issue.remediation}</span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {/* Package contents summary */}
      <div className="ag-row" style={{ gap: 6 }}>
        <span className="ag-muted">包内包含（共 {overview.totalFileCount} 个文件）：</span>
        <button
          type="button"
          onClick={() => onSelectFileInEditor?.("SKILL.md")}
          className="ag-btn ag-btn--sm"
          style={{ padding: "2px 8px", fontSize: 11.5 }}
        >
          主说明 SKILL.md
        </button>
        {overview.referenceFiles.map((rel) => (
          <button
            key={rel}
            type="button"
            onClick={() => onSelectFileInEditor?.(rel)}
            className="ag-btn ag-btn--sm"
            style={{ padding: "2px 8px", fontSize: 11.5 }}
          >
            参考文档：{rel.replace(/^references\//, "")}
          </button>
        ))}
        {overview.scriptFiles.map((rel) => (
          <button
            key={rel}
            type="button"
            onClick={() => onSelectFileInEditor?.(rel)}
            className="ag-btn ag-btn--sm"
            style={{ padding: "2px 8px", fontSize: 11.5 }}
          >
            自动化脚本：{rel.replace(/^scripts\//, "")}
          </button>
        ))}
      </div>

      {/* In-place 1-click smart toggle bar */}
      <div className="ag-subcard">
        <div className="ag-row-between">
          <div className="ag-row">
            <span style={{ fontSize: 12.5, fontWeight: 600 }}>原地一键开关：</span>
            <StudioSelect
              aria-label="原位开关目标范围"
              variant="compact"
              value={targetScopeValue}
              onValueChange={setTargetScopeValue}
              options={[
                { value: "global", label: "所有项目通用（全局）" },
                ...projects.map((p) => ({
                  value: p.rootPath,
                  label: `仅项目：${p.displayName}`,
                })),
              ]}
            />
          </div>
          <span className="ag-muted">
            无冲突时点一下立即生效；有共用目录或同名版本时会先弹窗提醒
          </span>
        </div>

        <div className="ag-row" style={{ gap: 8 }}>
          {hosts.map((host) => {
            const on = isEnabledOnHost(host.id);
            return (
              <button
                key={host.id}
                type="button"
                role="switch"
                aria-checked={on}
                aria-label={`在 ${host.displayName} 中开关 ${asset.skillName}`}
                disabled={busy}
                onClick={() => void handleSmartToggle(host.id)}
                className={`ag-toggle-pill ${on ? "ag-toggle-pill--on" : ""}`}
                title={host.statusHint ?? undefined}
              >
                <span className="ag-toggle-pill__switch" aria-hidden="true">
                  <span className="ag-toggle-pill__knob" />
                </span>
                <span>{host.displayName}</span>
                {host.detectedOnMachine === false ? (
                  <span className="ag-muted" style={{ fontSize: 10.5 }}>
                    (未检测到，可预配)
                  </span>
                ) : null}
              </button>
            );
          })}
        </div>

        {inlineMsg ? (
          <div style={{ fontSize: 12, color: "var(--ag-success)" }}>{inlineMsg}</div>
        ) : null}
        {inlineErr ? (
          <div role="alert" style={{ fontSize: 12, color: "var(--ag-error)" }}>
            {inlineErr}
          </div>
        ) : null}
      </div>

      <TechnicalDetailsDisclosure
        testId="skill-detail-technical-disclosure"
        items={[
          { label: "技能英文名", value: asset.skillName },
          { label: "内部唯一编号", value: asset.assetId },
          { label: "存储来源标识", value: asset.sourceRef },
          ...(asset.upstreamOrigin?.repoUrl
            ? [{ label: "原始仓库或位置", value: asset.upstreamOrigin.repoUrl }]
            : []),
          ...(asset.activeStableSnapshotId
            ? [{ label: "当前生效正式版编号", value: asset.activeStableSnapshotId }]
            : []),
        ]}
      />

      {modalPlan ? (
        <EnablementPlanModal
          plan={modalPlan}
          busy={busy}
          onCancel={() => {
            setModalPlan(null);
            setPendingToggle(null);
          }}
          onConfirmExecute={handleConfirmModalExecute}
          onConfirmSwitchAndExecute={handleConfirmSwitchAndExecute}
        />
      ) : null}
    </section>
  );
}
