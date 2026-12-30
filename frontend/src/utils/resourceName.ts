const SAFE_OWNER_REPO_DISPLAY_NAME_RE = /^[A-Za-z0-9._-]+\/[A-Za-z0-9._-]+$/;
const WINDOWS_DRIVE_PREFIX_RE = /^[A-Za-z]:/;

export interface DisplayNameValidationOptions {
  required?: boolean;
  maxLength?: number;
}

/**
 * Validate a resource display name upfront so illegal path names fail before submission,
 * while safely allowing standard GitHub `owner/repo` labels (e.g. `octocat/Hello-World`).
 */
export function validateResourceDisplayName(
  rawName: string,
  options: DisplayNameValidationOptions = {}
): string | null {
  const { required = true, maxLength = 200 } = options;
  const trimmed = rawName.trim();
  if (!trimmed) {
    return required ? '请输入资料名称。' : null;
  }
  if (trimmed.length > maxLength) {
    return `资料名称长度不能超过 ${maxLength} 个字符。`;
  }
  for (let i = 0; i < trimmed.length; i += 1) {
    const code = trimmed.charCodeAt(i);
    if (code < 0x20 || code === 0x7f) {
      return '资料名称不能包含不可见控制字符。';
    }
  }
  if (trimmed.includes('\\') || WINDOWS_DRIVE_PREFIX_RE.test(trimmed)) {
    return '资料名称不能包含反斜杠或盘符路径（如 C:\\repo）；如需填写仓库名，请使用安全的 owner/repo 格式（如 octocat/Hello-World）。';
  }
  if (trimmed.includes('/')) {
    if (!SAFE_OWNER_REPO_DISPLAY_NAME_RE.test(trimmed)) {
      return '资料名称不能包含绝对路径、多级斜杠或首尾斜杠；如需填写仓库名，仅支持安全的 owner/repo 格式（如 octocat/Hello-World）。';
    }
    const [owner, repo] = trimmed.split('/');
    if (owner === '.' || owner === '..' || repo === '.' || repo === '..') {
      return '资料名称不能包含 . 或 .. 等路径跳转片段。';
    }
  }
  return null;
}
