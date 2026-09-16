export const MAX_MIGRATION_JOBS = 100;

export function toggleVisibleMigrationJobs(current: Set<string>, visibleNames: string[]) {
  const next = new Set(current);
  if (visibleNames.length > 0 && visibleNames.every((name) => current.has(name))) {
    visibleNames.forEach((name) => next.delete(name));
  } else {
    for (const name of visibleNames) {
      if (next.size >= MAX_MIGRATION_JOBS) break;
      next.add(name);
    }
  }
  return next;
}
