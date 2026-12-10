import { isAbortError, PlatformApiError, toPlatformApiError } from './errors';
import type { PlatformApi } from './platformApi';
import type {
  ExecutionMode,
  Task,
  TaskErrorSummary,
  TaskResultProjection,
  TaskSseEventFrame,
  TaskStatus,
} from './types';

export type TaskSseEventType = TaskSseEventFrame['event'];

const KNOWN_EVENT_TYPES: readonly TaskSseEventType[] = [
  'task.snapshot',
  'task.status',
  'task.progress',
  'task.completed',
  'task.failed',
];

const STATUS_RANK: Record<TaskStatus, number> = {
  QUEUED: 0,
  DISPATCHED: 1,
  RUNNING: 2,
  SUCCEEDED: 3,
  FAILED: 3,
};

export function isTerminalStatus(status: TaskStatus): boolean {
  return status === 'SUCCEEDED' || status === 'FAILED';
}

/** Parses the monotonic numeric sequence out of a durable event id such as `evt_0004`. */
export function parseEventSeq(eventId: string | null | undefined): number | null {
  if (!eventId) {
    return null;
  }
  const match = /^evt_(\d+)$/.exec(eventId.trim());
  if (!match) {
    return null;
  }
  const seq = Number(match[1]);
  return Number.isSafeInteger(seq) ? seq : null;
}

export interface RawSseFrame {
  id: string | null;
  event: string;
  data: string;
}

/** Incremental text/event-stream parser (handles CRLF, comments, multi-line data, split chunks). */
export class SseParser {
  private buffer = '';
  private id: string | null = null;
  private event = '';
  private dataLines: string[] = [];

  push(chunk: string): RawSseFrame[] {
    this.buffer += chunk;
    const frames: RawSseFrame[] = [];
    let newlineIndex = this.nextLineBreak();
    while (newlineIndex !== null) {
      const line = this.buffer.slice(0, newlineIndex.index);
      this.buffer = this.buffer.slice(newlineIndex.index + newlineIndex.length);
      const frame = this.consumeLine(line);
      if (frame) {
        frames.push(frame);
      }
      newlineIndex = this.nextLineBreak();
    }
    return frames;
  }

  private nextLineBreak(): { index: number; length: number } | null {
    for (let i = 0; i < this.buffer.length; i += 1) {
      const ch = this.buffer[i];
      if (ch === '\n') {
        return { index: i, length: 1 };
      }
      if (ch === '\r') {
        if (i + 1 >= this.buffer.length) {
          return null; // wait for a possible LF of a CRLF pair
        }
        return { index: i, length: this.buffer[i + 1] === '\n' ? 2 : 1 };
      }
    }
    return null;
  }

  private consumeLine(line: string): RawSseFrame | null {
    if (line === '') {
      const hasData = this.dataLines.length > 0;
      const frame: RawSseFrame = {
        id: this.id,
        event: this.event || 'message',
        data: this.dataLines.join('\n'),
      };
      this.id = null;
      this.event = '';
      this.dataLines = [];
      return hasData ? frame : null;
    }
    if (line.startsWith(':')) {
      return null;
    }
    const colon = line.indexOf(':');
    const field = colon === -1 ? line : line.slice(0, colon);
    let value = colon === -1 ? '' : line.slice(colon + 1);
    if (value.startsWith(' ')) {
      value = value.slice(1);
    }
    if (field === 'id') {
      this.id = value;
    } else if (field === 'event') {
      this.event = value;
    } else if (field === 'data') {
      this.dataLines.push(value);
    }
    return null;
  }
}

export interface TaskTimelineEntry {
  key: string;
  eventId: string | null;
  type: TaskSseEventType | 'task.recovered';
  label: string;
  status: TaskStatus | null;
  message: string | null;
  occurredAt: string;
}

export interface TaskViewState {
  taskId: string;
  status: TaskStatus;
  executionMode: ExecutionMode;
  result: TaskResultProjection | null;
  error: TaskErrorSummary | null;
  /** Last accepted SSE frame id, used for Last-Event-ID resume. */
  lastEventId: string | null;
  /** Highest accepted monotonic event sequence (0 when none). */
  lastEventSeq: number;
  /** Server-provided progress message; percent is intentionally never tracked. */
  progressMessage: string | null;
  timeline: TaskTimelineEntry[];
  updatedAt: string | null;
}

export function createTaskViewState(task: Task): TaskViewState {
  return {
    taskId: task.id,
    status: task.status,
    executionMode: task.executionMode,
    result: task.result,
    error: task.error,
    lastEventId: null,
    lastEventSeq: 0,
    progressMessage: null,
    timeline: [],
    updatedAt: task.updatedAt,
  };
}

