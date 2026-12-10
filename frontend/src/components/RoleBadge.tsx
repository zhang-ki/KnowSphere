import React from 'react';
import type {
  AgentSyncStatus,
  ExecutionMode,
  KnowledgeBaseStatus,
  MembershipStatus,
  OrganizationStatus,
  ResourceStatus,
  ResourceSyncStage,
  ResourceType,
  ResourceVersionStatus,
  SessionStatus,
  SpaceRole,
  SpaceStatus,
  SpaceType,
  TaskOperation,
  TaskResultStatusDetail,
  TaskStatus,
} from '../api/types';
import styles from './RoleBadge.module.css';

const ROLE_CLASS: Record<SpaceRole, string | undefined> = {
  OWNER: styles.owner,
  ADMIN: styles.admin,
  EDITOR: styles.editor,
  CONTRIBUTOR: styles.contributor,
  VIEWER: styles.viewer,
};

const ROLE_LABELS: Record<SpaceRole, string> = {
  OWNER: '所有者',
  ADMIN: '管理员',
  EDITOR: '编辑者',
  CONTRIBUTOR: '贡献者',
  VIEWER: '只读成员',
};

export function RoleBadge({ role }: { role: SpaceRole }): React.ReactElement {
  return (
    <span
      className={`${styles.badge ?? ''} ${ROLE_CLASS[role] ?? ''}`}
      title={`空间角色：${role}`}
      data-role={role}
    >
      {ROLE_LABELS[role]}
    </span>
  );
}

export function SpaceTypeBadge({ type }: { type: SpaceType }): React.ReactElement {
  return (
    <span className={`${styles.badge ?? ''} ${styles.neutral ?? ''}`} title={type}>
      {type === 'PERSONAL' ? '个人空间' : '团队空间'}
    </span>
  );
}

const STATUS_LABELS: Record<string, string> = {
  ACTIVE: '使用中',
  STORED: '已保存',
  REGISTERED: '已登记',
  ARCHIVED: '已归档',
  DELETED: '已删除',
  INVITED: '已邀请',
  REMOVED: '已移除',
  FAILED: '失败',
  READY: '已就绪',
};

export function StatusBadge({
  status,
}: {
  status:
    | OrganizationStatus
    | SpaceStatus
    | MembershipStatus
    | KnowledgeBaseStatus
    | ResourceStatus
    | ResourceVersionStatus
    | SessionStatus;
}): React.ReactElement {
  let tone = styles.neutral;
  if (status === 'ACTIVE' || status === 'STORED') {
    tone = styles.active;
  } else if (status === 'REGISTERED') {
    tone = styles.editor;
  } else if (status === 'INVITED' || status === 'ARCHIVED') {
    tone = styles.warning;
  } else if (status === 'REMOVED' || status === 'DELETED' || status === 'FAILED') {
    tone = styles.danger;
  }
  return (
    <span
      className={`${styles.badge ?? ''} ${tone ?? ''}`}
      title={`状态：${status}`}
      data-status={status}
    >
      {STATUS_LABELS[status] ?? status}
    </span>
  );
}

const RESOURCE_TYPE_LABELS: Record<ResourceType, string> = {
  FILE: '文档文件',
  WEB_PAGE: '网页链接',
  GIT_REPOSITORY: 'Git 仓库',
};

export function ResourceTypeBadge(
  { type, indexedWebPage = false }: { type: ResourceType; indexedWebPage?: boolean }
): React.ReactElement {
  let tone = styles.neutral;
  if (type === 'FILE') {
    tone = styles.admin;
  } else if (type === 'WEB_PAGE') {
    tone = styles.editor;
  } else if (type === 'GIT_REPOSITORY') {
    tone = styles.contributor;
  }
  return (
    <span className={`${styles.badge ?? ''} ${tone ?? ''}`} title={type} data-resource-type={type}>
      {type === 'WEB_PAGE' && indexedWebPage ? '网页正文' : RESOURCE_TYPE_LABELS[type]}
    </span>
  );
}

const AGENT_SYNC_LABELS: Record<AgentSyncStatus, string> = {
  NOT_APPLICABLE: '仅保存链接',
  SYNC_PENDING_CONTRACT: '待同步索引',
  SYNC_PENDING: '正在索引',
  SYNCED: '可以提问',
  SYNC_FAILED: '索引失败',
};

