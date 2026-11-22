import React from 'react';
import { Link } from 'react-router';
import { EmptyState } from '../components/StatusFeedback';
import styles from './Pages.module.css';

export function NotFoundPage(): React.ReactElement {
  return (
    <div className={styles.page}>
      <EmptyState
        title="页面未找到（404）"
        description="您访问的路径不存在或不属于当前平台路由，请返回概览或空间列表。"
        action={
          <div className={styles.itemActions}>
            <Link to="/" className={styles.btnSecondary}>
              返回概览
            </Link>
            <Link to="/spaces" className={styles.btnPrimary}>
              前往空间列表
            </Link>
          </div>
        }
      />
    </div>
  );
}
