import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { api, setUnauthorizedHandler } from './api';
import type { AccountView, LogEntry, User } from './types';

export type ConnectionState = 'connecting' | 'online' | 'offline';

export interface Toast {
  id: number;
  message: string;
  tone: 'info' | 'success' | 'error';
}

interface StoreValue {
  user: User | null;
  setUser: (user: User | null) => void;
  accounts: AccountView[];
  selectedId: string | null;
  selected: AccountView | null;
  select: (id: string | null) => void;
  loadingAccounts: boolean;
  connection: ConnectionState;
  logs: Record<string, LogEntry[]>;
  pushLog: (accountId: string, entry: LogEntry) => void;
  clearLogs: (accountId: string) => void;
  refreshAccounts: () => Promise<void>;
  applyAccount: (account: AccountView) => void;
  removeAccount: (id: string) => void;
  toasts: Toast[];
  toast: (message: string, tone?: Toast['tone']) => void;
  dismissToast: (id: number) => void;
  logout: () => Promise<void>;
}

const StoreContext = createContext<StoreValue | null>(null);

const MAX_LOG_LINES = 500;
const SELECTED_KEY = 'midzett.selectedAccount';

interface SocketMessage {
  type?: string;
  accountId?: string;
  status?: AccountView['status'];
  detail?: string;
  data?: Partial<AccountView>;
  entry?: LogEntry;
  accounts?: AccountView[];
  captcha?: AccountView['captcha'];
  ts?: number;
}

