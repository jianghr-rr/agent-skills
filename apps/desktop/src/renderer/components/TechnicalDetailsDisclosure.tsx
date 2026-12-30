import { type ReactElement, useState } from "react";

export interface TechnicalDetailEntry {
  readonly label: string;
  readonly value: string;
  readonly mono?: boolean;
}

export interface TechnicalDetailsDisclosureProps {
  readonly items: readonly TechnicalDetailEntry[];
  readonly summaryLabel?: string;
  readonly testId?: string;
}

/**
 * Collapsed-by-default disclosure tucking away file paths, tree hashes, and internal IDs
 * so primary views stay clean and human-friendly while keeping technical facts 1 click away (`FR-002`).
 */
export function TechnicalDetailsDisclosure(
  props: TechnicalDetailsDisclosureProps,
): ReactElement | null {
  const { items, summaryLabel = "查看技术详情", testId } = props;
  const [expanded, setExpanded] = useState(false);
  const [copiedLabel, setCopiedLabel] = useState<string | null>(null);

  const validItems = items.filter((item) => item.value.trim().length > 0);
  if (validItems.length === 0) {
    return null;
  }

  async function handleCopy(label: string, value: string): Promise<void> {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedLabel(label);
      setTimeout(() => {
        setCopiedLabel((prev) => (prev === label ? null : prev));
      }, 1600);
    } catch {
      // Clipboard API unavailable in restricted contexts; value remains selectable
    }
  }

  return (
    <div className="ag-disclosure" data-testid={testId}>
      <button
        type="button"
        aria-expanded={expanded}
        onClick={() => setExpanded((prev) => !prev)}
        className="ag-disclosure__trigger"
      >
        <span>{expanded ? "收起技术详情" : summaryLabel}</span>
        <span aria-hidden="true">{expanded ? "▴" : "▾"}</span>
      </button>

      {expanded ? (
        <div className="ag-disclosure__body">
          {validItems.map((item) => (
            <div key={`${item.label}:${item.value}`} className="ag-disclosure__row">
              <div className="ag-break-all" style={{ flex: 1, minWidth: 180 }}>
                <span className="ag-muted">{item.label}：</span>
                {item.mono !== false ? <code>{item.value}</code> : <span>{item.value}</span>}
              </div>
              <button
                type="button"
                onClick={() => void handleCopy(item.label, item.value)}
                className="ag-btn ag-btn--sm"
                style={{ padding: "2px 8px", fontSize: 11 }}
              >
                {copiedLabel === item.label ? "已复制" : "复制"}
              </button>
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}
