import { getFlinkVersionSupport as getGeneratedFlinkVersionSupport } from '@/lib/sdk';

// Read-only endpoint contract. Kept outside generated SDK files.
export interface FlinkComponentVersion {
  name: string;
  version: string | null;
  purpose: string;
  status?: string;
  sourceUrl?: string | null;
}
export interface FlinkVersionSupport {
  flinkVersion: string;
  flinkLine: string;
  source: string;
  checkedOn?: string;
  components: FlinkComponentVersion[];
  plannedVersions?: Array<{
    flinkVersion: string;
    flinkLine: string;
    source: string;
    checkedOn: string;
    components: FlinkComponentVersion[];
  }>;
}

export function fetchFlinkVersionSupport(signal?: AbortSignal) {
  return getGeneratedFlinkVersionSupport({ signal }) as Promise<FlinkVersionSupport>;
}