export function StoreProvider({ initialUser, children }: { initialUser: User | null; children: ReactNode }) {
  const [user, setUser] = useState<User | null>(initialUser);
  const [accounts, setAccounts] = useState<AccountView[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(() => localStorage.getItem(SELECTED_KEY));
  const [loggedIn, setLoggedIn] = useState<boolean>(Boolean(initialUser));
  const [loadingAccounts, setLoadingAccounts] = useState(Boolean(initialUser));
  const [connection, setConnection] = useState<ConnectionState>('offline');
  const [logs, setLogs] = useState<Record<string, LogEntry[]>>({});
  const [toasts, setToasts] = useState<Toast[]>([]);
  const toastSeq = useRef(0);
  const socketRef = useRef<WebSocket | null>(null);
  const retryRef = useRef(0);
  const reconnectTimer = useRef<number | null>(null);
  const heartbeatRef = useRef<number | null>(null);
  const closedByUs = useRef(false);

  const toast = useCallback((message: string, tone: Toast['tone'] = 'info') => {
    const id = ++toastSeq.current;
    setToasts((current) => [...current.slice(-3), { id, message, tone }]);
    window.setTimeout(() => {
      setToasts((current) => current.filter((item) => item.id !== id));
    }, 4500);
  }, []);

  const dismissToast = useCallback((id: number) => {
    setToasts((current) => current.filter((item) => item.id !== id));
  }, []);

  const refreshAccounts = useCallback(async () => {
    try {
      const result = await api.listAccounts();
      setAccounts(result.accounts);
      setSelectedId((current) => {
        if (current && result.accounts.some((account) => account.id === current)) return current;
        return result.accounts[0]?.id ?? null;
      });
    } catch (error: any) {
      if (error?.status !== 401) toast(String(error?.message ?? error), 'error');
    } finally {
      setLoadingAccounts(false);
    }
  }, [toast]);

  const pushLog = useCallback((accountId: string, entry: LogEntry) => {
    setLogs((current) => {
      const existing = current[accountId] ?? [];
      const next = [...existing, entry];
      return { ...current, [accountId]: next.length > MAX_LOG_LINES ? next.slice(-MAX_LOG_LINES) : next };
    });
  }, []);

  const clearLogs = useCallback((accountId: string) => {
    setLogs((current) => ({ ...current, [accountId]: [] }));
  }, []);

  const applyAccount = useCallback((account: AccountView) => {
    setAccounts((current) => {
      const exists = current.some((item) => item.id === account.id);
      if (!exists) return [...current, account];
      return current.map((item) => (item.id === account.id ? { ...item, ...account } : item));
    });
  }, []);

  const removeAccount = useCallback(
    (id: string) => {
      setAccounts((current) => current.filter((item) => item.id !== id));
      setSelectedId((current) => (current === id ? null : current));
      setLogs((current) => {
        const next = { ...current };
        delete next[id];
        return next;
      });
    },
    [],
  );

  const logout = useCallback(async () => {
    try {
      await api.logout();
    } catch {
      /* ignore */
    }
    closedByUs.current = true;
    socketRef.current?.close();
    setUser(null);
    setLoggedIn(false);
    setAccounts([]);
    setLogs({});
  }, []);

  useEffect(() => {
    setUnauthorizedHandler(() => {
      setUser(null);
      setLoggedIn(false);
      setAccounts([]);
    });
  }, []);

  useEffect(() => {
    if (selectedId) localStorage.setItem(SELECTED_KEY, selectedId);
  }, [selectedId]);

  useEffect(() => {
    if (loggedIn) void refreshAccounts();
  }, [loggedIn, refreshAccounts]);

  /* --------------------------------------------------------------- socket */

  useEffect(() => {
    if (!loggedIn) return;
    let disposed = false;

    const connect = () => {
      if (disposed) return;
      const backend = new URL(import.meta.env.VITE_API_BASE_URL || window.location.origin);
      const protocol = backend.protocol === 'https:' ? 'wss:' : 'ws:';
      const socket = new WebSocket(`${protocol}//${backend.host}/ws`);
      socketRef.current = socket;
      setConnection('connecting');

      socket.onopen = () => {
        if (disposed) {
          socket.close();
          return;
        }
        retryRef.current = 0;
        setConnection('online');
        heartbeatRef.current = window.setInterval(() => {
          if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify({ type: 'ping' }));
        }, 25_000);
      };

      socket.onmessage = (event) => {
        let message: SocketMessage;
        try {
          message = JSON.parse(event.data as string) as SocketMessage;
        } catch {
          return;
        }

        if (message.type === 'hello' && Array.isArray(message.accounts)) {
          setAccounts(message.accounts);
          setSelectedId((current) => {
            if (current && message.accounts!.some((account) => account.id === current)) return current;
            return message.accounts![0]?.id ?? null;
          });
          return;
        }

        if (message.type === 'accounts' && Array.isArray(message.accounts)) {
          setAccounts(message.accounts);
          return;
        }

        if (!message.accountId) return;

        if (message.type === 'status' && message.status) {
          setAccounts((current) =>
            current.map((account) =>
              account.id === message.accountId
                ? {
                    ...account,
                    status: message.status!,
                    statusDetail: message.detail ?? account.statusDetail,
                    running: message.status !== 'stopped' && message.status !== 'error',
                  }
                : account,
            ),
          );
          if (message.status === 'error' && message.detail) {
            toast(`${message.detail}`, 'error');
          }
          if (message.status === 'captcha') {
            toast('Captcha detected — open the dashboard to solve it', 'error');
          }
          return;
        }

        if (message.type === 'stats' && message.data) {
          setAccounts((current) =>
            current.map((account) =>
              account.id === message.accountId ? { ...account, ...message.data } : account,
            ),
          );
          return;
        }

        if (message.type === 'captcha') {
          setAccounts((current) =>
            current.map((account) =>
              account.id === message.accountId ? { ...account, captcha: message.captcha ?? null } : account,
            ),
          );
          return;
        }

        if (message.type === 'log' && message.entry) {
          const entry = message.entry;
          setLogs((current) => {
            const existing = current[message.accountId!] ?? [];
            const next = [...existing, entry];
            return {
              ...current,
              [message.accountId!]: next.length > MAX_LOG_LINES ? next.slice(-MAX_LOG_LINES) : next,
            };
          });
        }
      };

      const scheduleReconnect = () => {
        if (disposed || closedByUs.current) return;
        setConnection('offline');
        if (heartbeatRef.current) window.clearInterval(heartbeatRef.current);
        const delay = Math.min(10_000, 800 * 2 ** Math.min(retryRef.current, 4));
        retryRef.current += 1;
        reconnectTimer.current = window.setTimeout(connect, delay);
      };

      socket.onclose = scheduleReconnect;
      socket.onerror = () => {
        try {
          socket.close();
        } catch {
          /* ignore */
        }
      };
    };

    closedByUs.current = false;
    connect();

    return () => {
      disposed = true;
      closedByUs.current = true;
      if (heartbeatRef.current) window.clearInterval(heartbeatRef.current);
      if (reconnectTimer.current) window.clearTimeout(reconnectTimer.current);
      try {
        socketRef.current?.close();
      } catch {
        /* ignore */
      }
      socketRef.current = null;
    };
  }, [loggedIn, toast]);

  const selected = useMemo(
    () => accounts.find((account) => account.id === selectedId) ?? null,
    [accounts, selectedId],
  );

  const value: StoreValue = {
    user,
    setUser,
    accounts,
    selectedId,
    selected,
    select: setSelectedId,
    loadingAccounts,
    connection,
    logs,
    pushLog,
    clearLogs,
    refreshAccounts,
    applyAccount,
    removeAccount,
    toasts,
    toast,
    dismissToast,
    logout,
  };

  return <StoreContext.Provider value={value}>{children}</StoreContext.Provider>;
}

export function useStore(): StoreValue {
  const store = useContext(StoreContext);
  if (!store) throw new Error('useStore must be used inside <StoreProvider>');
  return store;
}
