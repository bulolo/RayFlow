import { useMutation } from '@tanstack/react-query';
import { customFetch } from '@/shared/api/client';

export async function uploadPlatformLicense(file: File): Promise<void> {
  const body = new FormData();
  body.append('file', file);
  await customFetch<void>('/api/platform/license', { method: 'POST', body });
}

export async function deletePlatformLicense(): Promise<void> {
  await customFetch<void>('/api/platform/license', { method: 'DELETE' });
}

export function useUploadPlatformLicense() {
  return useMutation({ mutationFn: ({ file }: { file: File }) => uploadPlatformLicense(file) });
}

export function useDeletePlatformLicense() {
  return useMutation({ mutationFn: deletePlatformLicense });
}
