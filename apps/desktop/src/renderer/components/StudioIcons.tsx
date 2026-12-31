import type { ReactElement, ReactNode } from "react";

export type StudioIconName =
  | "overview"
  | "library"
  | "sources"
  | "workflows"
  | "updates"
  | "agents"
  | "doctor"
  | "settings"
  | "git-branch"
  | "alert"
  | "sun"
  | "moon"
  | "monitor"
  | "refresh"
  | "plus"
  | "search"
  | "folder"
  | "file-code"
  | "sparkles"
  | "layers"
  | "shield"
  | "archive"
  | "trash"
  | "chevron-down"
  | "check"
  | "copy"
  | "arrow-up"
  | "arrow-down"
  | "pause"
  | "external-link"
  | "play";

export interface StudioIconProps {
  readonly name: StudioIconName;
  readonly size?: number;
  readonly className?: string;
}

function renderIconPaths(name: StudioIconName): ReactElement {
  switch (name) {
    case "overview":
      return (
        <>
          <rect x="3" y="3" width="7" height="7" rx="1.75" />
          <rect x="14" y="3" width="7" height="7" rx="1.75" />
          <rect x="3" y="14" width="7" height="7" rx="1.75" />
          <rect x="14" y="14" width="7" height="7" rx="1.75" />
        </>
      );
    case "library":
      return (
        <>
          <path d="M12 3 3 7.5 12 12l9-4.5L12 3Z" />
          <path d="m3 12.5 9 4.5 9-4.5" />
          <path d="m3 17 9 4.5 9-4.5" />
        </>
      );
    case "sources":
      return (
        <>
          <circle cx="12" cy="12" r="9" />
          <path d="M3.6 9h16.8" />
          <path d="M3.6 15h16.8" />
          <path d="M12 3a14.5 14.5 0 0 0 0 18" />
          <path d="M12 3a14.5 14.5 0 0 1 0 18" />
        </>
      );
    case "workflows":
      return (
        <>
          <rect x="3" y="4" width="6" height="6" rx="1.5" />
          <rect x="15" y="4" width="6" height="6" rx="1.5" />
          <rect x="9" y="14" width="6" height="6" rx="1.5" />
          <path d="M9 7h6" />
          <path d="M6 10v2a2 2 0 0 0 2 2h1" />
          <path d="M18 10v2a2 2 0 0 1-2 2h-1" />
        </>
      );
    case "updates":
      return (
        <>
          <circle cx="12" cy="12" r="9" />
          <path d="m8.5 11.5 3.5-3.5 3.5 3.5" />
          <path d="M12 8v8" />
        </>
      );
    case "agents":
      return (
        <>
          <rect x="4" y="4" width="16" height="16" rx="2.5" />
          <rect x="9" y="9" width="6" height="6" rx="1" />
          <path d="M9 2v2M15 2v2M9 20v2M15 20v2M2 9h2M2 15h2M20 9h2M20 15h2" />
        </>
      );
    case "doctor":
      return (
        <>
          <path d="M12 3 5 6v5.5c0 4.6 3 8.8 7 10 4-1.2 7-5.4 7-10V6l-7-3Z" />
          <path d="M8.5 12h2l1.2-2.5 1.8 5 1.2-2.5h1.8" />
        </>
      );
    case "settings":
      return (
        <>
          <line x1="4" y1="6" x2="20" y2="6" />
          <line x1="4" y1="12" x2="20" y2="12" />
          <line x1="4" y1="18" x2="20" y2="18" />
          <circle cx="9" cy="6" r="2" fill="var(--ag-card)" />
          <circle cx="15" cy="12" r="2" fill="var(--ag-card)" />
          <circle cx="10" cy="18" r="2" fill="var(--ag-card)" />
        </>
      );
    case "git-branch":
      return (
        <>
          <line x1="6" y1="3" x2="6" y2="15" />
          <circle cx="18" cy="6" r="3" />
          <circle cx="6" cy="18" r="3" />
          <path d="M18 9a9 9 0 0 1-9 9" />
        </>
      );
    case "alert":
      return (
        <>
          <path d="m10.3 3.9-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.7-3.1l-8-14a2 2 0 0 0-3.4 0Z" />
          <line x1="12" y1="9" x2="12" y2="13" />
          <line x1="12" y1="17" x2="12.01" y2="17" />
        </>
      );
    case "sun":
      return (
        <>
          <circle cx="12" cy="12" r="4" />
          <path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41" />
        </>
      );
    case "moon":
      return <path d="M12 3a7 7 0 1 0 9 9 9 9 0 1 1-9-9Z" />;
    case "monitor":
      return (
        <>
          <rect x="3" y="4" width="18" height="12" rx="2" />
          <line x1="8" y1="20" x2="16" y2="20" />
          <line x1="12" y1="16" x2="12" y2="20" />
        </>
      );
    case "refresh":
      return (
        <>
          <path d="M21 12a9 9 0 1 1-2.64-6.36L21 8" />
          <path d="M21 3v5h-5" />
        </>
      );
    case "plus":
      return (
        <>
          <line x1="12" y1="5" x2="12" y2="19" />
          <line x1="5" y1="12" x2="19" y2="12" />
        </>
      );
    case "search":
      return (
        <>
          <circle cx="11" cy="11" r="7" />
          <line x1="20" y1="20" x2="16.2" y2="16.2" />
        </>
      );
    case "folder":
      return (
        <path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7Z" />
      );
    case "file-code":
      return (
        <>
          <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8Z" />
          <polyline points="14 2 14 8 20 8" />
          <path d="m10 13-2 2 2 2M14 13l2 2-2 2" />
        </>
      );
    case "sparkles":
      return (
        <>
          <path d="m12 3 1.9 4.6L18.5 9.5l-4.6 1.9L12 16l-1.9-4.6L5.5 9.5l4.6-1.9L12 3Z" />
          <path d="m19 15 .9 2.1 2.1.9-2.1.9-.9 2.1-.9-2.1-2.1-.9 2.1-.9.9-2.1Z" />
        </>
      );
    case "layers":
      return (
        <>
          <polygon points="12 2 2 7 12 12 22 7 12 2" />
          <polyline points="2 17 12 22 22 17" />
          <polyline points="2 12 12 17 22 12" />
        </>
      );
    case "shield":
      return <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10Z" />;
    case "archive":
      return (
        <>
          <rect x="2" y="4" width="20" height="5" rx="1" />
          <path d="M4 9v9a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9" />
          <line x1="10" y1="13" x2="14" y2="13" />
        </>
      );
    case "trash":
      return (
        <>
          <polyline points="3 6 5 6 21 6" />
          <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
        </>
      );
    case "chevron-down":
      return <polyline points="6 9 12 15 18 9" />;
    case "check":
      return <polyline points="20 6 9 17 4 12" />;
    case "copy":
      return (
        <>
          <rect x="9" y="9" width="13" height="13" rx="2" />
          <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
        </>
      );
    case "arrow-up":
      return (
        <>
          <line x1="12" y1="19" x2="12" y2="5" />
          <polyline points="5 12 12 5 19 12" />
        </>
      );
    case "arrow-down":
      return (
        <>
          <line x1="12" y1="5" x2="12" y2="19" />
          <polyline points="19 12 12 19 5 12" />
        </>
      );
    case "pause":
      return (
        <>
          <rect x="6" y="4" width="4" height="16" rx="1" />
          <rect x="14" y="4" width="4" height="16" rx="1" />
        </>
      );
    case "external-link":
      return (
        <>
          <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6" />
          <polyline points="15 3 21 3 21 9" />
          <line x1="10" y1="14" x2="21" y2="3" />
        </>
      );
    case "play":
      return <polygon points="6 4 20 12 6 20 6 4" />;
  }
}

export function StudioIcon(props: StudioIconProps): ReactElement {
  const { name, size = 16, className } = props;
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.75}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={className}
      style={{ flexShrink: 0 }}
    >
      {renderIconPaths(name)}
    </svg>
  );
}

export type SemanticBadgeTone = "neutral" | "primary" | "accent" | "success" | "warning" | "danger";

export interface StatusBadgeProps {
  readonly tone?: SemanticBadgeTone;
  readonly dot?: boolean;
  readonly mono?: boolean;
  readonly children: ReactNode;
}

export function StatusBadge(props: StatusBadgeProps): ReactElement {
  const { tone = "neutral", dot = true, mono = false, children } = props;
  const classes = ["ag-badge", `ag-badge--${tone}`, mono ? "ag-mono" : ""]
    .filter(Boolean)
    .join(" ");

  return (
    <span className={classes}>
      {dot ? <span className="ag-badge__dot" aria-hidden="true" /> : null}
      <span>{children}</span>
    </span>
  );
}
