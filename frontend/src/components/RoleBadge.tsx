import React from 'react';
import type {
  AgentSyncStatus,
  ExecutionMode,
  KnowledgeBaseStatus,
  MembershipStatus,
  OrganizationStatus,
  ResourceStatus,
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
  OWNER: 'OWNER · 所有者',
  ADMIN: 'ADMIN · 管理员',
  EDITOR: 'EDITOR · 编辑者',
  CONTRIBUTOR: 'CONTRIBUTOR · 贡献者',
  VIEWER: 'VIEWER · 查看者',
};

export function RoleBadge({ role }: { role: SpaceRole }): React.ReactElement {
  return <span className={`${styles.badge ?? ''} ${ROLE_CLASS[role] ?? ''}`}>{ROLE_LABELS[role]}</span>;
}

export function SpaceTypeBadge({ type }: { type: SpaceType }): React.ReactElement {
  return (
    <span className={`${styles.badge ?? ''} ${styles.neutral ?? ''}`}>
      {type === 'PERSONAL' ? '个人空间 (PERSONAL)' : '团队空间 (TEAM)'}
    </span>
  );
}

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
  return <span className={`${styles.badge ?? ''} ${tone ?? ''}`}>{status}</span>;
}

const RESOURCE_TYPE_LABELS: Record<ResourceType, string> = {
  FILE: 'FILE · 文档文件',
  WEB_PAGE: 'WEB_PAGE · 网页登记',
  GIT_REPOSITORY: 'GIT_REPOSITORY · Git 仓库登记',
};

export function ResourceTypeBadge({ type }: { type: ResourceType }): React.ReactElement {
  let tone = styles.neutral;
  if (type === 'FILE') {
    tone = styles.admin;
  } else if (type === 'WEB_PAGE') {
    tone = styles.editor;
  } else if (type === 'GIT_REPOSITORY') {
    tone = styles.contributor;
  }
  return <span className={`${styles.badge ?? ''} ${tone ?? ''}`}>{RESOURCE_TYPE_LABELS[type]}</span>;
}

const AGENT_SYNC_LABELS: Record<AgentSyncStatus, string> = {
  NOT_APPLICABLE: 'NOT_APPLICABLE · 仅元数据登记',
  SYNC_PENDING_CONTRACT: 'SYNC_PENDING_CONTRACT · 待外部契约冻结同步',
};

export function AgentSyncBadge({ status }: { status: AgentSyncStatus }): React.ReactElement {
  const tone = status === 'SYNC_PENDING_CONTRACT' ? styles.warning : styles.neutral;
  return (
    <span
      className={`${styles.badge ?? ''} ${tone ?? ''}`}
      title="KnowledgeWeaver 外部契约状态当前为 NONE/TBD，平台侧暂不触发知识解析或索引"
    >
      {AGENT_SYNC_LABELS[status]}
    </span>
  );
}

const TASK_STATUS_LABELS: Record<TaskStatus, string> = {
  QUEUED: 'QUEUED · 已排队',
  DISPATCHED: 'DISPATCHED · 已派发',
  RUNNING: 'RUNNING · 执行中',
  SUCCEEDED: 'SUCCEEDED · 已完成',
  FAILED: 'FAILED · 已失败',
};

export function TaskStatusBadge({ status }: { status: TaskStatus }): React.ReactElement {
  let tone = styles.neutral;
  if (status === 'DISPATCHED') {
    tone = styles.editor;
  } else if (status === 'RUNNING') {
    tone = styles.warning;
  } else if (status === 'SUCCEEDED') {
    tone = styles.active;
  } else if (status === 'FAILED') {
    tone = styles.danger;
  }
  return <span className={`${styles.badge ?? ''} ${tone ?? ''}`}>{TASK_STATUS_LABELS[status]}</span>;
}

const EXECUTION_MODE_LABELS: Record<ExecutionMode, string> = {
  FAKE_AGENT_MOCK: 'FAKE_AGENT_MOCK · 模拟执行器 (Mock)',
  UNBOUND: 'UNBOUND · 未绑定外部 Agent',
  KNOWLEDGEWEAVER: 'KNOWLEDGEWEAVER · 外部协议已绑定',
};

export function ExecutionModeBadge({ mode }: { mode: ExecutionMode }): React.ReactElement {
  const tone =
    mode === 'KNOWLEDGEWEAVER' ? styles.active : mode === 'FAKE_AGENT_MOCK' ? styles.warning : styles.neutral;
  return (
    <span
      className={`${styles.badge ?? ''} ${tone ?? ''}`}
      title="显式标明任务由 Mock FakeAgentPort 处理、尚未绑定外部 Agent 还是已接入 KnowledgeWeaver 适配器"
    >
      {EXECUTION_MODE_LABELS[mode]}
    </span>
  );
}

const TASK_OPERATION_LABELS: Record<TaskOperation, string> = {
  QNA: 'QNA · 知识问答',
  INVESTIGATION: 'INVESTIGATION · 深度调查',
};

export function TaskOperationBadge({ operation }: { operation: TaskOperation }): React.ReactElement {
  const tone = operation === 'INVESTIGATION' ? styles.admin : styles.editor;
  return <span className={`${styles.badge ?? ''} ${tone ?? ''}`}>{TASK_OPERATION_LABELS[operation]}</span>;
}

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
  return <span className={`${styles.badge ?? ''} ${tone ?? ''}`}>{detail}</span>;
}
