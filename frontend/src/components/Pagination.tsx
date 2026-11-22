import React from 'react';
import styles from './Pagination.module.css';

export function Pagination({
  page,
  pageSize,
  total,
  onPageChange,
  onPageSizeChange,
  pageSizeOptions = [1, 5, 10, 20],
  ariaLabel = '分页导航',
}: {
  page: number;
  pageSize: number;
  total: number;
  onPageChange: (nextPage: number) => void;
  onPageSizeChange?: (nextPageSize: number) => void;
  pageSizeOptions?: number[];
  ariaLabel?: string;
}): React.ReactElement {
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const hasPrev = page > 1;
  const hasNext = page < totalPages;

  return (
    <nav className={styles.pagination} aria-label={ariaLabel} data-testid="pagination-controls">
      <span className={styles.summary}>
        第 {page} / {totalPages} 页（共 {total} 条）
      </span>
      <div className={styles.controls}>
        {onPageSizeChange ? (
          <label className={styles.sizeLabel}>
            <span>每页</span>
            <select
              className={styles.select}
              value={pageSize}
              onChange={(e) => onPageSizeChange(Number(e.target.value))}
            >
              {pageSizeOptions.map((size) => (
                <option key={size} value={size}>
                  {size} 条
                </option>
              ))}
            </select>
          </label>
        ) : null}
        <button
          type="button"
          className={styles.pageButton}
          disabled={!hasPrev}
          onClick={() => onPageChange(page - 1)}
        >
          上一页
        </button>
        <button
          type="button"
          className={styles.pageButton}
          disabled={!hasNext}
          onClick={() => onPageChange(page + 1)}
        >
          下一页
        </button>
      </div>
    </nav>
  );
}
