import { useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../api';
import { useStore } from '../store';
import type { LogEntry } from '../types';
import { cx, formatClock } from '../format';
import { Button, Card, Empty, Icon, Spinner, TextInput } from '../components/ui';

const LEVELS = [
  { value: 'all', label: 'All' },
  { value: 'cmd', label: 'Commands' },
  { value: 'success', label: 'Success' },
  { value: 'info', label: 'Info' },
  { value: 'warn', label: 'Warnings' },
  { value: 'error', label: 'Errors' },
  { value: 'security', label: 'Security' },
];

export function Logs() {
  const { selected, logs, clearLogs, loadingAccounts } = useStore();
  const [history, setHistory] = useState<LogEntry[]>([]);
  const [level, setLevel] = useState('all');
  const [query, setQuery] = useState('');
  const [autoscroll, setAutoscroll] = useState(true);
  const [loading, setLoading] = useState(false);
  const [copied, setCopied] = useState(false);
  const bottomRef = useRef<HTMLDivElement>(null);
  const accountId = selected?.id ?? null;

  useEffect(() => {
    if (!accountId) return;
    let alive = true;
    setLoading(true);
    void api
      .getLogs(accountId, 400)
      .then((result) => {
        if (alive) setHistory(result.logs);
      })
      .catch(() => undefined)
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [accountId]);

  useEffect(() => {
    setHistory([]);
    setQuery('');
  }, [accountId]);

  const merged = useMemo(() => {
    const live = accountId ? logs[accountId] ?? [] : [];
    const map = new Map<string, LogEntry>();
    for (const entry of [...history, ...live]) {
      map.set(`${entry.ts}|${entry.level}|${entry.module}|${entry.message}`, entry);
    }
    return [...map.values()].sort((a, b) => a.ts - b.ts);
  }, [history, logs, accountId]);

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return merged.filter((entry) => {
      if (level !== 'all' && entry.level !== level) return false;
      if (!needle) return true;
      return `${entry.module} ${entry.message}`.toLowerCase().includes(needle);
    });
  }, [merged, level, query]);

  const counts = useMemo(() => {
    const out: Record<string, number> = {};
    for (const entry of merged) out[entry.level] = (out[entry.level] ?? 0) + 1;
    return out;
  }, [merged]);

  useEffect(() => {
    if (!autoscroll) return;
    bottomRef.current?.scrollIntoView({ block: 'end' });
  }, [filtered.length, autoscroll]);

  const copyAll = async () => {
    const text = filtered
      .map((entry) => `${new Date(entry.ts).toISOString()} [${entry.level.toUpperCase()}] ${entry.module}: ${entry.message}`)
      .join('\n');
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      /* clipboard unavailable */
    }
  };

  if (loadingAccounts) {
    return (
      <div className="page">
        <Spinner label="Loading accounts…" />
      </div>
    );
  }

  if (!selected) {
    return (
      <div className="page">
        <Card>
          <Empty icon="terminal" title="No account selected" hint="Select an account to view its log stream." />
        </Card>
      </div>
    );
  }

  return (
    <div className="page console-page">
      <header className="page-head">
        <div>
          <h1>Logs</h1>
          <p className="page-sub">
            {selected.name} · {filtered.length} of {merged.length} lines
          </p>
        </div>
        <div className="head-actions">
          <Button size="sm" icon={copied ? 'check' : 'copy'} onClick={() => void copyAll()}>
            {copied ? 'Copied' : 'Copy'}
          </Button>
          <Button size="sm" icon="trash" variant="ghost" onClick={() => {
            clearLogs(selected.id);
            setHistory([]);
          }}>
            Clear view
          </Button>
        </div>
      </header>

      <div className="console-toolbar">
        <div className="level-filters">
          {LEVELS.map((item) => (
            <button
              key={item.value}
              className={cx('level-chip', level === item.value && 'active', `level-${item.value}`)}
              onClick={() => setLevel(item.value)}
            >
              {item.label}
              {item.value !== 'all' && counts[item.value] ? (
                <span className="level-count">{counts[item.value]}</span>
              ) : null}
            </button>
          ))}
        </div>

        <div className="console-tools">
          <div className="search-box">
            <Icon name="search" size={15} />
            <TextInput value={query} onChange={setQuery} placeholder="Filter messages…" />
          </div>
          <button
            className={cx('toggle-pill', autoscroll && 'on')}
            onClick={() => setAutoscroll((value) => !value)}
            title="Follow new lines"
          >
            <span className="dot" />
            Follow
          </button>
          <Button
            size="sm"
            icon="refresh"
            variant="ghost"
            loading={loading}
            onClick={() => {
              if (!accountId) return;
              setLoading(true);
              void api
                .getLogs(accountId, 400)
                .then((result) => setHistory(result.logs))
                .catch(() => undefined)
                .finally(() => setLoading(false));
            }}
          >
            Reload
          </Button>
        </div>
      </div>

      <div className="console">
        {filtered.length ? (
          <div className="console-scroll">
            {filtered.map((entry, index) => (
              <div key={`${entry.ts}-${index}`} className={cx('console-line', `level-${entry.level}`)}>
                <span className="console-time mono">{formatClock(entry.ts)}</span>
                <span className={cx('console-level', `lv-${entry.level}`)}>{entry.level}</span>
                <span className="console-module">{entry.module}</span>
                <span className="console-message">{entry.message}</span>
              </div>
            ))}
            <div ref={bottomRef} />
          </div>
        ) : (
          <div className="console-empty">
            <Icon name="terminal" size={22} />
            <p>{merged.length ? 'No lines match this filter.' : 'No log lines yet — start the runner to see activity.'}</p>
          </div>
        )}
      </div>
    </div>
  );
}
