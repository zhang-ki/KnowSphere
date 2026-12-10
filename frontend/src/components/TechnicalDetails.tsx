import React, { useState } from 'react';
import { copyToClipboard } from '../utils/format';
import styles from './TechnicalDetails.module.css';

export interface TechnicalDetailItem {
  label: string;
  value: string | null | undefined;
  copyable?: boolean;
}

export interface TechnicalDetailsProps {
  title?: string;
  items?: readonly TechnicalDetailItem[];
  children?: React.ReactNode;
  defaultOpen?: boolean;
  testId?: string;
}

function CopyableValue({ value, copyable }: { value: string; copyable?: boolean }): React.ReactElement {
  const [copied, setCopied] = useState(false);

  const handleCopy = () => {
    void copyToClipboard(value).then((ok) => {
      if (!ok) return;
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    });
  };

  return (
    <div className={styles.valueRow}>
      <code className={styles.value}>{value}</code>
      {copyable ? (
        <button
          type="button"
          className={styles.copyBtn}
          onClick={handleCopy}
          aria-label={`复制 ${value}`}
        >
          {copied ? '已复制' : '复制'}
        </button>
      ) : null}
    </div>
  );
}

export function TechnicalDetails({
  title = '技术详情',
  items = [],
  children,
  defaultOpen = false,
  testId = 'technical-details',
}: TechnicalDetailsProps): React.ReactElement {
  const visibleItems = items.filter((item) => item.value !== null && item.value !== undefined && item.value !== '');

  return (
    <details className={styles.details} open={defaultOpen} data-testid={testId}>
      <summary className={styles.summary}>{title}</summary>
      <div className={styles.body}>
        {visibleItems.length > 0 ? (
          <dl className={styles.grid}>
            {visibleItems.map((item) => (
              <div key={item.label} className={styles.item}>
                <dt className={styles.label}>{item.label}</dt>
                <dd style={{ margin: 0 }}>
                  <CopyableValue value={item.value!} copyable={item.copyable ?? true} />
                </dd>
              </div>
            ))}
          </dl>
        ) : null}
        {children}
      </div>
    </details>
  );
}
