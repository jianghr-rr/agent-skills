import { useEffect, useState } from "react";
import { ErrorBoundary } from "./app/ErrorBoundary.js";
import { applyTheme, readStoredTheme, type ThemeMode } from "./app/theme.js";
import { HomePage } from "./pages/HomePage.js";
import { NotFoundPage } from "./pages/NotFoundPage.js";
import { recordLocalEvent } from "./shared/observability.js";
import "./shared/theme.css";

function normalizePathname(raw: string): string {
  const clean = raw.split(/[?#]/)[0] ?? "/";
  return clean === "" ? "/" : clean;
}

export default function App() {
  const [theme, setTheme] = useState<ThemeMode>(() => readStoredTheme());
  const [pathname, setPathname] = useState<string>(() =>
    normalizePathname(window.location.pathname),
  );

  useEffect(() => {
    applyTheme(theme);
  }, [theme]);

  useEffect(() => {
    const onPopState = () => {
      setPathname(normalizePathname(window.location.pathname));
    };
    const onRejection = () => {
      recordLocalEvent({ eventType: "unhandled-rejection", status: "caught" });
    };
    window.addEventListener("popstate", onPopState);
    window.addEventListener("unhandledrejection", onRejection);
    return () => {
      window.removeEventListener("popstate", onPopState);
      window.removeEventListener("unhandledrejection", onRejection);
    };
  }, []);

  const navigateHome = () => {
    window.history.pushState({}, "", "/");
    setPathname("/");
  };

  return (
    <ErrorBoundary>
      <header
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          maxWidth: 720,
          margin: "0 auto",
          padding: "16px 16px 0",
        }}
      >
        <a
          href="/"
          onClick={(event) => {
            event.preventDefault();
            navigateHome();
          }}
          style={{ color: "var(--fi-text)", fontWeight: 600, textDecoration: "none" }}
        >
          __APP_NAME__
        </a>
        <button
          type="button"
          onClick={() => setTheme((prev) => (prev === "light" ? "dark" : "light"))}
          aria-label="切换明暗主题"
          style={{
            background: "var(--fi-surface)",
            color: "var(--fi-text)",
            border: "1px solid var(--fi-border)",
            borderRadius: 6,
            padding: "6px 12px",
          }}
        >
          主题：{theme === "light" ? "浅色" : "深色"}
        </button>
      </header>
      {pathname === "/" ? <HomePage /> : <NotFoundPage onNavigateHome={navigateHome} />}
    </ErrorBoundary>
  );
}
