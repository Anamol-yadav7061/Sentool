import crypto from 'node:crypto';
import os from 'node:os';
import { db, getSqliteFileSize, getTableCount, logActivity, upsertLocalIndex } from './db.ts';
import {
  analyzePasswordEntropy,
  computeDigests,
  decodeJwtUnverified,
  extractIocs,
  parseIpv4Cidr,
} from './security.ts';

export const MAX_CONCURRENT_TASKS = 4;
export const MAX_QUEUED_TASKS = 50;
export const TASK_TIMEOUT_MS = 30_000;

interface QueuedExecution {
  taskId: string;
  tool: ToolRow;
  rawInput: Record<string, string>;
}

const waitingQueue: QueuedExecution[] = [];
const activeControllers = new Map<string, AbortController>();
const cancelledTasks = new Set<string>();

export interface ToolRow {
  id: string;
  name: string;
  category: string;
  version: string;
  description: string;
  status: string;
  runtime: string;
  is_favorite: number;
  platforms_json: string;
  permissions_json: string;
  execution_count: number;
  last_used_at: string | null;
  requires_network: number;
  doc_summary: string;
  input_schema_json: string;
}

export function mapToolRow(row: ToolRow) {
  return {
    id: row.id,
    name: row.name,
    category: row.category,
    version: row.version,
    description: row.description,
    status: row.status,
    runtime: row.runtime,
    isFavorite: Boolean(row.is_favorite),
    platforms: JSON.parse(row.platforms_json) as string[],
    permissions: JSON.parse(row.permissions_json) as string[],
    executionCount: row.execution_count,
    lastUsedAt: row.last_used_at,
    requiresNetwork: Boolean(row.requires_network),
    docSummary: row.doc_summary,
    inputSchema: JSON.parse(row.input_schema_json),
  };
}

export interface TaskRow {
  id: string;
  tool_id: string;
  tool_name: string;
  title: string;
  status: string;
  progress: number;
  mode: string;
  input_json: string;
  output_json: string | null;
  error_message: string | null;
  created_at: string;
  started_at: string | null;
  completed_at: string | null;
}

export function mapTaskRow(row: TaskRow) {
  return {
    id: row.id,
    toolId: row.tool_id,
    toolName: row.tool_name,
    title: row.title,
    status: row.status,
    progress: row.progress,
    mode: row.mode,
    input: JSON.parse(row.input_json) as Record<string, string>,
    output: row.output_json ? (JSON.parse(row.output_json) as Record<string, unknown>) : null,
    errorMessage: row.error_message,
    createdAt: row.created_at,
    startedAt: row.started_at,
    completedAt: row.completed_at,
  };
}

function scrubSensitiveInput(toolId: string, input: Record<string, string>): Record<string, string> {
  if (toolId === 'sec.password-entropy') {
    const len = (input.password || '').length;
    return { password: `[redacted · ${len} chars]` };
  }
  return input;
}

function computeJsonMetrics(value: unknown, depth = 1): { maxDepth: number; keyCount: number } {
  if (value === null || typeof value !== 'object') {
    return { maxDepth: depth, keyCount: 0 };
  }
  if (Array.isArray(value)) {
    let maxDepth = depth;
    let keyCount = 0;
    for (const item of value) {
      const m = computeJsonMetrics(item, depth + 1);
      if (m.maxDepth > maxDepth) maxDepth = m.maxDepth;
      keyCount += m.keyCount;
    }
    return { maxDepth, keyCount };
  }
  const entries = Object.entries(value as Record<string, unknown>);
  let maxDepth = depth;
  let keyCount = entries.length;
  for (const [, v] of entries) {
    const m = computeJsonMetrics(v, depth + 1);
    if (m.maxDepth > maxDepth) maxDepth = m.maxDepth;
    keyCount += m.keyCount;
  }
  return { maxDepth, keyCount };
}

