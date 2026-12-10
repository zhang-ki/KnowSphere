export function formatBytes(bytes: number | null | undefined): string {
  if (bytes === null || bytes === undefined || !Number.isFinite(bytes)) {
    return '—';
  }
  if (bytes < 1024) {
    return `${bytes} B`;
  }
  if (bytes < 1024 * 1024) {
    return `${(bytes / 1024).toFixed(1)} KB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function shortSha(sha: string | null | undefined, length = 8): string {
  if (!sha) {
    return '—';
  }
  const trimmed = sha.trim();
  if (!trimmed) {
    return '—';
  }
  return trimmed.length > length ? trimmed.slice(0, length) : trimmed;
}

export function formatFriendlyTime(iso: string | null | undefined): string {
  if (!iso) {
    return '—';
  }
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) {
    return iso;
  }
  const now = new Date();
  const diffMs = now.getTime() - parsed.getTime();
  const pad = (n: number) => String(n).padStart(2, '0');
  const hhmm = `${pad(parsed.getHours())}:${pad(parsed.getMinutes())}`;

  if (diffMs >= 0 && diffMs < 60_000) {
    return '刚刚';
  }
  if (diffMs >= 0 && diffMs < 3_600_000) {
    return `${Math.floor(diffMs / 60_000)} 分钟前`;
  }
  const sameYear = parsed.getFullYear() === now.getFullYear();
  const sameDay =
    sameYear && parsed.getMonth() === now.getMonth() && parsed.getDate() === now.getDate();
  if (sameDay) {
    return `今天 ${hhmm}`;
  }
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  const isYesterday =
    parsed.getFullYear() === yesterday.getFullYear() &&
    parsed.getMonth() === yesterday.getMonth() &&
    parsed.getDate() === yesterday.getDate();
  if (isYesterday) {
    return `昨天 ${hhmm}`;
  }
  const mmdd = `${pad(parsed.getMonth() + 1)}-${pad(parsed.getDate())}`;
  return sameYear ? `${mmdd} ${hhmm}` : `${parsed.getFullYear()}-${mmdd} ${hhmm}`;
}

export async function copyToClipboard(text: string): Promise<boolean> {
  if (!text) {
    return false;
  }
  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fall back to textarea copy
  }
  try {
    const el = document.createElement('textarea');
    el.value = text;
    el.setAttribute('readonly', '');
    el.style.position = 'fixed';
    el.style.opacity = '0';
    document.body.appendChild(el);
    el.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(el);
    return ok;
  } catch {
    return false;
  }
}
