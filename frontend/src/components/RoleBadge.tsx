import React from 'react';
import type {
  AgentSyncStatus,
  KnowledgeBaseStatus,
  MembershipStatus,
  OrganizationStatus,
  ResourceStatus,
  ResourceType,
  ResourceVersionStatus,
  SpaceRole,
  SpaceStatus,
  SpaceType,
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
    | ResourceVersionStatus;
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
