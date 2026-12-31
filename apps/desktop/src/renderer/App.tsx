import type { AssetId, RegisteredLibrary } from "@skill-studio/shared";
import { lazy, type ReactElement, Suspense, useCallback, useEffect, useRef, useState } from "react";
import "../preload/bridge";
import { GitStatusBarBadge } from "./components/GitSyncPanel";
import { StudioIcon, type StudioIconName } from "./components/StudioIcons";
import { StudioSelect } from "./components/ui";
import { type StudioThemePreference, useStudioTheme } from "./theme/useStudioTheme";
import { OverviewView } from "./views/OverviewView";

const AgentsView = lazy(async () => ({
  default: (await import("./views/AgentsView")).AgentsView,
}));
const DoctorView = lazy(async () => ({
  default: (await import("./views/DoctorView")).DoctorView,
}));
const LibraryView = lazy(async () => ({
  default: (await import("./views/LibraryView")).LibraryView,
}));
const SettingsView = lazy(async () => ({
  default: (await import("./views/SettingsView")).SettingsView,
}));
const SourcesView = lazy(async () => ({
  default: (await import("./views/SourcesView")).SourcesView,
}));
const UpdatesView = lazy(async () => ({
  default: (await import("./views/UpdatesView")).UpdatesView,
}));
const WorkflowsView = lazy(async () => ({
  default: (await import("./views/WorkflowsView")).WorkflowsView,
}));

export type StudioNavSection =
  "overview" | "library" | "sources" | "workflows" | "updates" | "agents" | "doctor" | "settings";

export interface NavItem {
  readonly id: StudioNavSection;
  readonly zhLabel: string;
  readonly icon: StudioIconName;
}

export interface NavGroup {
  readonly groupId: "workspace" | "assets" | "operations";
  readonly groupLabel: "工作台" | "技能与组合" | "工具与维护";
  readonly items: readonly NavItem[];
}

const OVERVIEW_NAV_ITEM: NavItem = {
  id: "overview",
  zhLabel: "概览",
  icon: "overview",
};

export const STUDIO_NAV_GROUPS: readonly NavGroup[] = [
  {
    groupId: "workspace",
    groupLabel: "工作台",
    items: [OVERVIEW_NAV_ITEM],
  },
  {
    groupId: "assets",
    groupLabel: "技能与组合",
    items: [
      { id: "library", zhLabel: "技能库", icon: "library" },
      { id: "sources", zhLabel: "来源", icon: "sources" },
      { id: "workflows", zhLabel: "工作流", icon: "workflows" },
    ],
  },
  {
    groupId: "operations",
    groupLabel: "工具与维护",
    items: [
      { id: "updates", zhLabel: "更新中心", icon: "updates" },
      { id: "agents", zhLabel: "应用工具", icon: "agents" },
      { id: "doctor", zhLabel: "健康检查", icon: "doctor" },
      { id: "settings", zhLabel: "设置", icon: "settings" },
    ],
  },
];

export const STUDIO_NAV_ITEMS: readonly NavItem[] = STUDIO_NAV_GROUPS.flatMap((g) => g.items);

const THEME_OPTIONS: ReadonlyArray<{
  readonly id: StudioThemePreference;
  readonly label: string;
  readonly tooltip: string;
  readonly icon: StudioIconName;
}> = [
  { id: "dark", label: "深色", tooltip: "深色外观", icon: "moon" },
  { id: "light", label: "浅色", tooltip: "浅色外观", icon: "sun" },
  { id: "system", label: "系统", tooltip: "跟随系统外观", icon: "monitor" },
];

function detectMacPlatform(): boolean {
  if (typeof navigator === "undefined") {
    return false;
  }
  return /Mac/i.test(navigator.platform || navigator.userAgent);
}

