// Narrow, explicitly reviewed profiles for existing dependency-free static Node builders.
// The active site registry is checked separately by the delivery controller.
// No generic repository-supplied commands, output directories or profile names.
export const YOHaku_BUILD = 'node scripts/check-content-scope.mjs && node scripts/prepare-og-photos.mjs && node build.mjs && node scripts/check-landing-focus.mjs';

export const KAERIMICHI_BUILD = 'node scripts/check-content-scope.mjs && node scripts/check-situations.mjs && node scripts/check-guides.mjs && node scripts/prepare-lp-photos.mjs && node build.mjs && node scripts/check-affiliate-lps.mjs';

type Manifest = {
  name?: string;
  scripts?: Record<string, string>;
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
  optionalDependencies?: Record<string, string>;
  peerDependencies?: Record<string, string>;
  workspaces?: unknown;
};
type Target = { repo: string; siteId: string; targetUrls: readonly string[] };

export function approvedStaticNodeProfile(task: Target, pkg: Manifest): boolean {
  const profile = task.repo === 'nomuonji/yohaku-blog' && task.siteId === 'yohaku'
    ? { name: 'yohaku', build: YOHaku_BUILD, origin: 'https://yohaku.antonbase.com' }
    : task.repo === 'nomuonji/kaerimichi-blog' && task.siteId === 'kaerimichi'
      ? { name: 'kaerimichi', build: KAERIMICHI_BUILD, origin: 'https://kaerimichi.antonbase.com' }
      : null;
  if (!profile || pkg.name !== profile.name || pkg.scripts?.build !== profile.build ||
      pkg.scripts?.prebuild !== undefined || pkg.scripts?.postbuild !== undefined ||
      pkg.workspaces !== undefined) return false;
  for (const deps of [pkg.dependencies, pkg.devDependencies, pkg.optionalDependencies, pkg.peerDependencies]) {
    if (deps !== undefined && (!deps || typeof deps !== 'object' || Array.isArray(deps) || Object.keys(deps).length)) return false;
  }
  return task.targetUrls.length > 0 && task.targetUrls.every(raw => {
    try {
      const url = new URL(raw);
      return url.origin === profile.origin && !url.username && !url.password && !url.search && !url.hash;
    } catch { return false; }
  });
}
