import type { AssetId, RegisteredLibrary } from "@skill-studio/shared";
import { lazy, type ReactElement, Suspense, useCallback, useEffect, useState } from "react";
import "../preload/bridge";
import { GitStatusBarBadge } from "./components/GitSyncPanel";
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

interface NavItem {
  readonly id: StudioNavSection;
  readonly zhLabel: string;
  readonly enLabel: string;
}

const OVERVIEW_NAV_ITEM: NavItem = { id: "overview", zhLabel: "概览", enLabel: "Overview" };

export const STUDIO_NAV_ITEMS: readonly NavItem[] = [
  OVERVIEW_NAV_ITEM,
  { id: "library", zhLabel: "技能库", enLabel: "Library" },
  { id: "sources", zhLabel: "来源", enLabel: "Sources" },
  { id: "workflows", zhLabel: "工作流", enLabel: "Workflows" },
  { id: "updates", zhLabel: "更新中心", enLabel: "Updates" },
  { id: "agents", zhLabel: "宿主管理", enLabel: "Agents" },
  { id: "doctor", zhLabel: "健康检查", enLabel: "Doctor" },
  { id: "settings", zhLabel: "设置", enLabel: "Settings" },
];

export function App(): ReactElement {
  const [activeNav, setActiveNav] = useState<StudioNavSection>("overview");
  const [libraries, setLibraries] = useState<RegisteredLibrary[]>([]);
  const [activeLibrary, setActiveLibrary] = useState<RegisteredLibrary | null>(null);
  const [focusedAssetId, setFocusedAssetId] = useState<AssetId | null>(null);
  const [topErrorMessage, setTopErrorMessage] = useState<string | null>(null);

  const refreshLibraries = useCallback(async () => {
    const [listResp, activeResp] = await Promise.all([
      window.skillStudio.invoke<RegisteredLibrary[]>("library:list"),
      window.skillStudio.invoke<RegisteredLibrary | null>("library:getActive"),
    ]);
    if (!listResp.ok) {
      setTopErrorMessage(listResp.error?.message ?? "读取已登记资产库列表失败");
    } else if (listResp.data) {
      setLibraries(listResp.data);
    }
    if (!activeResp.ok) {
      setTopErrorMessage(activeResp.error?.message ?? "读取当前活动资产库失败");
    } else {
      setActiveLibrary(activeResp.data ?? null);
    }
  }, []);

  useEffect(() => {
    void refreshLibraries();
  }, [refreshLibraries]);

  async function handleSwitchLibrary(libraryId: string): Promise<void> {
    setTopErrorMessage(null);
    const resp = await window.skillStudio.invoke<RegisteredLibrary>("library:switchActive", {
      libraryIdOrDir: libraryId,
    });
    if (!resp.ok) {
      setTopErrorMessage(resp.error?.message ?? "切换活动资产库失败");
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

  function renderActiveMainView(): ReactElement {
    if (activeNav === "overview") {
      return (
        <OverviewView
          activeLibrary={activeLibrary}
          onLibraryChanged={refreshLibraries}
          onOpenAssetInLibrary={handleOpenAssetInLibrary}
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
      <div
        style={{
          backgroundColor: "#ffffff",
          border: "1px solid #e2e8f0",
          borderRadius: 10,
          padding: 20,
        }}
      >
        <p style={{ margin: 0, color: "#475569" }}>
          当前模块：{activeItem.zhLabel}（{activeItem.enLabel}）
        </p>
      </div>
    );
  }

  return (
    <div
      data-testid="skill-studio-shell"
      style={{
        display: "flex",
        minHeight: "100vh",
        fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
        color: "#0f172a",
        backgroundColor: "#f8fafc",
      }}
    >
      <aside
        style={{
          width: 220,
          borderRight: "1px solid #e2e8f0",
          backgroundColor: "#ffffff",
          padding: "16px 12px",
          display: "flex",
          flexDirection: "column",
          gap: 8,
        }}
      >
        <div style={{ padding: "4px 8px 12px", borderBottom: "1px solid #f1f5f9" }}>
          <strong style={{ fontSize: 16 }}>Skill Studio</strong>
          <div style={{ fontSize: 12, color: "#64748b" }}>本地优先个人资产库</div>
        </div>
        <nav aria-label="主导航" style={{ display: "flex", flexDirection: "column", gap: 4 }}>
          {STUDIO_NAV_ITEMS.map((item) => {
            const selected = item.id === activeNav;
            return (
              <button
                key={item.id}
                type="button"
                data-testid={`nav-${item.id}`}
                aria-current={selected ? "page" : undefined}
                onClick={() => setActiveNav(item.id)}
                style={{
                  textAlign: "left",
                  padding: "8px 10px",
                  borderRadius: 6,
                  border: "none",
                  cursor: "pointer",
                  fontSize: 14,
                  fontWeight: selected ? 600 : 400,
                  backgroundColor: selected ? "#eff6ff" : "transparent",
                  color: selected ? "#1d4ed8" : "#334155",
                }}
              >
                {item.zhLabel} ({item.enLabel})
              </button>
            );
          })}
        </nav>
      </aside>

      <main style={{ flex: 1, padding: 24, display: "flex", flexDirection: "column", gap: 18 }}>
        <header
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            paddingBottom: 14,
            borderBottom: "1px solid #e2e8f0",
            gap: 12,
          }}
        >
          <h1 style={{ margin: 0, fontSize: 22 }}>
            {activeItem.zhLabel} · {activeItem.enLabel}
          </h1>

          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            {libraries.length > 0 ? (
              <label style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 13 }}>
                <span style={{ color: "#475569" }}>当前资产库:</span>
                <select
                  aria-label="切换当前活动资产库"
                  value={activeLibrary?.libraryId ?? ""}
                  onChange={(e) => {
                    if (e.target.value) {
                      void handleSwitchLibrary(e.target.value);
                    }
                  }}
                  style={{
                    padding: "6px 10px",
                    borderRadius: 6,
                    border: "1px solid #cbd5e1",
                    backgroundColor: "#ffffff",
                  }}
                >
                  {libraries.map((lib) => (
                    <option key={lib.libraryId} value={lib.libraryId}>
                      {lib.displayName} ({lib.isGitRepo ? "Git" : "本地目录"})
                    </option>
                  ))}
                </select>
              </label>
            ) : (
              <span style={{ fontSize: 13, color: "#64748b" }}>尚未激活资产库</span>
            )}

            <GitStatusBarBadge
              activeLibrary={activeLibrary}
              onOpenGitSettings={() => setActiveNav("settings")}
            />

            <button
              type="button"
              onClick={() => void refreshLibraries()}
              style={{
                padding: "6px 10px",
                borderRadius: 6,
                border: "1px solid #cbd5e1",
                backgroundColor: "#ffffff",
                cursor: "pointer",
                fontSize: 13,
              }}
            >
              刷新状态
            </button>
          </div>
        </header>

        {topErrorMessage ? (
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
            {topErrorMessage}
          </div>
        ) : null}

        <section data-testid={`view-${activeNav}`}>
          <Suspense fallback={<div style={{ fontSize: 13, color: "#64748b" }}>加载视图中...</div>}>
            {renderActiveMainView()}
          </Suspense>
        </section>
      </main>
    </div>
  );
}
