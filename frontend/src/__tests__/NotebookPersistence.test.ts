import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  mutateCollection,
  NoteConflict,
  readNotebookNotes,
  replaceNote,
  StaleCollectionMutation,
  type NotebookNote,
} from '../utils/notebookNotes';
import { useLocalCollection } from '../utils/useLocalCollection';

const note = (id: string, content = 'v1'): NotebookNote => ({
  id,
  title: id,
  content,
  sourceType: 'MANUAL',
  citations: [],
  createdAt: '1',
  updatedAt: '1',
});

describe('notebook cross-tab writes and useLocalCollection isolation (N01/N03/N04)', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it('merges concurrent additions and refuses stale edits or deletes', async () => {
    const key = 'test:two-tabs';
    await Promise.all(
      ['a', 'b'].map((id) =>
        mutateCollection(key, readNotebookNotes, (old) => [note(id), ...old])
      )
    );
    expect(readNotebookNotes(key)).toHaveLength(2);
    await mutateCollection(key, readNotebookNotes, (items) =>
      replaceNote(items, note('a'), { ...note('a'), content: 'v2' })
    );
    for (const draft of [note('a'), undefined]) {
      await expect(
        mutateCollection(key, readNotebookNotes, (items) => replaceNote(items, note('a'), draft))
      ).rejects.toBeInstanceOf(NoteConflict);
    }
    expect(readNotebookNotes(key).find((n) => n.id === 'a')?.content).toBe('v2');
  });

  it('does not overwrite unreadable saved notes', async () => {
    localStorage.setItem('test:broken', '{bad');
    await expect(mutateCollection('test:broken', readNotebookNotes, () => [])).rejects.toThrow();
    expect(localStorage.getItem('test:broken')).toBe('{bad');
  });

  it('N01: clears readError once corrupt storage is repaired and reloaded, without wiping unresolved conflictError', async () => {
    const key = 'test:n01-recovery';
    localStorage.setItem(key, '{corrupt');
    const { result } = renderHook(() => useLocalCollection(key, readNotebookNotes));

    expect(result.current.items).toEqual([]);
    expect(result.current.readError).toContain('无法读取本机数据');

    // Repair storage and trigger storage event -> readError clears automatically
    localStorage.setItem(key, JSON.stringify([note('n1', 'v1')]));
    act(() => {
      window.dispatchEvent(new StorageEvent('storage', { key }));
    });
    expect(result.current.readError).toBe('');
    expect(result.current.items).toHaveLength(1);

    // Simulate another tab updating n1 to v2, then this tab attempts stale edit from v1 -> conflictError
    localStorage.setItem(key, JSON.stringify([note('n1', 'v2')]));
    let ok = true;
    await act(async () => {
      ok = await result.current.mutate((items) =>
        replaceNote(items, note('n1', 'v1'), note('n1', 'draft'))
      );
    });
    expect(ok).toBe(false);
    expect(result.current.conflictError).toContain('其他页面已更改此笔记');

    // A background storage event reload MUST NOT silently clear the unresolved conflictError
    act(() => {
      window.dispatchEvent(new StorageEvent('storage', { key }));
    });
    expect(result.current.conflictError).toContain('其他页面已更改此笔记');

    // Explicit clearErrors clears conflictError cleanly
    act(() => {
      result.current.clearErrors();
    });
    expect(result.current.conflictError).toBe('');
    expect(result.current.error).toBe('');
  });

  it('N03: synchronously isolates items on the very first render when switching to an account with corrupt or empty storage', () => {
    const keyA = 'ks:notebook-notes:live:user-a:space1:sess1';
    const keyB = 'ks:notebook-notes:live:user-b:space1:sess1';
    localStorage.setItem(keyA, JSON.stringify([note('secret-a', 'Account A Secret')]));
    localStorage.setItem(keyB, '{corrupt-b');

    const seenDuringRender: Array<{ key: string; ids: string[]; readError: string }> = [];
    const { result, rerender } = renderHook(
      ({ activeKey }: { activeKey: string }) => {
        const handle = useLocalCollection(activeKey, readNotebookNotes);
        seenDuringRender.push({
          key: activeKey,
          ids: handle.items.map((i) => i.id),
          readError: handle.readError,
        });
        return handle;
      },
      { initialProps: { activeKey: keyA } }
    );

    expect(result.current.items.map((i) => i.id)).toEqual(['secret-a']);

    // Switch immediately to keyB (corrupt) -> MUST NEVER render Account A's note even for 1 render!
    rerender({ activeKey: keyB });
    const rendersForB = seenDuringRender.filter((r) => r.key === keyB);
    expect(rendersForB.length).toBeGreaterThan(0);
    for (const r of rendersForB) {
      expect(r.ids).toEqual([]);
      expect(r.readError).toContain('无法读取本机数据');
    }
    // Account B's corrupt raw value was not overwritten
    expect(localStorage.getItem(keyB)).toBe('{corrupt-b');
  });

  it('N04: cancels an in-flight Web Lock write across an A -> B -> A key switch without touching localStorage or state', async () => {
    const keyA = 'ks:notebook-notes:live:user-a:space1:sess1';
    const keyB = 'ks:notebook-notes:live:user-b:space1:sess1';
    localStorage.setItem(keyA, JSON.stringify([note('a-initial', 'clean-a')]));
    localStorage.setItem(keyB, JSON.stringify([note('b-initial', 'clean-b')]));

    let releaseLock!: () => void;
    const lockGate = new Promise<void>((resolve) => {
      releaseLock = resolve;
    });
    const fakeLocks = {
      request: vi.fn(async (_name: string, cb: () => unknown) => {
        await lockGate;
        return cb();
      }),
    };
    const origLocks = navigator.locks;
    Object.defineProperty(navigator, 'locks', {
      value: fakeLocks,
      configurable: true,
    });

    try {
      const { result, rerender } = renderHook(
        ({ activeKey }: { activeKey: string }) => useLocalCollection(activeKey, readNotebookNotes),
        { initialProps: { activeKey: keyA } }
      );

      // Start a slow write on A that blocks inside navigator.locks.request
      let staleWritePromise!: Promise<boolean>;
      act(() => {
        staleWritePromise = result.current.mutate((items) => [note('stale-a', 'from-gen-0'), ...items]);
      });

      // Switch A -> B -> A before the lock resolves!
      rerender({ activeKey: keyB });
      expect(result.current.items.map((n) => n.id)).toEqual(['b-initial']);
      rerender({ activeKey: keyA });
      expect(result.current.items.map((n) => n.id)).toEqual(['a-initial']);

      // Release the blocked lock -> stale gen-0 callback MUST abort before setItem & before setState!
      let staleOk = true;
      await act(async () => {
        releaseLock();
        staleOk = await staleWritePromise;
      });
      expect(staleOk).toBe(false);
      expect(readNotebookNotes(keyA).map((n) => n.id)).toEqual(['a-initial']);
      expect(readNotebookNotes(keyB).map((n) => n.id)).toEqual(['b-initial']);
      expect(result.current.items.map((n) => n.id)).toEqual(['a-initial']);
      expect(result.current.error).toBe('');

      // Direct unit check on mutateCollection shouldCommit guard
      await expect(
        mutateCollection(keyA, readNotebookNotes, () => [], { shouldCommit: () => false })
      ).rejects.toBeInstanceOf(StaleCollectionMutation);
    } finally {
      Object.defineProperty(navigator, 'locks', {
        value: origLocks,
        configurable: true,
      });
    }
  });
});