function runToolSync(toolId: string, input: Record<string, string>): Record<string, unknown> {
  switch (toolId) {
    case 'core.hash-digest': {
      const text = String(input.text ?? '');
      if (!text.length) throw new Error('Input text is required.');
      return computeDigests(text);
    }
    case 'net.cidr-calc': {
      const cidr = String(input.cidr ?? '');
      if (!cidr.trim()) throw new Error('CIDR notation is required.');
      return parseIpv4Cidr(cidr);
    }
    case 'sec.jwt-inspector': {
      const token = String(input.token ?? '');
      if (!token.trim()) throw new Error('JWT token string is required.');
      return decodeJwtUnverified(token);
    }
    case 'sec.password-entropy': {
      const password = String(input.password ?? '');
      if (!password.length) throw new Error('Candidate password is required.');
      return analyzePasswordEntropy(password);
    }
    case 'forensics.ioc-extractor': {
      const text = String(input.text ?? '');
      if (!text.trim()) throw new Error('Artifact or log text is required.');
      return extractIocs(text);
    }
    case 'dev.codec-transform': {
      const op = String(input.operation || 'b64-encode');
      const text = String(input.text ?? '');
      if (!text.length) throw new Error('Input payload is required.');
      let result = '';
      if (op === 'b64-encode') result = Buffer.from(text, 'utf8').toString('base64');
      else if (op === 'b64-decode') result = Buffer.from(text.trim(), 'base64').toString('utf8');
      else if (op === 'hex-encode') result = Buffer.from(text, 'utf8').toString('hex');
      else if (op === 'hex-decode') {
        const clean = text.replace(/\s+/g, '');
        if (!/^[0-9a-fA-F]*$/.test(clean) || clean.length % 2 !== 0) {
          throw new Error('Input is not valid even-length hexadecimal.');
        }
        result = Buffer.from(clean, 'hex').toString('utf8');
      } else if (op === 'url-encode') result = encodeURIComponent(text);
      else if (op === 'url-decode') result = decodeURIComponent(text);
      else throw new Error(`Unsupported codec operation: ${op}`);
      return { operation: op, inputLength: text.length, outputLength: result.length, result };
    }
    case 'dev.json-validator': {
      const raw = String(input.json ?? '');
      if (!raw.trim()) throw new Error('JSON payload is required.');
      const parsed = JSON.parse(raw);
      const metrics = computeJsonMetrics(parsed);
      return {
        valid: true,
        type: Array.isArray(parsed) ? 'array' : typeof parsed,
        topLevelKeys:
          parsed && typeof parsed === 'object' && !Array.isArray(parsed)
            ? Object.keys(parsed).length
            : 0,
        totalKeys: metrics.keyCount,
        maxDepth: metrics.maxDepth,
        byteLength: Buffer.byteLength(raw, 'utf8'),
        formatted: JSON.stringify(parsed, null, 2),
      };
    }
    case 'sys.env-snapshot': {
      const mem = process.memoryUsage();
      return {
        label: String(input.label || 'Baseline Environment Check'),
        capturedAt: new Date().toISOString(),
        nodeVersion: process.version,
        platform: process.platform,
        arch: process.arch,
        cpuCount: os.cpus().length,
        uptimeSeconds: Math.round(process.uptime()),
        memoryRssMb: Math.round((mem.rss / (1024 * 1024)) * 10) / 10,
        heapUsedMb: Math.round((mem.heapUsed / (1024 * 1024)) * 10) / 10,
        sqliteSizeBytes: getSqliteFileSize(),
        sqliteTables: getTableCount(),
      };
    }
    default:
      throw new Error('This tool requires a native or external adapter not available in this environment.');
  }
}

function abortableDelay(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) {
      reject(signal.reason instanceof Error ? signal.reason : new Error('Task aborted.'));
      return;
    }
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(signal.reason instanceof Error ? signal.reason : new Error('Task aborted.'));
    };
    signal.addEventListener('abort', onAbort, { once: true });
  });
}

function executeQueuedItem(item: QueuedExecution): void {
  const { taskId, tool, rawInput } = item;
  if (cancelledTasks.has(taskId)) {
    cancelledTasks.delete(taskId);
    return;
  }

  const controller = new AbortController();
  activeControllers.set(taskId, controller);
  const timeoutTimer = setTimeout(() => {
    controller.abort(new Error(`Task exceeded ${Math.round(TASK_TIMEOUT_MS / 1000)}s execution limit.`));
  }, TASK_TIMEOUT_MS);

  void (async () => {
    try {
      await abortableDelay(60, controller.signal);
      if (cancelledTasks.has(taskId) || controller.signal.aborted) return;

      const startedAt = new Date().toISOString();
      db.prepare(`UPDATE tasks SET status = 'running', progress = 45, started_at = ? WHERE id = ?`).run(
        startedAt,
        taskId
      );

      await abortableDelay(120, controller.signal);
      if (cancelledTasks.has(taskId) || controller.signal.aborted) return;

      const output = runToolSync(tool.id, rawInput);
      const completedAt = new Date().toISOString();
      db.prepare(
        `UPDATE tasks SET status = 'completed', progress = 100, output_json = ?, completed_at = ? WHERE id = ?`
      ).run(JSON.stringify(output), completedAt, taskId);
      logActivity('info', 'task', `Completed task: ${tool.name}`, `Task ${taskId} finished successfully.`, tool.id);
      upsertLocalIndex(
        `task:${taskId}`,
        'activity',
        taskId,
        `${tool.name} (${taskId})`,
        `Completed local execution for ${tool.name}`,
        `${tool.category},task,completed`
      );
    } catch (err) {
      if (cancelledTasks.has(taskId)) {
        cancelledTasks.delete(taskId);
        return;
      }
      const completedAt = new Date().toISOString();
      const message = err instanceof Error ? err.message : 'Unexpected task execution error.';
      db.prepare(
        `UPDATE tasks SET status = 'failed', progress = 100, error_message = ?, completed_at = ? WHERE id = ?`
      ).run(message, completedAt, taskId);
      logActivity('error', 'task', `Task failed: ${tool.name}`, message, tool.id);
    } finally {
      clearTimeout(timeoutTimer);
      activeControllers.delete(taskId);
      pumpQueue();
    }
  })();
}

