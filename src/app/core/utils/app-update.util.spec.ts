import { describe, expect, it } from 'vitest';
import {
  compareVersions,
  isAllowedGitHubDownloadUrl,
  parseSha256ForAsset,
  resolveAvailableUpdate,
  selectReleaseApkAsset,
} from './app-update.util';

describe('app-update.util', () => {
  it('compares multi-digit version numbers numerically (2.10 > 2.9)', () => {
    expect(compareVersions('v2.10', '2.9')).toBe(1);
    expect(compareVersions('v2.11', '2.10')).toBe(1);
    expect(compareVersions('v2.9', '2.10')).toBe(-1);
    expect(compareVersions('v2.10', '2.10.0')).toBe(0);
    expect(compareVersions('v2.10', '2.10', 16, 15)).toBe(1);
    expect(compareVersions('v2.10', '2.10', 15, 16)).toBe(-1);
  });

  it('selects signed release APK and skips debug APKs', () => {
    const picked = selectReleaseApkAsset([
      {
        name: 'SmartSMS-Organizer-v2.12-b17-debug.apk',
        browser_download_url: 'https://github.com/Sabarish204/SmartSMSOrganizer/releases/download/v2.12/debug.apk',
        size: 100,
      },
      {
        name: 'SmartSMS-Organizer-v2.12-b17-release.apk',
        browser_download_url: 'https://github.com/Sabarish204/SmartSMSOrganizer/releases/download/v2.12/release.apk',
        size: 200,
      },
    ]);
    expect(picked?.name).toBe('SmartSMS-Organizer-v2.12-b17-release.apk');
  });

  it('validates GitHub HTTPS download URLs strictly', () => {
    expect(isAllowedGitHubDownloadUrl('https://github.com/Sabarish204/SmartSMSOrganizer/releases/download/v2.12/a.apk')).toBe(true);
    expect(isAllowedGitHubDownloadUrl('https://release-assets.githubusercontent.com/abc/a.apk')).toBe(true);
    expect(isAllowedGitHubDownloadUrl('http://github.com/a.apk')).toBe(false);
    expect(isAllowedGitHubDownloadUrl('https://evil.example.com/a.apk')).toBe(false);
  });

  it('parses SHA-256 checksum for the matching asset filename', () => {
    const hash = 'a'.repeat(64);
    const text = `${hash}  SmartSMS-Organizer-v2.12-b17-release.apk\n${'b'.repeat(64)}  other.apk`;
    expect(parseSha256ForAsset(text, 'SmartSMS-Organizer-v2.12-b17-release.apk')).toBe(hash);
    expect(parseSha256ForAsset(text, 'missing.apk')).toBeNull();
  });

  it('resolves an available update when release tag is newer than installed', () => {
    const info = resolveAvailableUpdate(
      {
        tag_name: 'v2.12',
        body: 'Faster sync and UI polish.',
        html_url: 'https://github.com/Sabarish204/SmartSMSOrganizer/releases/tag/v2.12',
        assets: [
          {
            name: 'SmartSMS-Organizer-v2.12-b17-release.apk',
            browser_download_url:
              'https://github.com/Sabarish204/SmartSMSOrganizer/releases/download/v2.12/SmartSMS-Organizer-v2.12-b17-release.apk',
            size: 9_000_000,
          },
          {
            name: 'SHA256SUMS.txt',
            browser_download_url:
              'https://github.com/Sabarish204/SmartSMSOrganizer/releases/download/v2.12/SHA256SUMS.txt',
            size: 108,
          },
        ],
      },
      '2.11',
      16
    );
    expect(info?.versionName).toBe('2.12');
    expect(info?.buildCode).toBe(17);
    expect(info?.checksumUrl).toContain('SHA256SUMS.txt');

    expect(
      resolveAvailableUpdate(
        {
          tag_name: 'v2.11',
          assets: [
            {
              name: 'SmartSMS-Organizer-v2.11-b16-release.apk',
              browser_download_url: 'https://github.com/Sabarish204/SmartSMSOrganizer/releases/download/v2.11/a.apk',
              size: 9_000_000,
            },
          ],
        },
        '2.11',
        16
      )
    ).toBeNull();
  });
});