export function AgentSyncBadge({
  status,
  syncStage = null,
  uploading = false,
  hasPreviousSyncedVersion = false,
}: {
  status: AgentSyncStatus;
  syncStage?: ResourceSyncStage | null;
  uploading?: boolean;
  hasPreviousSyncedVersion?: boolean;
}): React.ReactElement {
  if (uploading) {
    return (
      <span
        className={`${styles.badge ?? ''} ${styles.editor ?? ''}`}
        data-sync-status="UPLOADING"
      >
        <span className={`${styles.dot ?? ''} ${styles.dotPulse ?? ''}`} aria-hidden="true" />
        上传中
      </span>
    );
  }
  let tone = styles.neutral;
  let pulse = false;
  let label = AGENT_SYNC_LABELS[status];
  if (status === 'SYNCED') {
    tone = styles.active;
  } else if (status === 'SYNC_PENDING') {
    if (syncStage === 'QUEUED') {
      tone = styles.warning;
      pulse = false;
      label = hasPreviousSyncedVersion ? '等待更新（上一版仍可提问）' : '等待处理';
    } else {
      tone = styles.editor;
      pulse = true;
      label = hasPreviousSyncedVersion ? '正在更新索引（上一版仍可提问）' : '正在索引';
    }
  } else if (status === 'SYNC_PENDING_CONTRACT') {
    tone = styles.warning;
    pulse = false;
  } else if (status === 'SYNC_FAILED') {
    tone = hasPreviousSyncedVersion ? styles.warning : styles.danger;
    if (hasPreviousSyncedVersion) {
      label = '更新失败，上一版仍可提问';
    }
  }
  return (
    <span
      className={`${styles.badge ?? ''} ${tone ?? ''}`}
      title={
        status === 'SYNC_PENDING' && syncStage
          ? `知识索引状态：${status}（${syncStage}）`
          : `知识索引状态：${status}`
      }
      data-sync-status={status}
      data-sync-stage={status === 'SYNC_PENDING' ? (syncStage ?? 'INDEXING') : undefined}
      data-has-previous-synced={hasPreviousSyncedVersion ? 'true' : undefined}
    >
      <span
        className={`${styles.dot ?? ''} ${pulse ? (styles.dotPulse ?? '') : ''}`}
        aria-hidden="true"
      />
      {label}
    </span>
  );
}

const TASK_STATUS_LABELS: Record<TaskStatus, string> = {
  QUEUED: '排队中',
  DISPATCHED: '准备中',
  RUNNING: '检索与分析中',
  SUCCEEDED: '已完成',
  FAILED: '执行失败',
};

export function TaskStatusBadge({ status }: { status: TaskStatus }): React.ReactElement {
  let tone = styles.neutral;
  let pulse = false;
  if (status === 'DISPATCHED' || status === 'QUEUED') {
    tone = styles.editor;
    pulse = true;
  } else if (status === 'RUNNING') {
    tone = styles.warning;
    pulse = true;
  } else if (status === 'SUCCEEDED') {
    tone = styles.active;
  } else if (status === 'FAILED') {
    tone = styles.danger;
  }
  return (
    <span
      className={`${styles.badge ?? ''} ${tone ?? ''}`}
      title={`任务状态：${status}`}
      data-task-status={status}
    >
      <span
        className={`${styles.dot ?? ''} ${pulse ? (styles.dotPulse ?? '') : ''}`}
        aria-hidden="true"
      />
      {TASK_STATUS_LABELS[status]}
    </span>
  );
}

const EXECUTION_MODE_LABELS: Record<ExecutionMode, string> = {
  FAKE_AGENT_MOCK: '本地演示模式',
  UNBOUND: '未连接智能引擎',
  KNOWLEDGEWEAVER: '智能检索引擎',
};

export function ExecutionModeBadge({ mode }: { mode: ExecutionMode }): React.ReactElement {
  const tone =
    mode === 'KNOWLEDGEWEAVER' ? styles.active : mode === 'FAKE_AGENT_MOCK' ? styles.warning : styles.neutral;
  return (
    <span
      className={`${styles.badge ?? ''} ${tone ?? ''}`}
      title={`执行引擎：${mode}`}
      data-execution-mode={mode}
    >
      {EXECUTION_MODE_LABELS[mode]}
    </span>
  );
}

const TASK_OPERATION_LABELS: Record<TaskOperation, string> = {
  QNA: '知识问答',
  INVESTIGATION: '深度调查',
};

export function TaskOperationBadge({ operation }: { operation: TaskOperation }): React.ReactElement {
  const tone = operation === 'INVESTIGATION' ? styles.admin : styles.editor;
  return (
    <span className={`${styles.badge ?? ''} ${tone ?? ''}`} title={operation}>
      {TASK_OPERATION_LABELS[operation]}
    </span>
  );
}

const RESULT_DETAIL_LABELS: Record<TaskResultStatusDetail, string> = {
  ANSWERED: '已找到依据',
  INSUFFICIENT: '依据不足',
  CONFLICTED: '存在冲突',
  MOCK_RESULT: '演示结果',
};

export function ResultStatusDetailBadge({
  detail,
}: {
  detail: TaskResultStatusDetail;
}): React.ReactElement {
  let tone = styles.neutral;
  if (detail === 'ANSWERED') {
    tone = styles.active;
  } else if (detail === 'MOCK_RESULT' || detail === 'INSUFFICIENT') {
    tone = styles.warning;
  } else if (detail === 'CONFLICTED') {
    tone = styles.danger;
  }
  return (
    <span
      className={`${styles.badge ?? ''} ${tone ?? ''}`}
      title={`结论状态：${detail}`}
      data-result-detail={detail}
    >
      {RESULT_DETAIL_LABELS[detail] ?? detail}
    </span>
  );
}
