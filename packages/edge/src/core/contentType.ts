export function isHtmlContentType(contentType: string | null): boolean {
  if (contentType === null) return false;
  const value = contentType.trimStart().toLowerCase();
  return (
    value.startsWith('text/html') || value.startsWith('application/xhtml+xml')
  );
}
