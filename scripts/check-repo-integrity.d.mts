export interface RepoIntegrityReport {
  ok: boolean;
  checkedMarkdownFiles: number;
  checkedManifestFiles: number;
  checkedSecretFiles: number;
  errors: string[];
}

export function checkRepoIntegrity(repoRoot: string): RepoIntegrityReport;
