import React from 'react';
import type { PlatformApiError } from '../api/errors';
import styles from './StatusFeedback.module.css';

export function LoadingSkeleton({
  label = '正在加载数据...',
  rows = 3,
}: {
  label?: string;
  rows?: number;
}): React.ReactElement {
  return (
    <div
      className={styles.skeletonList}
      role="status"
      aria-live="polite"
      aria-busy="true"
      data-testid="loading-skeleton"
    >
      <p className={styles.skeletonHeader}>{label}</p>
      {Array.from({ length: rows }, (_, idx) => (
        <div className={styles.skeletonCard} key={idx} aria-hidden="true">
          <div className={`${styles.skeletonBar} ${styles.skeletonBarShort}`} />
          <div className={`${styles.skeletonBar} ${styles.skeletonBarMid}`} />
        </div>
      ))}
    </div>
  );
}

export function EmptyState({
  title,
  description,
  action,
}: {
  title: string;
  description: string;
  action?: React.ReactNode;
}): React.ReactElement {
  return (
    <section className={styles.emptyState} data-testid="empty-state" aria-label={title}>
      <h3 className={styles.emptyTitle}>{title}</h3>
      <p className={styles.emptyDescription}>{description}</p>
      {action ? <div className={styles.emptyAction}>{action}</div> : null}
    </section>
  );
}

export function ErrorAlert({
  error,
  onRetry,
  onRecoverAuth,
  extraAction,
}: {
  error: PlatformApiError;
  onRetry?: () => void;
  onRecoverAuth?: () => void;
  extraAction?: React.ReactNode;
}): React.ReactElement {
  const isUnauth = error.code === 'UNAUTHENTICATED' || error.status === 401;
  const isForbidden = error.code === 'FORBIDDEN' || error.status === 403;
  const isConflict = error.code === 'CONFLICT' || error.status === 409;
  const isTooLarge = error.code === 'PAYLOAD_TOO_LARGE' || error.status === 413;
  const isUnsupportedMedia = error.code === 'UNSUPPORTED_MEDIA_TYPE' || error.status === 415;
  const isInvalidState = error.code === 'INVALID_STATE' || error.status === 422;

  let heading = `请求失败 (${error.status})`;
  if (isUnauth) {
    heading = '会话已失效或未认证（401）';
  } else if (isForbidden) {
    heading = '无权执行此操作（403）';
  } else if (isConflict) {
    heading = '请求冲突（409）';
  } else if (error.code === 'NOT_FOUND' || error.status === 404) {
    heading = '目标对象不存在或不可见（404）';
  } else if (isTooLarge) {
    heading = '上传文件过大（413）';
  } else if (isUnsupportedMedia) {
    heading = '不支持的文件类型（415）';
  } else if (isInvalidState) {
    heading = '实体状态不允许该操作（422）';
  } else if (error.code === 'DEPENDENCY_UNAVAILABLE' || error.status === 503) {
    heading = '平台依赖或网络服务暂不可用（503）';
  }

  const alertClass =
    isConflict || isTooLarge || isUnsupportedMedia || isInvalidState
      ? `${styles.alert} ${styles.alertWarning}`
      : styles.alert;

  return (
    <div
      className={alertClass}
      role="alert"
      data-testid={
        isUnauth
          ? 'error-unauthenticated'
          : isForbidden
            ? 'error-forbidden'
            : isConflict
              ? 'error-conflict'
              : isTooLarge
                ? 'error-payload-too-large'
                : isUnsupportedMedia
                  ? 'error-unsupported-media-type'
                  : isInvalidState
                    ? 'error-invalid-state'
                    : 'error-response'
      }
    >
      <div className={styles.alertHeader}>
        <h3 className={styles.alertTitle}>{heading}</h3>
        <span className={styles.alertCode}>{error.code}</span>
      </div>
      <p className={styles.alertMessage}>{error.message}</p>
      <p className={styles.alertMeta}>requestId: {error.requestId}</p>
      {error.details.length > 0 ? (
        <ul className={styles.detailList}>
          {error.details.map((detail, index) => (
            <li key={`${detail.reason}-${index}`}>
              {detail.field ? <strong>{detail.field}</strong> : null}
              {detail.field ? ': ' : null}
              {detail.message} ({detail.code ?? detail.reason})
            </li>
          ))}
        </ul>
      ) : null}
      {onRetry || onRecoverAuth || extraAction ? (
        <div className={styles.alertActions}>
          {isUnauth && onRecoverAuth ? (
            <button type="button" className={styles.alertButton} onClick={onRecoverAuth}>
              恢复认证身份
            </button>
          ) : null}
          {onRetry ? (
            <button type="button" className={styles.alertButton} onClick={onRetry}>
              重试请求
            </button>
          ) : null}
          {extraAction}
        </div>
      ) : null}
    </div>
  );
}
