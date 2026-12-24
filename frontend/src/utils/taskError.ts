import type { Task } from '../api/types';

export interface FriendlyTaskError {
  summary: string;
  technicalDetail: string | null;
}

type TaskErrorLike = NonNullable<Task['error']> | { code?: string | null; message?: string | null };

const CODE_SUMMARIES: Record<string, string> = {
  SCHEMA_INVALID: '智能检索参数校验未通过，请重试或换一种表述提问。',
  INVALID_INPUT: '提问参数格式有误，请检查后重试。',
  PROVIDER_UNAVAILABLE: '模型服务暂时不可用，请稍后重试。',
  TIMEOUT: '检索与生成耗时超时，请缩小范围或稍后重试。',
  DEADLINE_EXCEEDED: '检索与生成耗时超时，请缩小范围或稍后重试。',
  BUDGET_EXHAUSTED: '本次检索步骤已达上限，请缩小问题范围或切换深度调查后重试。',
  SCOPE_LOOKUP_FAILED: '当前无法确认所选知识库的可用资料范围，请稍后重试。',
};

function looksLikeRawTechnicalError(message: string): boolean {
  return (
    /argument validation failed|Additional properties are not allowed|Traceback|Exception|JSONDecodeError|SCHEMA_INVALID|PROVIDER_UNAVAILABLE/i.test(
      message
    ) || !/[\u4e00-\u9fff]/.test(message)
  );
}

/**
 * Convert raw backend/KW task failure payloads into a plain Chinese summary for end users,
 * isolating internal error codes & English schema diagnostics into optional technical details.
 */
export function formatTaskErrorMessage(error: TaskErrorLike | null | undefined): FriendlyTaskError {
  if (!error) {
    return { summary: '后台执行异常，请调整问题或稍后重试。', technicalDetail: null };
  }
  const code = (error.code ?? '').trim();
  const rawMessage = (error.message ?? '').trim();
  const detailParts = [code ? `code=${code}` : '', rawMessage].filter(Boolean);
  const technicalDetail = detailParts.length > 0 ? detailParts.join(' · ') : null;

  if (code && CODE_SUMMARIES[code]) {
    return {
      summary: CODE_SUMMARIES[code],
      technicalDetail,
    };
  }
  if (!rawMessage || looksLikeRawTechnicalError(rawMessage)) {
    return {
      summary: '本次检索或生成过程发生异常，请重试或换一种表述提问。',
      technicalDetail,
    };
  }
  return {
    summary: rawMessage,
    technicalDetail: code ? `code=${code}` : null,
  };
}
