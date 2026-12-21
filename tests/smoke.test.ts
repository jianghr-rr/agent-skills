import { describe, expect, it } from "vitest";
import {
  ALL_INSTALL_TARGETS,
  DEFAULT_INSTALL_TARGETS,
  OPTIONAL_INSTALL_TARGETS,
  PRIMARY_HOST_TARGETS,
  REPO_NAME,
} from "../src/index.js";

describe("repository defaults", () => {
  it("exposes expected repository name and multi-host install targets", () => {
    expect(REPO_NAME).toBe("agent-skills");
    expect(DEFAULT_INSTALL_TARGETS).toEqual(["codex", "claude"]);
    expect(PRIMARY_HOST_TARGETS).toEqual(["codex", "claude", "antigravity"]);
    expect(OPTIONAL_INSTALL_TARGETS).toEqual(["antigravity", "agents"]);
    expect(ALL_INSTALL_TARGETS).toEqual(["codex", "claude", "antigravity", "agents"]);
  });
});
