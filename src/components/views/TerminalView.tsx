import { useEffect, useRef, useState } from 'react';
import { Trash2, Download } from 'lucide-react';
import { sentoolApi } from '@/src/services/api';
import { readTerminalHistory, saveTerminalHistory } from '@/src/core/offlineStore';

interface Entry {
  id: number;
  command: string;
  output: string;
  level: 'normal' | 'error' | 'info';
  timestamp: string;
}

const SUGGESTIONS = [
  'sentool help',
  'sentool system info',
  'sentool network status',
  'sentool forensics verify',
  'sentool tools',
  'help',
  'status',
  'hash sentool',
  'cidr 192.168.1.0/24',
];

export function TerminalView() {
  const [entries, setEntries] = useState<Entry[]>([
    {
      id: 1,
      command: 'banner',
      output: 'SENTOOL Safe Engine Console — allowlisted local commands only (no arbitrary OS shell).\nType "help" to list supported commands.',
      level: 'info',
      timestamp: new Date().toISOString(),
    },
  ]);
  const [input, setInput] = useState('');
  const [running, setRunning] = useState(false);
  const [cmdHistory, setCmdHistory] = useState<string[]>(() => readTerminalHistory());
  const [histIdx, setHistIdx] = useState(-1);
  const endRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [entries]);

  const execute = async (raw: string) => {
    const command = raw.trim();
    if (!command) return;
    setRunning(true);
    setInput('');
    setHistIdx(-1);

    const nextHist = [command, ...cmdHistory.filter((c) => c !== command)].slice(0, 40);
    setCmdHistory(nextHist);
    saveTerminalHistory(nextHist);

    try {
      const res = await sentoolApi.terminalExec(command);
      if (res.output === '__CLEAR__') {
        setEntries([]);
      } else {
        setEntries((prev) => [
          ...prev,
          {
            id: Date.now(),
            command: res.command,
            output: res.output,
            level: res.level,
            timestamp: res.timestamp,
          },
        ]);
      }
    } catch (err) {
      setEntries((prev) => [
        ...prev,
        {
          id: Date.now(),
          command,
          output: err instanceof Error ? err.message : 'Unable to reach SENTOOL backend.',
          level: 'error',
          timestamp: new Date().toISOString(),
        },
      ]);
    } finally {
      setRunning(false);
      inputRef.current?.focus();
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (cmdHistory.length === 0) return;
      const next = Math.min(cmdHistory.length - 1, histIdx + 1);
      setHistIdx(next);
      setInput(cmdHistory[next]);
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      const next = histIdx - 1;
      if (next < 0) {
        setHistIdx(-1);
        setInput('');
      } else {
        setHistIdx(next);
        setInput(cmdHistory[next]);
      }
    }
  };

  const exportLog = () => {
    const text = entries.map((e) => `$ ${e.command}\n${e.output}\n`).join('\n');
    const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `sentool-console-${Date.now()}.txt`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-[#18181B] dark:text-[#F5F5F5]">
            Integrated Terminal
          </h1>
          <p className="text-sm text-[#71717A] dark:text-[#929292] mt-1">
            Sandboxed command console for SENTOOL engine queries, hashing, CIDR math, and JWT inspection.
          </p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={exportLog}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-[#E4E4E7] dark:border-[#292929] bg-[#FFFFFF] dark:bg-[#121212] text-xs font-medium hover:bg-[#F4F4F5] dark:hover:bg-[#171717] cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            Export
          </button>
          <button
            type="button"
            onClick={() => setEntries([])}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-[#E4E4E7] dark:border-[#292929] bg-[#FFFFFF] dark:bg-[#121212] text-xs font-medium hover:bg-[#F4F4F5] dark:hover:bg-[#171717] cursor-pointer"
          >
            <Trash2 className="w-3.5 h-3.5" />
            Clear
          </button>
        </div>
      </div>

      {/* Quick command chips */}
      <div className="flex flex-wrap items-center gap-1.5">
        {SUGGESTIONS.map((cmd) => (
          <button
            key={cmd}
            type="button"
            onClick={() => void execute(cmd)}
            className="px-2.5 py-1 rounded-md border border-[#E4E4E7] dark:border-[#202020] bg-[#FFFFFF] dark:bg-[#121212] text-xs font-mono text-[#71717A] dark:text-[#929292] hover:text-[#38BDF8] hover:border-[#38BDF8]/60 transition-colors cursor-pointer whitespace-nowrap"
          >
            {cmd}
          </button>
        ))}
      </div>

      {/* Console surface */}
      <div
        className="rounded-lg border border-[#292929] bg-[#080808] text-[#F5F5F5] flex flex-col h-[58vh] min-h-[360px] overflow-hidden"
        onClick={() => inputRef.current?.focus()}
      >
        <div className="flex-1 overflow-y-auto p-4 space-y-4 font-mono text-xs leading-relaxed">
          {entries.map((entry) => (
            <div key={entry.id} className="space-y-1">
              {entry.command !== 'banner' ? (
                <p className="text-[#38BDF8]">
                  sentool$ <span className="text-[#F5F5F5]">{entry.command}</span>
                </p>
              ) : null}
              <pre
                className={`whitespace-pre-wrap break-words ${
                  entry.level === 'error'
                    ? 'text-[#EF4444]'
                    : entry.level === 'info'
                      ? 'text-[#929292]'
                      : 'text-[#F5F5F5]'
                }`}
              >
                {entry.output}
              </pre>
            </div>
          ))}
          <div ref={endRef} />
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            void execute(input);
          }}
          className="flex items-center gap-2 px-4 py-3 border-t border-[#202020] bg-[#0D0D0D]"
        >
          <span className="font-mono text-xs text-[#38BDF8] shrink-0">sentool$</span>
          <input
            ref={inputRef}
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={handleKeyDown}
            disabled={running}
            autoComplete="off"
            placeholder="Type a command (try: help, status, cidr 10.0.0.0/24)"
            className="flex-1 bg-transparent font-mono text-xs text-[#F5F5F5] placeholder-[#929292] focus:outline-none"
          />
        </form>
      </div>
    </div>
  );
}