/**
 * Merges a server GET /tasks/{id} snapshot. Terminal states are never downgraded and
 * a snapshot older than what was already confirmed (lower status rank) is ignored.
 */
export function applyTaskSnapshot(state: TaskViewState, task: Task): TaskViewState {
  if (task.id !== state.taskId) {
    return state;
  }
  if (isTerminalStatus(state.status)) {
    return state;
  }
  if (STATUS_RANK[task.status] < STATUS_RANK[state.status]) {
    return state;
  }
  const changed = task.status !== state.status;
  const timeline = changed
    ? [
        ...state.timeline,
        {
          key: `recovered-${state.timeline.length}-${task.status}`,
          eventId: null,
          type: 'task.recovered' as const,
          label: '已从服务端快照恢复状态',
          status: task.status,
          message: null,
          occurredAt: task.updatedAt,
        },
      ]
    : state.timeline;
  return {
    ...state,
    status: task.status,
    executionMode: task.executionMode,
    result: task.result ?? state.result,
    error: task.error ?? state.error,
    timeline,
    updatedAt: task.updatedAt,
  };
}

const EVENT_LABELS: Record<TaskSseEventType, string> = {
  'task.snapshot': '服务端快照',
  'task.status': '状态变更',
  'task.progress': '处理中',
  'task.completed': '任务完成',
  'task.failed': '任务失败',
};

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

/** Narrows a raw parsed SSE frame into a typed contract frame, or null when malformed. */
export function toTaskSseFrame(raw: RawSseFrame): TaskSseEventFrame | null {
  if (!KNOWN_EVENT_TYPES.includes(raw.event as TaskSseEventType) || !raw.id) {
    return null;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw.data);
  } catch {
    return null;
  }
  const data = asRecord(parsed);
  if (!data || typeof data.taskId !== 'string') {
    return null;
  }
  return { id: raw.id, event: raw.event as TaskSseEventType, data } as unknown as TaskSseEventFrame;
}

/**
 * Applies one frame with the monotonic + terminal guards:
 *  - frames of another task are ignored,
 *  - frames whose sequence is not greater than the last accepted one are ignored (replay/dup),
 *  - once SUCCEEDED/FAILED, nothing can change the status again (old events never regress it),
 *  - status never moves to a lower rank.
 */
export function applyTaskFrame(state: TaskViewState, frame: TaskSseEventFrame): TaskViewState {
  const data = frame.data as unknown as Record<string, unknown>;
  if (data.taskId !== state.taskId) {
    return state;
  }
  const seq = parseEventSeq(frame.id);
  const isSnapshot = frame.event === 'task.snapshot';
  if (seq !== null && !isSnapshot && seq <= state.lastEventSeq) {
    return state;
  }
  if (isTerminalStatus(state.status)) {
    return state;
  }

  const occurredAt = typeof data.occurredAt === 'string' ? data.occurredAt : '';
  let next: TaskViewState = { ...state };
  let message: string | null = null;
  let entryStatus: TaskStatus | null = null;

  if (isSnapshot) {
    const snapshotSeq = Math.max(seq ?? 0, parseEventSeq(data.latestEventId as string | null) ?? 0);
    if (snapshotSeq < state.lastEventSeq) {
      return state;
    }
    const status = data.status as TaskStatus;
    if (STATUS_RANK[status] === undefined || STATUS_RANK[status] < STATUS_RANK[state.status]) {
      return state;
    }
    next = {
      ...next,
      status,
      executionMode: (data.executionMode as ExecutionMode) ?? state.executionMode,
      result: (data.result as TaskResultProjection | null) ?? state.result,
      error: (data.error as TaskErrorSummary | null) ?? state.error,
      lastEventSeq: snapshotSeq,
    };
    entryStatus = status;
  } else if (frame.event === 'task.status') {
    const status = data.status as TaskStatus;
    if (STATUS_RANK[status] === undefined || STATUS_RANK[status] < STATUS_RANK[state.status]) {
      return state;
    }
    next = {
      ...next,
      status,
      executionMode: (data.executionMode as ExecutionMode) ?? state.executionMode,
    };
    entryStatus = status;
  } else if (frame.event === 'task.progress') {
    message = typeof data.message === 'string' ? data.message : null;
    next = { ...next, progressMessage: message };
  } else if (frame.event === 'task.completed') {
    next = {
      ...next,
      status: 'SUCCEEDED',
      result: (data.result as TaskResultProjection) ?? state.result,
      error: null,
    };
    entryStatus = 'SUCCEEDED';
  } else if (frame.event === 'task.failed') {
    next = {
      ...next,
      status: 'FAILED',
      error: (data.error as TaskErrorSummary) ?? state.error,
    };
    entryStatus = 'FAILED';
    message = (data.error as TaskErrorSummary | undefined)?.message ?? null;
  }

  if (seq !== null) {
    if (isSnapshot) {
      const latestId = typeof data.latestEventId === 'string' ? data.latestEventId : null;
      const latestSeq = parseEventSeq(latestId);
      if (latestSeq !== null && latestSeq >= seq && latestId) {
        next.lastEventSeq = Math.max(next.lastEventSeq, latestSeq);
        next.lastEventId = latestId;
      } else {
        next.lastEventSeq = Math.max(next.lastEventSeq, seq);
        next.lastEventId = frame.id;
      }
    } else {
      next.lastEventSeq = Math.max(next.lastEventSeq, seq);
      next.lastEventId = frame.id;
    }
  }
  next.updatedAt = occurredAt || state.updatedAt;
  next.timeline = [
    ...state.timeline,
    {
      key: `${frame.id}-${state.timeline.length}`,
      eventId: frame.id,
      type: frame.event,
      label: EVENT_LABELS[frame.event],
      status: entryStatus,
      message,
      occurredAt,
    },
  ];
  return next;
}

