import { useCallback, useEffect, useRef, useState } from 'react';
import { mutateCollection, NoteConflict, StaleCollectionMutation } from './notebookNotes';

interface CollectionSnapshot<T> {
  key: string;
  items: T[];
  readError: string;
}

const READ_ERROR_MESSAGE = '无法读取本机数据，请检查浏览器存储权限或清理异常存储后重试。';
const CONFLICT_ERROR_MESSAGE = '其他页面已更改此笔记。请先复制草稿，再取消编辑或打开最新版本。';
const WRITE_ERROR_MESSAGE = '未能保存到本机。请先复制内容，检查浏览器存储空间和权限后重试。';

function loadSnapshot<T>(key: string, read: (key: string) => T[]): CollectionSnapshot<T> {
  if (!key) {
    return { key: '', items: [], readError: '' };
  }
  try {
    return { key, items: read(key), readError: '' };
  } catch {
    return { key, items: [], readError: READ_ERROR_MESSAGE };
  }
}

export interface LocalCollectionHandle<T> {
  items: T[];
  mutate: (change: (current: T[]) => T[]) => Promise<boolean>;
  readError: string;
  conflictError: string;
  writeError: string;
  error: string;
  clearErrors: () => void;
  reload: () => void;
}

export function useLocalCollection<T>(
  key: string,
  read: (key: string) => T[]
): LocalCollectionHandle<T> {
  const [snapshot, setSnapshot] = useState<CollectionSnapshot<T>>(() => loadSnapshot(key, read));
  const [conflictError, setConflictError] = useState('');
  const [writeError, setWriteError] = useState('');

  // Monotonic epoch invalidated on every key change and unmount so in-flight writes across
  // A -> B -> A switches cannot commit stale mutations into localStorage or React state.
  const genRef = useRef(0);
  const activeKeyRef = useRef(key);
  if (activeKeyRef.current !== key) {
    activeKeyRef.current = key;
    genRef.current += 1;
  }

  // Synchronously isolate the new key on the very first render before effects run.
  const effectiveSnapshot = snapshot.key === key ? snapshot : loadSnapshot(key, read);
  const effectiveConflictError = snapshot.key === key ? conflictError : '';
  const effectiveWriteError = snapshot.key === key ? writeError : '';

  useEffect(() => {
    activeKeyRef.current = key;
    setSnapshot(loadSnapshot(key, read));
    setConflictError('');
    setWriteError('');

    const sync = (e: StorageEvent) => {
      if (!key) return;
      if (e.key === key || e.key === null) {
        // Reload updates items and clears/updates readError, without wiping an unresolved conflict.
        setSnapshot(loadSnapshot(key, read));
      }
    };
    window.addEventListener('storage', sync);
    return () => {
      genRef.current += 1;
      window.removeEventListener('storage', sync);
    };
  }, [key, read]);

  const reload = useCallback(() => {
    setSnapshot(loadSnapshot(key, read));
  }, [key, read]);

  const clearErrors = useCallback(() => {
    setConflictError('');
    setWriteError('');
    setSnapshot(loadSnapshot(key, read));
  }, [key, read]);

  const mutate = useCallback(
    async (change: (current: T[]) => T[]): Promise<boolean> => {
      if (!key) {
        return false;
      }
      const opGen = genRef.current;
      const opKey = key;
      const isCurrent = () => opGen === genRef.current && activeKeyRef.current === opKey;
      try {
        const next = await mutateCollection(opKey, read, change, { shouldCommit: isCurrent });
        if (!isCurrent()) {
          return false;
        }
        setSnapshot({ key: opKey, items: next, readError: '' });
        setConflictError('');
        setWriteError('');
        return true;
      } catch (err) {
        if (err instanceof StaleCollectionMutation || !isCurrent()) {
          return false;
        }
        if (err instanceof NoteConflict) {
          setSnapshot(loadSnapshot(opKey, read));
          setConflictError(CONFLICT_ERROR_MESSAGE);
          setWriteError('');
          return false;
        }
        setWriteError(WRITE_ERROR_MESSAGE);
        setConflictError('');
        return false;
      }
    },
    [key, read]
  );

  return {
    items: effectiveSnapshot.items,
    mutate,
    readError: effectiveSnapshot.readError,
    conflictError: effectiveConflictError,
    writeError: effectiveWriteError,
    error: effectiveConflictError || effectiveWriteError || effectiveSnapshot.readError,
    clearErrors,
    reload,
  };
}
