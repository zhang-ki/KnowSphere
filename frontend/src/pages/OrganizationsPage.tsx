import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import { generateIdempotencyKey, isAbortError, PlatformApiError, toPlatformApiError } from '../api/errors';
import type { OrganizationListResponse } from '../api/types';
import { Pagination } from '../components/Pagination';
import { StatusBadge } from '../components/RoleBadge';
import { EmptyState, ErrorAlert, LoadingSkeleton } from '../components/StatusFeedback';
import { useAppContext } from '../context/AppContext';
import styles from './Pages.module.css';

interface OrgsQueryState {
  key: string;
  status: 'loading' | 'ready' | 'error';
  data: OrganizationListResponse | null;
  error: PlatformApiError | null;
}

export function OrganizationsPage(): React.ReactElement {
  const { api, persona, refreshActor } = useAppContext();
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [reloadTick, setReloadTick] = useState(0);

  const requestKey = `${persona}:${page}:${pageSize}:${reloadTick}`;
  const [listState, setListState] = useState<OrgsQueryState>({
    key: requestKey,
    status: 'loading',
    data: null,
    error: null,
  });

  const seqRef = useRef(0);
  const currentKeyRef = useRef(requestKey);
  currentKeyRef.current = requestKey;

  useEffect(() => {
    const controller = new AbortController();
    seqRef.current += 1;
    const mySeq = seqRef.current;
    const keySnapshot = requestKey;

    setListState({
      key: keySnapshot,
      status: 'loading',
      data: null,
      error: null,
    });

    api
      .listOrganizations({ page, pageSize }, controller.signal)
      .then((res) => {
        if (controller.signal.aborted || mySeq !== seqRef.current || currentKeyRef.current !== keySnapshot) {
          return;
        }
        setListState({
          key: keySnapshot,
          status: 'ready',
          data: res,
          error: null,
        });
      })
      .catch((err) => {
        if (isAbortError(err) || controller.signal.aborted || mySeq !== seqRef.current) {
          return;
        }
        setListState({
          key: keySnapshot,
          status: 'error',
          data: null,
          error: toPlatformApiError(err),
        });
      });

    return () => controller.abort();
  }, [api, page, pageSize, requestKey]);

  const effectiveState: OrgsQueryState =
    listState.key === requestKey
      ? listState
      : { key: requestKey, status: 'loading', data: null, error: null };

  // Create organization form state
  const [orgName, setOrgName] = useState('');
  const [orgSlug, setOrgSlug] = useState('');
  const [idempotencyKey, setIdempotencyKey] = useState(() => generateIdempotencyKey());
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<PlatformApiError | null>(null);
  const [createdBanner, setCreatedBanner] = useState<string | null>(null);

  const handleSubmit = useCallback(
    async (e: React.FormEvent<HTMLFormElement>) => {
      e.preventDefault();
      setSubmitting(true);
      setSubmitError(null);
      setCreatedBanner(null);
      try {
        const trimmedKey = idempotencyKey.trim();
        const created = await api.createOrganization(
          {
            name: orgName.trim(),
            slug: orgSlug.trim(),
          },
          trimmedKey || undefined
        );
        setCreatedBanner(`已创建组织「${created.name}」（slug: ${created.slug}）`);
        setOrgName('');
        setOrgSlug('');
        setIdempotencyKey(generateIdempotencyKey());
        setReloadTick((t) => t + 1);
        await refreshActor();
      } catch (err) {
        if (!isAbortError(err)) {
          setSubmitError(toPlatformApiError(err));
        }
      } finally {
        setSubmitting(false);
      }
    },
    [api, orgName, orgSlug, idempotencyKey, refreshActor]
  );

  return (
    <div className={styles.page}>
      <div className={styles.pageHeader}>
        <div>
          <h1 className={styles.pageTitle}>组织管理</h1>
          <p className={styles.pageSubtitle}>
            查看当前用户可见组织，创建团队组织并管理其下属团队空间。
          </p>
        </div>
      </div>

      <div className={styles.gridTwo}>
        <section className={styles.listStack} aria-labelledby="org-list-heading">
          <h2 id="org-list-heading" className={styles.cardTitle}>
            组织列表
          </h2>

          {effectiveState.status === 'loading' ? (
            <LoadingSkeleton label="正在加载组织列表..." rows={3} />
          ) : effectiveState.status === 'error' && effectiveState.error ? (
            <ErrorAlert
              error={effectiveState.error}
              onRetry={() => setReloadTick((t) => t + 1)}
            />
          ) : effectiveState.data && effectiveState.data.items.length === 0 ? (
            <EmptyState
              title="暂无可见组织"
              description="当前账号下还没有组织记录，可在右侧表单创建一个团队组织。"
            />
          ) : effectiveState.data ? (
            <>
              <div className={styles.listStack}>
                {effectiveState.data.items.map((org) => (
                  <article className={styles.itemCard} key={org.id} data-testid={`org-card-${org.id}`}>
                    <div className={styles.itemMain}>
                      <div className={styles.itemTitleRow}>
                        <h3 className={styles.itemTitle}>
                          <Link to={`/organizations/${org.id}`}>{org.name}</Link>
                        </h3>
                        <StatusBadge status={org.status} />
                      </div>
                      <p className={styles.itemMeta}>
                        slug: <code className={styles.mono}>{org.slug}</code> · ID:{' '}
                        <code className={styles.mono}>{org.id}</code>
                      </p>
                    </div>
                    <div className={styles.itemActions}>
                      <Link to={`/organizations/${org.id}`} className={styles.btnSecondary}>
                        查看详情与团队空间
                      </Link>
                    </div>
                  </article>
                ))}
              </div>
              <Pagination
                page={effectiveState.data.page}
                pageSize={effectiveState.data.pageSize}
                total={effectiveState.data.total}
                onPageChange={setPage}
                onPageSizeChange={(nextSize) => {
                  setPageSize(nextSize);
                  setPage(1);
                }}
                ariaLabel="组织列表分页"
              />
            </>
          ) : null}
        </section>

        <section className={styles.card} aria-labelledby="create-org-heading">
          <h2 id="create-org-heading" className={styles.cardTitle}>
            新建组织
          </h2>
          {createdBanner ? (
            <div className={styles.noticeSuccess} role="status">
              {createdBanner}
            </div>
          ) : null}
          {submitError ? (
            <ErrorAlert
              error={submitError}
              extraAction={
                submitError.code === 'CONFLICT' ? (
                  <button
                    type="button"
                    className={styles.btnSecondary}
                    onClick={() => {
                      setIdempotencyKey(generateIdempotencyKey());
                      setSubmitError(null);
                    }}
                  >
                    生成新 Idempotency-Key
                  </button>
                ) : undefined
              }
            />
          ) : null}
          <form className={styles.form} onSubmit={handleSubmit}>
            <div className={styles.field}>
              <label htmlFor="org-name" className={styles.label}>
                组织名称
              </label>
              <input
                id="org-name"
                name="name"
                type="text"
                required
                maxLength={120}
                className={styles.input}
                placeholder="例如：星图研究院"
                value={orgName}
                onChange={(e) => setOrgName(e.target.value)}
              />
            </div>

            <div className={styles.field}>
              <label htmlFor="org-slug" className={styles.label}>
                组织标识（slug）
              </label>
              <input
                id="org-slug"
                name="slug"
                type="text"
                required
                minLength={2}
                maxLength={64}
                pattern="^[a-z0-9]+(?:-[a-z0-9]+)*$"
                className={styles.input}
                placeholder="例如：acme-research"
                value={orgSlug}
                onChange={(e) => setOrgSlug(e.target.value)}
              />
              <p className={styles.hint}>仅支持小写字母、数字和连字符（2–64 字符）。</p>
            </div>

            <div className={styles.field}>
              <label htmlFor="org-idempotency-key" className={styles.label}>
                Idempotency-Key（幂等键）
              </label>
              <div className={styles.inlineInputRow}>
                <input
                  id="org-idempotency-key"
                  name="idempotencyKey"
                  type="text"
                  maxLength={128}
                  className={`${styles.input} ${styles.mono}`}
                  value={idempotencyKey}
                  onChange={(e) => setIdempotencyKey(e.target.value)}
                />
                <button
                  type="button"
                  className={styles.btnSecondary}
                  onClick={() => setIdempotencyKey(generateIdempotencyKey())}
                >
                  生成新 Key
                </button>
              </div>
              <p className={styles.hint}>
                同键同内容返回已有组织；同键不同内容将触发 409 CONFLICT。
              </p>
            </div>

            <button type="submit" className={styles.btnPrimary} disabled={submitting}>
              {submitting ? '创建中...' : '创建组织'}
            </button>
          </form>
        </section>
      </div>
    </div>
  );
}
