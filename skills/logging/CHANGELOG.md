# @local-skill/logging

## 0.2.0

### Minor Changes

- Added Grafana + Loki 3.x + Alloy first non-mandatory reference architecture, P0 infrastructure adapters, neutral templates, and 3 self-contained read-only validation scripts:
  - Added `references/analytics-alerting.md` covering jq/LogQL query semantics, 6-panel dashboard design, low-noise alerting, and Logs vs Metrics boundaries.
  - Added P0 adapters (`adapters/collectors/grafana-alloy.md`, `adapters/storage/local-and-loki.md`, `adapters/platforms/docker-compose-and-proxy.md`) and upgraded 4 P0 entries to `verified-contract` in `adapters/registry.json`.
  - Added neutral copyable assets under `assets/gla-stack/`, `assets/proxy/` (Nginx, Caddy, optional Baota), and `assets/queries/` (jq and LogQL recipes).
  - Added 3 zero-external-dependency ESM read-only scripts (`scripts/audit-project.mjs`, `scripts/validate-log-sample.mjs`, `scripts/validate-stack-config.mjs`) with isolated portability tests and dedicated Tier 2 CI workflow.

## 0.1.0

### Minor Changes

- Initial release of the cross-project `logging` engineering Skill (`metadata.kind: guidance`, compatible with OpenAI Codex, Anthropic Claude Code, and Google Antigravity):
  - Progressive-disclosure `SKILL.md` router with 9 working modes across 3 permission tiers (read-only / code change / platform ops).
  - Six technology-agnostic core references covering L1–L3 logging standards, L1–L7 security & privacy, M0–M5 maturity & LG01–LG15 quality gates, collector/storage/platform selection matrix, and read-only/delivery workflows.
  - Declarative four-dimension adapter registry (`adapters/registry.json`) and initial P0 Node.js / TypeScript language adapter (`adapters/languages/nodejs-typescript.md`, Pino first-class + Winston compatibility).
