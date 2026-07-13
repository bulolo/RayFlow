const CHUNK_LOAD_ERROR_PATTERN = /ChunkLoadError|Loading chunk [^ ]+ failed|Failed to fetch dynamically imported module/i;

export function isChunkLoadError(reason: unknown): boolean {
  if (reason instanceof Error) {
    return CHUNK_LOAD_ERROR_PATTERN.test(`${reason.name}: ${reason.message}`);
  }
  if (typeof reason === 'string') {
    return CHUNK_LOAD_ERROR_PATTERN.test(reason);
  }
  if (reason && typeof reason === 'object') {
    const candidate = reason as { message?: unknown; name?: unknown };
    return CHUNK_LOAD_ERROR_PATTERN.test(`${String(candidate.name ?? '')}: ${String(candidate.message ?? '')}`);
  }
  return false;
}