export type TaskStreamConnection = 'connecting' | 'live' | 'reconnecting' | 'closed' | 'error';

export interface RunTaskEventStreamOptions {
  api: PlatformApi;
  initial: TaskViewState;
  signal: AbortSignal;
  onState: (state: TaskViewState) => void;
  onConnection?: (connection: TaskStreamConnection, error?: PlatformApiError) => void;
  maxReconnects?: number;
  backoffMs?: (attempt: number) => number;
}

function waitMs(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal.aborted || ms <= 0) {
      resolve();
      return;
    }
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      resolve();
    };
    signal.addEventListener('abort', onAbort, { once: true });
  });
}

/**
 * Subscribes to a task's SSE stream, resuming with Last-Event-ID after a disconnect and
 * recovering from a server snapshot (GET /tasks/{id}) before every reconnect.
 * Resolves when the task reaches a terminal state, the signal aborts, or retries run out.
 */
export async function runTaskEventStream(options: RunTaskEventStreamOptions): Promise<TaskViewState> {
  const { api, signal, onState, onConnection } = options;
  const maxReconnects = options.maxReconnects ?? 5;
  const backoff = options.backoffMs ?? ((attempt: number) => Math.min(250 * 2 ** attempt, 4000));
  let state = options.initial;
  let attempt = 0;

  const publish = (next: TaskViewState) => {
    if (next !== state) {
      state = next;
      if (!signal.aborted) {
        onState(state);
      }
    }
  };

  while (!signal.aborted && !isTerminalStatus(state.status)) {
    onConnection?.(attempt === 0 ? 'connecting' : 'reconnecting');
    const seqBeforeStream = state.lastEventSeq;
    try {
      const response = await api.openTaskEventStream(state.taskId, {
        lastEventId: state.lastEventId,
        afterSeq: state.lastEventSeq > 0 ? state.lastEventSeq : null,
        signal,
      });
      if (signal.aborted) {
        break;
      }
      onConnection?.('live');
      const body = response.body;
      if (!body) {
        throw new Error('SSE response has no body');
      }
      const reader = body.getReader();
      const abortReader = () => {
        void reader.cancel().catch(() => undefined);
      };
      signal.addEventListener('abort', abortReader, { once: true });
      const decoder = new TextDecoder();
      const parser = new SseParser();
      try {
        for (;;) {
          const { done, value } = await reader.read();
          if (done) {
            break;
          }
          for (const raw of parser.push(decoder.decode(value, { stream: true }))) {
            const frame = toTaskSseFrame(raw);
            if (frame) {
              publish(applyTaskFrame(state, frame));
            }
          }
          if (isTerminalStatus(state.status)) {
            break;
          }
        }
      } finally {
        signal.removeEventListener('abort', abortReader);
        void reader.cancel().catch(() => undefined);
      }
    } catch (err) {
      if (isAbortError(err) || signal.aborted) {
        break;
      }
      const apiErr = toPlatformApiError(err, 503);
      // Authorization/permanent failures are not retried.
      if (apiErr.status >= 400 && apiErr.status < 500 && apiErr.status !== 429) {
        onConnection?.('error', apiErr);
        return state;
      }
    }

    if (signal.aborted || isTerminalStatus(state.status)) {
      break;
    }

    // Disconnected without terminal state: recover from the server snapshot, then resume.
    if (state.lastEventSeq > seqBeforeStream) {
      attempt = 0;
    } else {
      attempt += 1;
    }
    if (attempt > maxReconnects) {
      onConnection?.(
        'error',
        new PlatformApiError(503, {
          code: 'DEPENDENCY_UNAVAILABLE',
          message: '事件流多次重连失败，已停止自动重试；当前状态以服务端最近一次确认为准。',
          requestId: 'client-sse',
          details: [],
        })
      );
      return state;
    }
    onConnection?.('reconnecting');
    await waitMs(backoff(attempt), signal);
    if (signal.aborted) {
      break;
    }
    try {
      const task = await api.getTask(state.taskId, signal);
      if (!signal.aborted) {
        publish(applyTaskSnapshot(state, task));
      }
    } catch (err) {
      if (isAbortError(err) || signal.aborted) {
        break;
      }
      const apiErr = toPlatformApiError(err, 503);
      if (apiErr.status >= 400 && apiErr.status < 500 && apiErr.status !== 429) {
        onConnection?.('error', apiErr);
        return state;
      }
    }
  }

  if (!signal.aborted) {
    onConnection?.('closed');
  }
  return state;
}

