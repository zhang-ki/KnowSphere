export const ALLOWED_UPLOAD_EXTENSIONS = [
  '.pdf',
  '.docx',
  '.md',
  '.markdown',
  '.txt',
  '.html',
  '.zip',
  '.py',
] as const;

export const MAX_UPLOAD_SIZE_BYTES = 100 * 1024 * 1024;

export type UploadFormatFamily = 'pdf' | 'docx' | 'zip' | 'python_repo' | 'markdown';

const FAMILY_EXTENSIONS: Record<UploadFormatFamily, readonly string[]> = {
  pdf: ['.pdf'],
  docx: ['.docx'],
  zip: ['.zip'],
  python_repo: ['.py'],
  markdown: ['.md', '.markdown', '.txt', '.html'],
};

const FAMILY_LABELS: Record<UploadFormatFamily, string> = {
  pdf: 'PDF（.pdf）',
  docx: 'DOCX（.docx）',
  zip: 'ZIP 压缩包（.zip）',
  python_repo: 'Python 源码（.py）',
  markdown: '文本文档族（.md / .markdown / .txt / .html）',
};

export function resolveUploadFormatFamily(
  fileName?: string | null,
  mediaType?: string | null
): UploadFormatFamily | null {
  if (fileName) {
    const ext = fileName.slice(fileName.lastIndexOf('.')).toLowerCase();
    if (ext === '.pdf') return 'pdf';
    if (ext === '.docx') return 'docx';
    if (ext === '.zip') return 'zip';
    if (ext === '.py') return 'python_repo';
    if (ext === '.md' || ext === '.markdown' || ext === '.txt' || ext === '.html') {
      return 'markdown';
    }
  }
  const normalizedMedia = (mediaType ?? '').split(';')[0]?.trim().toLowerCase() ?? '';
  if (normalizedMedia === 'application/pdf') return 'pdf';
  if (
    normalizedMedia ===
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
  ) {
    return 'docx';
  }
  if (
    normalizedMedia === 'application/zip' ||
    normalizedMedia === 'application/x-zip-compressed'
  ) {
    return 'zip';
  }
  if (
    normalizedMedia === 'text/x-python' ||
    normalizedMedia === 'text/x-python-script' ||
    normalizedMedia === 'application/x-python-code'
  ) {
    return 'python_repo';
  }
  if (
    normalizedMedia === 'text/markdown' ||
    normalizedMedia === 'text/x-markdown' ||
    normalizedMedia === 'text/plain' ||
    normalizedMedia === 'text/html' ||
    normalizedMedia === 'application/xhtml+xml'
  ) {
    return 'markdown';
  }
  return null;
}

export function compatibleUploadExtensionsFor(
  fileName?: string | null,
  mediaType?: string | null
): readonly string[] {
  const family = resolveUploadFormatFamily(fileName, mediaType);
  return family ? FAMILY_EXTENSIONS[family] : ALLOWED_UPLOAD_EXTENSIONS;
}

export function formatFamilyLabel(family: UploadFormatFamily | null): string | null {
  return family ? FAMILY_LABELS[family] : null;
}