function pumpQueue(): void {
  while (activeControllers.size < MAX_CONCURRENT_TASKS && waitingQueue.length > 0) {
    const next = waitingQueue.shift();
    if (!next) break;
    if (cancelledTasks.has(next.taskId)) {
      cancelledTasks.delete(next.taskId);
      continue;
    }
    executeQueuedItem(next);
  }
}

export function getJobQueueMetrics() {
  const rowCounts = db
    .prepare(
      `SELECT
        SUM(CASE WHEN status = 'queued' THEN 1 ELSE 0 END) AS queued_db,
        SUM(CASE WHEN status = 'running' THEN 1 ELSE 0 END) AS running_db,
        SUM(CASE WHEN status = 'completed' THEN 1 ELSE 0 END) AS completed_db,
        SUM(CASE WHEN status = 'failed' THEN 1 ELSE 0 END) AS failed_db,
        SUM(CASE WHEN status = 'cancelled' THEN 1 ELSE 0 END) AS cancelled_db
       FROM tasks`
    )
    .get() as {
    queued_db: number | null;
    running_db: number | null;
    completed_db: number | null;
    failed_db: number | null;
    cancelled_db: number | null;
  };

  return {
    maxConcurrent: MAX_CONCURRENT_TASKS,
    maxQueued: MAX_QUEUED_TASKS,
    taskTimeoutMs: TASK_TIMEOUT_MS,
    activeWorkers: activeControllers.size,
    waitingInQueue: waitingQueue.length,
    activeTaskIds: Array.from(activeControllers.keys()),
    totals: {
      queued: rowCounts.queued_db ?? 0,
      running: rowCounts.running_db ?? 0,
      completed: rowCounts.completed_db ?? 0,
      failed: rowCounts.failed_db ?? 0,
      cancelled: rowCounts.cancelled_db ?? 0,
    },
  };
}

export function enqueueToolTask(tool: ToolRow, rawInput: Record<string, string>) {
  if (tool.status !== 'ready') {
    throw new Error(
      `${tool.name} is currently unavailable (${tool.status}). It requires the ${tool.runtime} adapter.`
    );
  }

  const activeDbCount = (
    db.prepare(`SELECT COUNT(*) AS cnt FROM tasks WHERE status IN ('queued', 'running')`).get() as { cnt: number }
  ).cnt;
  if (waitingQueue.length >= MAX_QUEUED_TASKS || activeDbCount >= MAX_QUEUED_TASKS + MAX_CONCURRENT_TASKS) {
    throw new Error(
      `Background task queue limit (${MAX_QUEUED_TASKS}) reached. Cancel pending tasks or wait for completion.`
    );
  }

  const taskId = `tsk-${crypto.randomUUID().slice(0, 8)}`;
  const createdAt = new Date().toISOString();
  const safeInput = scrubSensitiveInput(tool.id, rawInput);
  const title = `${tool.name} run`;

  db.prepare(
    `INSERT INTO tasks
      (id, tool_id, tool_name, title, status, progress, mode, input_json, output_json, error_message, created_at, started_at, completed_at)
     VALUES (?, ?, ?, ?, 'queued', 10, ?, ?, NULL, NULL, ?, NULL, NULL)`
  ).run(taskId, tool.id, tool.name, title, tool.runtime, JSON.stringify(safeInput), createdAt);

  db.prepare(
    `UPDATE tools SET execution_count = execution_count + 1, last_used_at = ? WHERE id = ?`
  ).run(createdAt, tool.id);

  logActivity('info', 'task', `Queued task: ${tool.name}`, `Task ${taskId} submitted via ${tool.runtime}.`, tool.id);

  waitingQueue.push({ taskId, tool, rawInput });
  pumpQueue();

  const row = db.prepare(`SELECT * FROM tasks WHERE id = ?`).get(taskId) as unknown as TaskRow;
  return mapTaskRow(row);
}

export function cancelTask(taskId: string) {
  const existing = db.prepare(`SELECT * FROM tasks WHERE id = ?`).get(taskId) as unknown as TaskRow | undefined;
  if (!existing) return null;
  if (existing.status === 'completed' || existing.status === 'failed' || existing.status === 'cancelled') {
    return mapTaskRow(existing);
  }
  cancelledTasks.add(taskId);
  const idx = waitingQueue.findIndex((q) => q.taskId === taskId);
  if (idx !== -1) {
    waitingQueue.splice(idx, 1);
  }
  const controller = activeControllers.get(taskId);
  if (controller) {
    controller.abort(new Error('Cancelled by operator.'));
    activeControllers.delete(taskId);
  }
  const completedAt = new Date().toISOString();
  db.prepare(`UPDATE tasks SET status = 'cancelled', completed_at = ? WHERE id = ?`).run(completedAt, taskId);
  logActivity('warning', 'task', `Cancelled task: ${existing.tool_name}`, `Task ${taskId} cancelled by user.`, existing.tool_id);
  const updated = db.prepare(`SELECT * FROM tasks WHERE id = ?`).get(taskId) as unknown as TaskRow;
  return mapTaskRow(updated);
}
