// Narrow, explicitly reviewed profile for the existing dependency-free Yohaku builder.
// The active site registry is checked separately by the delivery controller.
// No generic repository-supplied commands, output directories or profile names.
export const YOHaku_BUILD = 'node scripts/check-content-scope.mjs && node scripts/prepare-og-photos.mjs && node build.mjs && node scripts/check-landing-focus.mjs';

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
  if (task.repo !== 'nomuonji/yohaku-blog' || task.siteId !== 'yohaku') return false;
  if (pkg.name !== 'yohaku' || pkg.scripts?.build !== YOHaku_BUILD ||
      pkg.scripts?.prebuild !== undefined || pkg.scripts?.postbuild !== undefined ||
      pkg.workspaces !== undefined) return false;
  for (const deps of [pkg.dependencies, pkg.devDependencies, pkg.optionalDependencies, pkg.peerDependencies]) {
    if (deps !== undefined && (!deps || typeof deps !== 'object' || Array.isArray(deps) || Object.keys(deps).length)) return false;
  }
  return task.targetUrls.length > 0 && task.targetUrls.every(raw => {
    try {
      const url = new URL(raw);
      return url.origin === 'https://yohaku.antonbase.com' && !url.username && !url.password && !url.search && !url.hash;
    } catch { return false; }
  });
}