export function App(): ReactElement {
  const { preference: themePreference, setPreference: setThemePreference } = useStudioTheme();
  const [activeNav, setActiveNav] = useState<StudioNavSection>("overview");
  const [libraries, setLibraries] = useState<RegisteredLibrary[]>([]);
  const [activeLibrary, setActiveLibrary] = useState<RegisteredLibrary | null>(null);
  const [focusedAssetId, setFocusedAssetId] = useState<AssetId | null>(null);
  const [topErrorMessage, setTopErrorMessage] = useState<string | null>(null);
  const [refreshState, setRefreshState] = useState<"idle" | "refreshing" | "refreshed">("idle");
  const refreshTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const isMac = detectMacPlatform();

  const fetchLibraries = useCallback(async (): Promise<boolean> => {
    const [listResp, activeResp] = await Promise.all([
      window.skillStudio.invoke<RegisteredLibrary[]>("library:list"),
      window.skillStudio.invoke<RegisteredLibrary | null>("library:getActive"),
    ]);
    let ok = true;
    if (!listResp.ok) {
      ok = false;
      setTopErrorMessage(listResp.error?.message ?? "读取技能库列表失败");
    } else if (listResp.data) {
      setLibraries(listResp.data);
    }
    if (!activeResp.ok) {
      ok = false;
      setTopErrorMessage(activeResp.error?.message ?? "读取当前技能库失败");
    } else {
      setActiveLibrary(activeResp.data ?? null);
    }
    return ok;
  }, []);

  const refreshLibraries = useCallback(async (): Promise<void> => {
    await fetchLibraries();
  }, [fetchLibraries]);

  useEffect(() => {
    void refreshLibraries();
    return () => {
      if (refreshTimerRef.current) {
        clearTimeout(refreshTimerRef.current);
      }
    };
  }, [refreshLibraries]);

  async function handleTopbarRefresh(): Promise<void> {
    if (refreshState === "refreshing") {
      return;
    }
    if (refreshTimerRef.current) {
      clearTimeout(refreshTimerRef.current);
      refreshTimerRef.current = null;
    }
    setTopErrorMessage(null);
    setRefreshState("refreshing");
    try {
      const ok = await fetchLibraries();
      if (ok) {
        setRefreshState("refreshed");
        refreshTimerRef.current = setTimeout(() => {
          setRefreshState("idle");
          refreshTimerRef.current = null;
        }, 1500);
      } else {
        setRefreshState("idle");
      }
    } catch {
      setRefreshState("idle");
    }
  }

  async function handleSwitchLibrary(libraryId: string): Promise<void> {
    setTopErrorMessage(null);
    const resp = await window.skillStudio.invoke<RegisteredLibrary>("library:switchActive", {
      libraryIdOrDir: libraryId,
    });
    if (!resp.ok) {
      setTopErrorMessage(resp.error?.message ?? "切换技能库失败");
      return;
    }
    setFocusedAssetId(null);
    await refreshLibraries();
  }

  function handleOpenAssetInLibrary(assetId: AssetId): void {
    setFocusedAssetId(assetId);
    setActiveNav("library");
  }

  function handleNavigateToAgents(assetId?: AssetId): void {
    if (assetId) {
      setFocusedAssetId(assetId);
    }
    setActiveNav("agents");
  }

  const activeItem = STUDIO_NAV_ITEMS.find((item) => item.id === activeNav) ?? OVERVIEW_NAV_ITEM;
  const isFillSplitView =
    (activeNav === "library" || activeNav === "workflows") && activeLibrary !== null;

  function renderActiveMainView(): ReactElement {
    if (activeNav === "overview") {
      return (
        <OverviewView
          activeLibrary={activeLibrary}
          onLibraryChanged={refreshLibraries}
          onOpenAssetInLibrary={handleOpenAssetInLibrary}
          onNavigate={setActiveNav}
        />
      );
    }
    if (activeNav === "library") {
      return (
        <LibraryView
          key={activeLibrary?.libraryId ?? "no-active-library"}
          activeLibrary={activeLibrary}
          initialSelectedAssetId={focusedAssetId}
          onDataMutated={refreshLibraries}
        />
      );
    }
    if (activeNav === "sources") {
      return (
        <SourcesView
          key={activeLibrary?.libraryId ?? "no-active-library"}
          activeLibrary={activeLibrary}
          onDataMutated={refreshLibraries}
          onNavigateToAgents={handleNavigateToAgents}
          onNavigateToLibrary={() => setActiveNav("library")}
        />
      );
    }
    if (activeNav === "workflows") {
      return (
        <WorkflowsView
          key={activeLibrary?.libraryId ?? "no-active-library"}
          activeLibrary={activeLibrary}
          onDataMutated={refreshLibraries}
          onNavigateToAgents={handleNavigateToAgents}
          onOpenAssetInLibrary={handleOpenAssetInLibrary}
        />
      );
    }
    if (activeNav === "updates") {
      return (
        <UpdatesView
          key={activeLibrary?.libraryId ?? "no-active-library"}
          activeLibrary={activeLibrary}
          onDataMutated={refreshLibraries}
        />
      );
    }
    if (activeNav === "agents") {
      return (
        <AgentsView
          key={activeLibrary?.libraryId ?? "no-active-library"}
          activeLibrary={activeLibrary}
          initialFocusedAssetId={focusedAssetId}
          onDataMutated={refreshLibraries}
          onNavigate={(target) => setActiveNav(target)}
        />
      );
    }
    if (activeNav === "doctor") {
      return (
        <DoctorView
          key={activeLibrary?.libraryId ?? "no-active-library"}
          activeLibrary={activeLibrary}
          onDataMutated={refreshLibraries}
        />
      );
    }
    if (activeNav === "settings") {
      return (
        <SettingsView
          activeLibrary={activeLibrary}
          libraries={libraries}
          onLibrariesChanged={refreshLibraries}
        />
      );
    }
    return (
      <div className="ag-card">
        <p className="ag-secondary">当前页面：{activeItem.zhLabel}</p>
      </div>
    );
  }

  return (
    <div data-testid="skill-studio-shell" className="ag-shell">
      <aside className={`ag-sidebar${isMac ? " ag-sidebar--mac" : ""}`}>
        <div className="ag-sidebar__brand ag-drag-region">
          <span className="ag-brand-mark" aria-hidden="true">
            <StudioIcon name="sparkles" size={16} />
          </span>
          <div className="ag-brand-text">
            <strong className="ag-brand-title">Skill Studio</strong>
            <span className="ag-brand-subtitle">我的本地技能管家</span>
          </div>
        </div>

        <nav aria-label="主导航" className="ag-sidebar__nav">
          {STUDIO_NAV_GROUPS.map((group) => (
            <div key={group.groupId} className="ag-nav-group">
              <div className="ag-nav-group__label">{group.groupLabel}</div>
              {group.items.map((item) => {
                const selected = item.id === activeNav;
                return (
                  <button
                    key={item.id}
                    type="button"
                    data-testid={`nav-${item.id}`}
                    aria-current={selected ? "page" : undefined}
                    onClick={() => setActiveNav(item.id)}
                    className={`ag-nav-btn${selected ? " ag-nav-btn--active" : ""}`}
                  >
                    <StudioIcon name={item.icon} size={16} />
                    <span>{item.zhLabel}</span>
                  </button>
                );
              })}
            </div>
          ))}
        </nav>
      </aside>

      <main className="ag-main">
        <header className="ag-topbar ag-drag-region">
          <div className="ag-topbar__heading">
            <h1 className="ag-topbar__title">{activeItem.zhLabel}</h1>
          </div>

          <div className="ag-topbar__controls ag-no-drag">
            {libraries.length > 0 ? (
              <div className="ag-topbar__context-group">
                <div className="ag-topbar__lib-picker">
                  <StudioIcon name="library" size={13} />
                  <StudioSelect
                    aria-label="切换当前活动资产库"
                    variant="topbar"
                    title={
                      activeLibrary
                        ? `当前技能库：${activeLibrary.displayName}（${activeLibrary.rootPath}）`
                        : "切换当前技能库"
                    }
                    value={activeLibrary?.libraryId ?? ""}
                    onValueChange={(nextId) => {
                      if (nextId) {
                        void handleSwitchLibrary(nextId);
                      }
                    }}
                    options={libraries.map((lib) => ({
                      value: lib.libraryId,
                      label: lib.displayName,
                    }))}
                  />
                </div>

                <GitStatusBarBadge
                  activeLibrary={activeLibrary}
                  onOpenGitSettings={() => setActiveNav("settings")}
                />
              </div>
            ) : (
              <span className="ag-topbar__empty-pill">尚未打开技能库</span>
            )}

            <span className="ag-topbar__divider" aria-hidden="true" />

            <div className="ag-topbar__utility-group">
              <fieldset
                data-testid="theme-switcher"
                aria-label="切换外观主题"
                className="ag-theme-switcher"
              >
                {THEME_OPTIONS.map((opt) => {
                  const active = themePreference === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      data-testid={`theme-option-${opt.id}`}
                      aria-pressed={active}
                      title={opt.tooltip}
                      onClick={() => setThemePreference(opt.id)}
                      className={`ag-theme-switcher__btn${active ? " ag-theme-switcher__btn--active" : ""}`}
                    >
                      <StudioIcon name={opt.icon} size={13} />
                      <span>{opt.label}</span>
                    </button>
                  );
                })}
              </fieldset>

              <button
                type="button"
                aria-label="刷新状态"
                title="重新读取技能库列表与当前状态"
                disabled={refreshState === "refreshing"}
                onClick={() => void handleTopbarRefresh()}
                className={`ag-topbar__refresh-btn${refreshState === "refreshed" ? " ag-topbar__refresh-btn--done" : ""}`}
              >
                <StudioIcon
                  name="refresh"
                  size={13}
                  className={refreshState === "refreshing" ? "ag-icon--spin" : undefined}
                />
                <span>
                  {refreshState === "refreshing"
                    ? "刷新中..."
                    : refreshState === "refreshed"
                      ? "已刷新"
                      : "刷新状态"}
                </span>
              </button>
            </div>
          </div>
        </header>

        {topErrorMessage ? (
          <div className="ag-top-alert-wrap">
            <div role="alert" className="ag-banner ag-banner--danger">
              <span>{topErrorMessage}</span>
            </div>
          </div>
        ) : null}

        <div className={`ag-viewport${isFillSplitView ? " ag-viewport--split" : ""}`}>
          <section
            data-testid={`view-${activeNav}`}
            className={`ag-view-section${isFillSplitView ? " ag-view-section--fill" : ""}`}
          >
            <Suspense fallback={<div className="ag-muted">正在加载页面...</div>}>
              {renderActiveMainView()}
            </Suspense>
          </section>
        </div>
      </main>
    </div>
  );
}
