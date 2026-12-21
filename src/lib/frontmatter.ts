import { parse, stringify } from "yaml";

export interface ParsedFrontmatterDocument {
  data: Record<string, unknown>;
  body: string;
}

const FRONTMATTER_REGEX = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/;

export function parseFrontmatter(content: string): ParsedFrontmatterDocument {
  const match = FRONTMATTER_REGEX.exec(content);
  if (!match || match[1] === undefined) {
    throw new Error("SKILL.md 缺少有效的 YAML Frontmatter（需以 --- 包裹）");
  }

  let parsed: unknown;
  try {
    parsed = parse(match[1]);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(`YAML Frontmatter 解析失败: ${message}`);
  }

  if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error("YAML Frontmatter 必须是键值对对象");
  }

  return {
    data: parsed as Record<string, unknown>,
    body: content.slice(match[0].length),
  };
}

export function parseYamlObject(content: string, label: string): Record<string, unknown> {
  let parsed: unknown;
  try {
    parsed = parse(content);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(`${label} 解析失败: ${message}`);
  }

  if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error(`${label} 必须是键值对对象`);
  }

  return parsed as Record<string, unknown>;
}

export function formatFrontmatter(data: Record<string, unknown>, body: string): string {
  const yamlText = stringify(data, { lineWidth: 100 }).trimEnd();
  return `---\n${yamlText}\n---\n\n${body.trimStart()}`;
}
