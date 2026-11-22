import React from 'react';
import type {
  MembershipStatus,
  OrganizationStatus,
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
  status: OrganizationStatus | SpaceStatus | MembershipStatus;
}): React.ReactElement {
  let tone = styles.neutral;
  if (status === 'ACTIVE') {
    tone = styles.active;
  } else if (status === 'INVITED' || status === 'ARCHIVED') {
    tone = styles.warning;
  } else if (status === 'REMOVED') {
    tone = styles.danger;
  }
  return <span className={`${styles.badge ?? ''} ${tone ?? ''}`}>{status}</span>;
}
