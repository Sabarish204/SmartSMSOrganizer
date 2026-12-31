export interface GitHubReleaseAsset {
  name: string;
  browser_download_url: string;
  size: number;
}

export interface GitHubReleaseResponse {
  tag_name: string;
  name?: string;
  body?: string;
  html_url?: string;
  prerelease?: boolean;
  draft?: boolean;
  published_at?: string;
  assets?: GitHubReleaseAsset[];
}

export interface AvailableUpdateInfo {
  tagName: string;
  versionName: string;
  buildCode: number | null;
  releaseNotes: string;
  releaseUrl: string;
  apkName: string;
  apkUrl: string;
  apkSizeBytes: number;
  checksumUrl: string | null;
  publishedAt: string | null;
}

export function normalizeVersionString(raw: string): string {
  return raw.trim().replace(/^v/i, '').split(/[-+]/)[0].trim();
}

export function parseVersionNumbers(raw: string): number[] {
  const clean = normalizeVersionString(raw);
  if (!clean) return [0];
  return clean
    .split('.')
    .map((part) => {
      const n = Number.parseInt(part.replace(/\D/g, ''), 10);
      return Number.isFinite(n) ? n : 0;
    });
}

export function extractBuildCodeFromAssetName(name: string): number | null {
  const match = /-b(\d+)-/i.exec(name);
  if (!match) return null;
  const parsed = Number.parseInt(match[1], 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

/**
 * Returns > 0 if candidate is newer than installed, 0 if equal, < 0 if older.
 * Handles multi-digit versions numerically (e.g. "2.10" > "2.9").
 */
export function compareVersions(
  candidateVersion: string,
  installedVersion: string,
  candidateBuildCode?: number | null,
  installedBuildCode?: number | null
): number {
  const a = parseVersionNumbers(candidateVersion);
  const b = parseVersionNumbers(installedVersion);
  const maxLen = Math.max(a.length, b.length);
  for (let i = 0; i < maxLen; i++) {
    const av = a[i] ?? 0;
    const bv = b[i] ?? 0;
    if (av !== bv) return av > bv ? 1 : -1;
  }
  if (
    candidateBuildCode != null &&
    installedBuildCode != null &&
    candidateBuildCode > 0 &&
    installedBuildCode > 0 &&
    candidateBuildCode !== installedBuildCode
  ) {
    return candidateBuildCode > installedBuildCode ? 1 : -1;
  }
  return 0;
}

export function selectReleaseApkAsset(assets: readonly GitHubReleaseAsset[]): GitHubReleaseAsset | null {
  const apks = assets.filter((a) => a.name.toLowerCase().endsWith('.apk') && !/debug/i.test(a.name));
  if (apks.length === 0) return null;
  const preferred = apks.find((a) => /release\.apk$/i.test(a.name));
  return preferred ?? apks[0];
}

export function isAllowedGitHubDownloadUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    return (
      host === 'github.com' ||
      host === 'githubusercontent.com' ||
      host.endsWith('.githubusercontent.com')
    );
  } catch {
    return false;
  }
}

export function parseSha256ForAsset(sumsText: string, assetName: string): string | null {
  const lines = sumsText.split(/\r?\n/);
  const target = assetName.trim().toLowerCase();
  for (const line of lines) {
    const match = /^\s*([a-fA-F0-9]{64})\s+\*?(.+?)\s*$/.exec(line);
    if (!match) continue;
    const [, hash, file] = match;
    if (file.trim().toLowerCase() === target || file.trim().toLowerCase().endsWith(`/${target}`)) {
      return hash.toLowerCase();
    }
  }
  return null;
}

export function resolveAvailableUpdate(
  release: GitHubReleaseResponse,
  installedVersion: string,
  installedBuildCode?: number | null
): AvailableUpdateInfo | null {
  if (!release || release.draft || release.prerelease || !release.tag_name) return null;
  const assets = release.assets ?? [];
  const apk = selectReleaseApkAsset(assets);
  if (!apk || !isAllowedGitHubDownloadUrl(apk.browser_download_url)) return null;

  const buildCode = extractBuildCodeFromAssetName(apk.name);
  if (compareVersions(release.tag_name, installedVersion, buildCode, installedBuildCode) <= 0) {
    return null;
  }

  const checksumAsset = assets.find((a) => /^sha256sums\.txt$/i.test(a.name));
  const checksumUrl =
    checksumAsset && isAllowedGitHubDownloadUrl(checksumAsset.browser_download_url)
      ? checksumAsset.browser_download_url
      : null;

  const notes = (release.body ?? '').trim().slice(0, 1200);
  return {
    tagName: release.tag_name,
    versionName: normalizeVersionString(release.tag_name),
    buildCode,
    releaseNotes: notes || 'Bug fixes, performance improvements, and stability updates.',
    releaseUrl: release.html_url || 'https://github.com/Sabarish204/SmartSMSOrganizer/releases/latest',
    apkName: apk.name,
    apkUrl: apk.browser_download_url,
    apkSizeBytes: apk.size,
    checksumUrl,
    publishedAt: release.published_at ?? null,
  };
}
