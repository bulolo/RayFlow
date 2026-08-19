import { apiClient } from '@/shared/api/client';

export async function uploadPlatformObjectStorageFile(input: {
  bucket: string;
  path: string;
  file: File;
  overwrite?: boolean;
}) {
  const params = new URLSearchParams({
    bucket: input.bucket,
    path: input.path,
    overwrite: String(Boolean(input.overwrite)),
  });
  const body = new FormData();
  body.append('file', input.file);
  return apiClient<void>(`/api/platform/object-storage/objects:upload?${params.toString()}`, {
    method: 'POST',
    body,
  });
}
