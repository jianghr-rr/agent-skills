import { describe, expect, it } from "vitest";
import { DEFAULT_INSTALL_TARGETS, OPTIONAL_INSTALL_TARGETS, REPO_NAME } from "../src/index.js";

describe("repository defaults", () => {
  it("exposes expected repository name and install targets", () => {
    expect(REPO_NAME).toBe("agent-skills");
    expect(DEFAULT_INSTALL_TARGETS).toEqual(["codex", "claude"]);
    expect(OPTIONAL_INSTALL_TARGETS).toEqual(["agents"]);
  });
});
