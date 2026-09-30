/** Download a prepared file; callers own serialization, validation and file naming. */
export function downloadBlob(blob: Blob, fileName: string): void {
  const link = document.createElement('a');
  const url = URL.createObjectURL(blob);
  try {
    link.href = url;
    link.download = fileName;
    document.body.appendChild(link);
    link.click();
  } finally {
    link.remove();
    // Let the browser start consuming the URL before releasing it.
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}
