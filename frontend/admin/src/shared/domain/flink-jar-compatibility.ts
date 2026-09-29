export function isFlinkJarCompatible(compatibleVersion?: string, flinkVersion?: string) {
  if (!flinkVersion) return true;
  const compatible = compatibleVersion?.trim();
  const runtime = flinkVersion.trim();
  if (!compatible) return false;
  if (compatible.endsWith('.x')) return runtime.startsWith(compatible.slice(0, -1));
  return runtime === compatible || runtime.startsWith(`${compatible}.`);
}
