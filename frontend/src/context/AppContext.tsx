import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  type ApiMode,
  createFetchAdapter,
  createPlatformClient,
  resolveApiMode,
  resolveBaseUrl,
} from '../api/client';
import { isAbortError, PlatformApiError, toPlatformApiError } from '../api/errors';
import { type MockPersonaId, MockPlatformStore } from '../api/mockServer';
import { PlatformApi } from '../api/platformApi';
import type { CurrentActorResponse, Space, SpaceRole, UserSummary } from '../api/types';

export interface ActorLoadState {
  status: 'loading' | 'ready' | 'error';
  data: CurrentActorResponse | null;
  error: PlatformApiError | null;
}

export interface AppContextValue {
  mode: ApiMode;
  api: PlatformApi;
  persona: MockPersonaId;
  storageIdentity: string;
  setPersona: (persona: MockPersonaId) => void;
  liveBearerToken: string;
  setLiveBearerToken: (token: string) => void;
  actorState: ActorLoadState;
  refreshActor: () => Promise<void>;
  activeSpaceId: string | null;
  activeSpace: Space | null;
  selectSpace: (spaceId: string | null) => void;
  mockDirectoryUsers: UserSummary[];
  resetMockStore: () => void;
}

const AppContext = createContext<AppContextValue | null>(null);

export interface AppProviderProps {
  children: React.ReactNode;
  initialMode?: ApiMode;
  initialPersona?: MockPersonaId;
  mockStore?: MockPlatformStore;
  customFetch?: typeof globalThis.fetch;
}

export function canManageSpaceMembers(role: SpaceRole | undefined | null): boolean {
  return role === 'OWNER' || role === 'ADMIN';
}

export function canWriteSpaceContent(role: SpaceRole | undefined | null): boolean {
  return (
    role === 'OWNER' ||
    role === 'ADMIN' ||
    role === 'EDITOR' ||
    role === 'CONTRIBUTOR'
  );
}

export function canEditOrArchiveKnowledgeBase(role: SpaceRole | undefined | null): boolean {
  return role === 'OWNER' || role === 'ADMIN' || role === 'EDITOR';
}

export function AppProvider({
  children,
  initialMode,
  initialPersona = 'alice',
  mockStore: providedStore,
  customFetch,
}: AppProviderProps): React.ReactElement {
  const mode = initialMode ?? resolveApiMode();
  const [persona, setPersonaState] = useState<MockPersonaId>(initialPersona);
  const [liveBearerToken, setLiveBearerToken] = useState<string>(
    () => import.meta.env.VITE_API_BEARER_TOKEN ?? ''
  );
  const [activeSpaceId, setActiveSpaceId] = useState<string | null>(null);
  const [actorState, setActorState] = useState<ActorLoadState>({
    status: 'loading',
    data: null,
    error: null,
  });

  const store = useMemo(() => providedStore ?? new MockPlatformStore(), [providedStore]);
  const personaRef = useRef<MockPersonaId>(persona);
  personaRef.current = persona;

  const tokenRef = useRef<string>(liveBearerToken);
  tokenRef.current = liveBearerToken;

  const actorSeqRef = useRef(0);
  const actorAbortRef = useRef<AbortController | null>(null);

  const api = useMemo(() => {
    const mockFetch =
      customFetch ??
      store.createFetch({
        getPersona: () => personaRef.current,
      });
    const clientConfig = {
      mode,
      mockFetch: mode === 'mock' ? mockFetch : undefined,
      getLiveBearerToken: () => (tokenRef.current.trim() ? tokenRef.current.trim() : null),
    };
    const client = createPlatformClient(clientConfig);
    const rawFetch = createFetchAdapter(clientConfig);
    return new PlatformApi(client, {
      rawFetch,
      baseUrl: resolveBaseUrl(),
    });
  }, [mode, store, customFetch]);

  const loadActor = useCallback(async () => {
    actorAbortRef.current?.abort();
    const controller = new AbortController();
    actorAbortRef.current = controller;
    actorSeqRef.current += 1;
    const seq = actorSeqRef.current;

    setActorState((prev) => ({
      status: 'loading',
      data: prev.status === 'ready' ? prev.data : null,
      error: null,
    }));

    try {
      const actor = await api.getCurrentActor(controller.signal);
      if (controller.signal.aborted || seq !== actorSeqRef.current) {
        return;
      }
      setActorState({ status: 'ready', data: actor, error: null });
      setActiveSpaceId((prevId) => {
        const activeSpaces = actor.spaces.filter((s) => s.status === 'ACTIVE');
        if (prevId && activeSpaces.some((s) => s.id === prevId)) {
          return prevId;
        }
        if (
          actor.personalSpaceId &&
          activeSpaces.some((s) => s.id === actor.personalSpaceId)
        ) {
          return actor.personalSpaceId;
        }
        return activeSpaces[0]?.id || actor.personalSpaceId || actor.spaces[0]?.id || null;
      });
    } catch (err) {
      if (isAbortError(err) || controller.signal.aborted || seq !== actorSeqRef.current) {
        return;
      }
      const apiErr = toPlatformApiError(err);
      setActorState({ status: 'error', data: null, error: apiErr });
      if (apiErr.code === 'UNAUTHENTICATED') {
        setActiveSpaceId(null);
      }
    }
  }, [api]);

  useEffect(() => {
    void loadActor();
    return () => {
      actorAbortRef.current?.abort();
    };
  }, [loadActor]);

  const setPersona = useCallback(
    (nextPersona: MockPersonaId) => {
      personaRef.current = nextPersona;
      setPersonaState(nextPersona);
      // Immediately clear previous user's actor/space data to prevent stale leakage
      setActiveSpaceId(null);
      setActorState({ status: 'loading', data: null, error: null });
      void loadActor();
    },
    [loadActor]
  );

  const selectSpace = useCallback((spaceId: string | null) => {
    setActiveSpaceId(spaceId);
  }, []);

  const resetMockStore = useCallback(() => {
    if (mode === 'mock') {
      store.reset();
      void loadActor();
    }
  }, [mode, store, loadActor]);

  const activeSpace = useMemo(() => {
    if (!actorState.data || !activeSpaceId) {
      return null;
    }
    return actorState.data.spaces.find((s) => s.id === activeSpaceId) ?? null;
  }, [actorState.data, activeSpaceId]);

  const mockDirectoryUsers = useMemo(() => {
    return mode === 'mock' ? store.getDirectoryUsers() : [];
  }, [mode, store, actorState.data]);

  const userId = actorState.data?.user.id;
  const value: AppContextValue = useMemo(
    () => ({
      mode,
      api,
      persona,
      // Live users share a mock persona. Never adopt its unowned legacy notes.
      storageIdentity: mode === 'mock' ? persona : userId ? `live:${userId}` : '',
      setPersona,
      liveBearerToken,
      setLiveBearerToken,
      actorState,
      refreshActor: loadActor,
      activeSpaceId,
      activeSpace,
      selectSpace,
      mockDirectoryUsers,
      resetMockStore,
    }),
    [
      mode,
      api,
      userId,
      persona,
      setPersona,
      liveBearerToken,
      actorState,
      loadActor,
      activeSpaceId,
      activeSpace,
      selectSpace,
      mockDirectoryUsers,
      resetMockStore,
    ]
  );

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

export function useAppContext(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) {
    throw new Error('useAppContext must be used inside AppProvider.');
  }
  return ctx;
}