export interface LoadTerminalTaskTimelineOptions {
  api: PlatformApi;
  initial: TaskViewState;
  signal: AbortSignal;
}

function toTimelineEntry(frame: TaskSseEventFrame, index: number): TaskTimelineEntry {
  const data = frame.data as unknown as Record<string, unknown>;
  const occurredAt = typeof data.occurredAt === 'string' ? data.occurredAt : '';
  let status: TaskStatus | null = null;
  let message: string | null = null;

  if (frame.event === 'task.snapshot' || frame.event === 'task.status') {
    const rawStatus = data.status as TaskStatus;
    if (STATUS_RANK[rawStatus] !== undefined) {
      status = rawStatus;
    }
  } else if (frame.event === 'task.progress') {
    message = typeof data.message === 'string' ? data.message : null;
  } else if (frame.event === 'task.completed') {
    status = 'SUCCEEDED';
  } else if (frame.event === 'task.failed') {
    status = 'FAILED';
    message = (data.error as TaskErrorSummary | undefined)?.message ?? null;
  }

  return {
    key: `${frame.id}-${index}`,
    eventId: frame.id,
    type: frame.event,
    label: EVENT_LABELS[frame.event],
    status,
    message,
    occurredAt,
  };
}

/**
 * Replays persisted lifecycle events for an already-terminal task via SSE (`afterSeq=0`).
 * Never mutates or downgrades the confirmed terminal status, result, or error snapshot.
 */
export async function loadTerminalTaskTimeline(
  options: LoadTerminalTaskTimelineOptions
): Promise<TaskViewState> {
  const { api, initial, signal } = options;
  if (signal.aborted) {
    return initial;
  }

  const response = await api.openTaskEventStream(initial.taskId, {
    afterSeq: 0,
    signal,
  });
  if (signal.aborted) {
    return initial;
  }
  const body = response.body;
  if (!body) {
    return initial;
  }

  const reader = body.getReader();
  const abortReader = () => {
    void reader.cancel().catch(() => undefined);
  };
  signal.addEventListener('abort', abortReader, { once: true });

  const decoder = new TextDecoder();
  const parser = new SseParser();
  const timeline: TaskTimelineEntry[] = [];
  const seenEventIds = new Set<string>();
  let lastEventId: string | null = initial.lastEventId;
  let lastEventSeq = initial.lastEventSeq;

  const consumeChunk = (chunk: string) => {
    for (const raw of parser.push(chunk)) {
      const frame = toTaskSseFrame(raw);
      if (!frame) {
        continue;
      }
      const data = frame.data as unknown as Record<string, unknown>;
      if (data.taskId !== initial.taskId) {
        continue;
      }
      if (seenEventIds.has(frame.id)) {
        continue;
      }
      seenEventIds.add(frame.id);
      timeline.push(toTimelineEntry(frame, timeline.length));
      const seq = parseEventSeq(frame.id);
      if (seq !== null && seq >= lastEventSeq) {
        lastEventSeq = seq;
        lastEventId = frame.id;
      } else if (lastEventId === null) {
        lastEventId = frame.id;
      }
    }
  };

  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) {
        const tail = decoder.decode();
        if (tail) {
          consumeChunk(tail);
        }
        break;
      }
      consumeChunk(decoder.decode(value, { stream: true }));
    }
  } finally {
    signal.removeEventListener('abort', abortReader);
    void reader.cancel().catch(() => undefined);
  }

  if (timeline.length === 0) {
    return initial;
  }
  return {
    ...initial,
    timeline,
    lastEventId,
    lastEventSeq,
  };
}
