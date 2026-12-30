import { type ReactElement, type ReactNode, useRef } from "react";

export interface MarkdownRendererProps {
  readonly markdown: string;
  readonly showToc?: boolean;
}

interface HeadingTocItem {
  readonly id: string;
  readonly level: number;
  readonly text: string;
}

type ParsedBlock =
  | { readonly kind: "heading"; readonly id: string; readonly level: number; readonly text: string }
  | { readonly kind: "code"; readonly language: string; readonly code: string }
  | { readonly kind: "table"; readonly headers: string[]; readonly rows: string[][] }
  | { readonly kind: "blockquote"; readonly lines: string[] }
  | { readonly kind: "ul"; readonly items: string[] }
  | { readonly kind: "ol"; readonly items: string[] }
  | { readonly kind: "hr" }
  | { readonly kind: "paragraph"; readonly text: string };

function renderInlineMarkdown(text: string): ReactNode[] {
  const tokens: ReactNode[] = [];
  const pattern = /(`[^`]+`|\*\*[^*]+\*\*|\*[^*]+\*|\[([^\]]+)\]\(([^)]+)\))/g;
  let lastIndex = 0;
  let seq = 0;

  for (const match of text.matchAll(pattern)) {
    const idx = match.index ?? 0;
    if (idx > lastIndex) {
      tokens.push(text.slice(lastIndex, idx));
    }
    const token = match[0];
    seq++;
    if (token.startsWith("`") && token.endsWith("`")) {
      tokens.push(<code key={`code-${seq}`}>{token.slice(1, -1)}</code>);
    } else if (token.startsWith("**") && token.endsWith("**")) {
      tokens.push(<strong key={`strong-${seq}`}>{token.slice(2, -2)}</strong>);
    } else if (token.startsWith("*") && token.endsWith("*")) {
      tokens.push(<em key={`em-${seq}`}>{token.slice(1, -1)}</em>);
    } else if (match[2] !== undefined && match[3] !== undefined) {
      tokens.push(
        <span
          key={`link-${seq}`}
          title={match[3]}
          style={{ color: "var(--ag-link)", textDecoration: "underline" }}
        >
          {match[2]}
        </span>,
      );
    } else {
      tokens.push(token);
    }
    lastIndex = idx + token.length;
  }

  if (lastIndex < text.length) {
    tokens.push(text.slice(lastIndex));
  }
  return tokens;
}

function splitPipeRow(line: string): string[] {
  const trimmed = line.trim();
  const inner = trimmed.replace(/^\|/, "").replace(/\|$/, "");
  return inner.split("|").map((cell) => cell.trim());
}

function isTableSeparatorLine(line: string): boolean {
  const trimmed = line.trim();
  if (!trimmed.includes("|") || !trimmed.includes("-")) {
    return false;
  }
  const cells = splitPipeRow(trimmed);
  return cells.length > 0 && cells.every((c) => /^:?-{2,}:?$/.test(c));
}

function parseMarkdownBlocks(rawMarkdown: string): {
  blocks: ParsedBlock[];
  toc: HeadingTocItem[];
} {
  const body = rawMarkdown.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n?/, "");
  const lines = body.split(/\r?\n/);
  const blocks: ParsedBlock[] = [];
  const toc: HeadingTocItem[] = [];
  let headingSeq = 0;

  let i = 0;
  while (i < lines.length) {
    const line = lines[i] ?? "";

    // 1. Blank line
    if (line.trim().length === 0) {
      i++;
      continue;
    }

    // 2. Fenced code block
    const fenceMatch = /^```([A-Za-z0-9_+-]*)\s*$/.exec(line.trim());
    if (fenceMatch) {
      const language = fenceMatch[1] || "text";
      const codeLines: string[] = [];
      i++;
      while (i < lines.length && !/^```\s*$/.test((lines[i] ?? "").trim())) {
        codeLines.push(lines[i] ?? "");
        i++;
      }
      if (i < lines.length) {
        i++; // skip closing ```
      }
      blocks.push({ kind: "code", language, code: codeLines.join("\n") });
      continue;
    }

    // 3. Horizontal rule
    if (/^(?:-{3,}|\*{3,}|_{3,})\s*$/.test(line.trim())) {
      blocks.push({ kind: "hr" });
      i++;
      continue;
    }

    // 4. Heading
    const headingMatch = /^(#{1,6})\s+(.+)$/.exec(line);
    if (headingMatch) {
      const level = headingMatch[1]?.length ?? 1;
      const text = (headingMatch[2] ?? "").trim();
      headingSeq++;
      const id = `md-sec-${headingSeq}`;
      blocks.push({ kind: "heading", id, level, text });
      if (level <= 3) {
        toc.push({ id, level, text });
      }
      i++;
      continue;
    }

    // 5. GFM Pipe Table
    const nextLine = lines[i + 1] ?? "";
    if (line.includes("|") && isTableSeparatorLine(nextLine)) {
      const headers = splitPipeRow(line);
      const rows: string[][] = [];
      i += 2;
      while (i < lines.length) {
        const candidate = lines[i] ?? "";
        if (candidate.trim().length === 0 || !candidate.includes("|")) {
          break;
        }
        rows.push(splitPipeRow(candidate));
        i++;
      }
      blocks.push({ kind: "table", headers, rows });
      continue;
    }

    // 6. Blockquote
    if (/^\s*>\s?/.test(line)) {
      const quoteLines: string[] = [];
      while (i < lines.length && /^\s*>\s?/.test(lines[i] ?? "")) {
        quoteLines.push((lines[i] ?? "").replace(/^\s*>\s?/, ""));
        i++;
      }
      blocks.push({ kind: "blockquote", lines: quoteLines });
      continue;
    }

    // 7. Unordered list
    if (/^\s*[-*+]\s+/.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^\s*[-*+]\s+/.test(lines[i] ?? "")) {
        items.push((lines[i] ?? "").replace(/^\s*[-*+]\s+/, ""));
        i++;
      }
      blocks.push({ kind: "ul", items });
      continue;
    }

    // 8. Ordered list
    if (/^\s*\d+\.\s+/.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^\s*\d+\.\s+/.test(lines[i] ?? "")) {
        items.push((lines[i] ?? "").replace(/^\s*\d+\.\s+/, ""));
        i++;
      }
      blocks.push({ kind: "ol", items });
      continue;
    }

    // 9. Paragraph
    const paraLines: string[] = [line];
    i++;
    while (i < lines.length) {
      const peek = lines[i] ?? "";
      if (
        peek.trim().length === 0 ||
        /^```/.test(peek.trim()) ||
        /^(#{1,6})\s+/.test(peek) ||
        /^\s*>\s?/.test(peek) ||
        /^\s*[-*+]\s+/.test(peek) ||
        /^\s*\d+\.\s+/.test(peek) ||
        /^(?:-{3,}|\*{3,}|_{3,})\s*$/.test(peek.trim()) ||
        (peek.includes("|") && isTableSeparatorLine(lines[i + 1] ?? ""))
      ) {
        break;
      }
      paraLines.push(peek);
      i++;
    }
    blocks.push({ kind: "paragraph", text: paraLines.join(" ") });
  }

  return { blocks, toc };
}

/**
 * Offline, zero-dependency rich Markdown renderer supporting GFM tables, fenced code blocks,
 * blockquotes, lists, inline badges, and clickable section outline (TOC) jumping (`FR-013`).
 */
function withOccurrenceKeys(values: readonly string[]): Array<{ key: string; value: string }> {
  const counts = new Map<string, number>();
  return values.map((value) => {
    const next = (counts.get(value) ?? 0) + 1;
    counts.set(value, next);
    return { key: `${next}:${value}`, value };
  });
}

export function MarkdownRenderer(props: MarkdownRendererProps): ReactElement {
  const { markdown, showToc = true } = props;
  const containerRef = useRef<HTMLDivElement | null>(null);
  const { blocks, toc } = parseMarkdownBlocks(markdown);

  function handleJumpToHeading(headingId: string): void {
    const root = containerRef.current;
    if (!root) return;
    const target = root.querySelector<HTMLElement>(`[data-heading-id="${headingId}"]`);
    target?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }

  return (
    <div ref={containerRef} className="ag-md-doc">
      {showToc && toc.length >= 2 ? (
        <nav aria-label="文档章节目录" className="ag-md-toc">
          <span className="ag-muted" style={{ fontWeight: 600 }}>
            章节跳转：
          </span>
          {toc.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => handleJumpToHeading(item.id)}
              className="ag-md-toc__btn"
            >
              {item.text}
            </button>
          ))}
        </nav>
      ) : null}

      {(() => {
        const blockCounts = new Map<string, number>();
        return blocks.map((block) => {
          const sig =
            block.kind === "heading"
              ? block.id
              : block.kind === "code"
                ? `${block.language}:${block.code.slice(0, 48)}`
                : block.kind === "paragraph"
                  ? block.text.slice(0, 48)
                  : block.kind;
          const bCount = (blockCounts.get(sig) ?? 0) + 1;
          blockCounts.set(sig, bCount);
          const key = `${block.kind}-${bCount}-${sig}`;

          if (block.kind === "heading") {
            const fontSize = Math.max(13, 20 - block.level * 1.6);
            return (
              <div
                key={block.id}
                data-heading-id={block.id}
                style={{
                  fontSize,
                  fontWeight: 700,
                  marginTop: block.level <= 2 ? 8 : 4,
                  color: "var(--ag-fg)",
                }}
              >
                {renderInlineMarkdown(block.text)}
              </div>
            );
          }

          if (block.kind === "code") {
            return (
              <div key={key} className="ag-md-codewrap">
                <div className="ag-md-codewrap__header">
                  <span>{block.language}</span>
                </div>
                <pre
                  className="ag-code-block"
                  style={{ border: "none", borderRadius: 0, margin: 0 }}
                >
                  <code>{block.code}</code>
                </pre>
              </div>
            );
          }

          if (block.kind === "table") {
            const keyedHeaders = withOccurrenceKeys(block.headers);
            const rowCounts = new Map<string, number>();
            return (
              <div key={key} className="ag-table-wrap">
                <table className="ag-table">
                  <thead>
                    <tr>
                      {keyedHeaders.map((h) => (
                        <th key={`th-${h.key}`}>{renderInlineMarkdown(h.value)}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {block.rows.map((row) => {
                      const rowSig = row.join("|");
                      const rCount = (rowCounts.get(rowSig) ?? 0) + 1;
                      rowCounts.set(rowSig, rCount);
                      const rowKey = `tr-${rCount}-${rowSig}`;
                      return (
                        <tr key={rowKey}>
                          {keyedHeaders.map((h, colPos) => (
                            <td key={`td-${rowKey}-${h.key}`}>
                              {renderInlineMarkdown(row[colPos] ?? "")}
                            </td>
                          ))}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            );
          }

          if (block.kind === "blockquote") {
            return (
              <blockquote key={key} className="ag-md-blockquote">
                {withOccurrenceKeys(block.lines).map((entry) => (
                  <div key={`bq-${entry.key}`}>{renderInlineMarkdown(entry.value)}</div>
                ))}
              </blockquote>
            );
          }

          if (block.kind === "ul") {
            return (
              <ul key={key} style={{ margin: "2px 0", paddingLeft: 18 }} className="ag-secondary">
                {withOccurrenceKeys(block.items).map((entry) => (
                  <li key={`ul-${entry.key}`} style={{ marginBottom: 3 }}>
                    {renderInlineMarkdown(entry.value)}
                  </li>
                ))}
              </ul>
            );
          }

          if (block.kind === "ol") {
            return (
              <ol key={key} style={{ margin: "2px 0", paddingLeft: 20 }} className="ag-secondary">
                {withOccurrenceKeys(block.items).map((entry) => (
                  <li key={`ol-${entry.key}`} style={{ marginBottom: 3 }}>
                    {renderInlineMarkdown(entry.value)}
                  </li>
                ))}
              </ol>
            );
          }

          if (block.kind === "hr") {
            return <hr key={key} className="ag-divider" />;
          }

          return (
            <p key={key} style={{ margin: 0 }} className="ag-secondary">
              {renderInlineMarkdown(block.text)}
            </p>
          );
        });
      })()}
    </div>
  );
}
