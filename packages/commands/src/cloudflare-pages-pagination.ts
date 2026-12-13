export type PagesResultInfo = { page: number; per_page: number; count: number; total_count: number; total_pages: number };

/** Complete, bounded Pages project inventory; reject partial or inconsistent snapshots before matching. */
export async function readCompletePagesProjects<T extends { name?: unknown }>(
  fetchPage: (page: number, perPage: number) => Promise<{ result: T[]; result_info?: Partial<PagesResultInfo> }>
): Promise<T[]> {
  const perPage = 10;
  const maxPages = 10;
  const projects = new Map<string, T>();
  let total: number | undefined;
  let pages = 1;
  for (let page = 1; page <= pages; page++) {
    const { result, result_info: info } = await fetchPage(page, perPage);
    if (!Array.isArray(result) || !info || info.page !== page || info.per_page !== perPage
        || typeof info.total_count !== 'number' || !Number.isSafeInteger(info.total_count) || info.total_count < 0
        || (total !== undefined && info.total_count !== total)
        || (typeof info.total_pages !== 'number' || (info.total_count === 0 ? ![0, 1].includes(info.total_pages) : info.total_pages !== Math.ceil(info.total_count / perPage)))) {
      throw Error('Cloudflare Pages project pagination is inconsistent');
    }
    if (info.total_pages > maxPages) throw Error('Cloudflare Pages project pagination exceeds the verification limit');
    total = info.total_count;
    pages = info.total_pages;
    if (info.count !== result.length || result.length !== Math.min(perPage, total - (page - 1) * perPage)) {
      throw Error('Cloudflare Pages project pagination is incomplete');
    }
    for (const project of result) {
      if (!project || typeof project.name !== 'string'
          || !/^[a-z0-9][a-z0-9-]*$/.test(project.name) || projects.has(project.name)) {
        throw Error('Cloudflare Pages project listing has an invalid or duplicate project');
      }
      projects.set(project.name, project);
    }
  }
  return [...projects.values()];
}
