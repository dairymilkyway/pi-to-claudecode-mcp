import { randomBytes, randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import { setTimeout as delay } from 'node:timers/promises';
import { launchTerminal } from './terminal.mjs';

const HOST = '127.0.0.1';
const MAX_REPORT = 3000;
const MAX_HISTORY = 50;
const STARTUP_MS = 180_000;
const HEARTBEAT_MS = 15_000;
const COLLECTION_CHECK_MS = 200;

async function readJson(request) {
  const chunks = [];
  let bytes = 0;
  for await (const chunk of request) {
    bytes += chunk.length;
    if (bytes > 24_000) throw new Error('Request too large');
    chunks.push(chunk);
  }
  const result = JSON.parse(Buffer.concat(chunks).toString('utf8'));
  if (!result || typeof result !== 'object' || Array.isArray(result)) throw new Error('Expected an object');
  return result;
}

export class Bridge {
  #tasks = new Map();
  #terminal;
  #active;
  #server;
  #endpoint;
  #sweep;

  constructor({ cwd, launch = launchTerminal, now = Date.now }) {
    this.cwd = cwd;
    this.launch = launch;
    this.now = now;
    this.#server = createServer({ requestTimeout: 5000 }, (req, res) => void this.#handle(req, res));
  }

  async start() {
    await new Promise((resolve, reject) => {
      this.#server.once('error', reject);
      this.#server.listen(0, HOST, resolve);
    });
    this.#endpoint = `http://${HOST}:${this.#server.address().port}/poll`;
    this.#sweep = setInterval(() => this.#expire(), 1000).unref();
  }

  close() {
    clearInterval(this.#sweep);
    this.#server.close();
    this.#server.closeAllConnections();
  }

  delegate(brief, { newWindow = false } = {}) {
    this.#expire();
    if (this.#active) throw new Error(`Pi already has task ${this.#active.id}. Check its status before delegating again.`);
    if (newWindow) this.#terminal = undefined;
    const openingWindow = !this.#terminal;
    const task = { id: randomUUID(), status: 'queued', brief };
    this.#tasks.set(task.id, task);
    this.#active = task;
    if (this.#tasks.size > MAX_HISTORY) this.#tasks.delete(this.#tasks.keys().next().value);
    if (openingWindow) {
      const terminal = { token: randomBytes(32).toString('hex'), launched: this.now(), title: `Pi Companion ${randomUUID().slice(0, 8)}` };
      this.#terminal = terminal;
      const fail = (message) => {
        if (this.#terminal === terminal && terminal.seen === undefined) this.#disconnect('failed', message);
      };
      try {
        this.launch({ cwd: this.cwd, endpoint: this.#endpoint, token: terminal.token, title: terminal.title }, fail);
      } catch (error) {
        fail(error.message);
      }
    }
    return { ...this.status(task.id), window: openingWindow ? 'new' : 'reused', windowTitle: this.#terminal?.title ?? null };
  }

  status(id, includeReport = false) {
    this.#expire();
    if (!id) return {
      workspace: this.cwd,
      terminal: !this.#terminal ? 'closed' : this.#terminal.seen === undefined ? 'starting' : this.#terminal.activity,
      activeTaskId: this.#active?.id ?? null,
      windowTitle: this.#terminal?.title ?? null,
    };
    const task = this.#tasks.get(id);
    if (!task) throw new Error('Unknown task ID in this Claude MCP connection.');
    return { taskId: id, status: task.status, ...(task.reason && { reason: task.reason }),
      ...(includeReport && task.report && { report: task.report }) };
  }

  async collect(id, { waitMs, signal }) {
    const deadline = performance.now() + waitMs;
    let snapshot = this.status(id, true);
    while (snapshot.status === 'queued' || snapshot.status === 'running') {
      const remaining = deadline - performance.now();
      if (remaining <= 0) break;
      await delay(Math.min(remaining, COLLECTION_CHECK_MS), undefined, { signal });
      snapshot = this.status(id, true);
    }
    return snapshot;
  }

  #finish(status, reason, report) {
    if (!this.#active) return;
    Object.assign(this.#active, { status, reason, report });
    delete this.#active.brief;
    this.#active = undefined;
  }

  #disconnect(status, reason) {
    this.#terminal = undefined;
    this.#finish(status, reason);
  }

  #expire() {
    const terminal = this.#terminal;
    if (!terminal) return;
    if (terminal.seen === undefined && this.now() - terminal.launched >= STARTUP_MS) {
      this.#disconnect('failed', 'Pi did not connect. Check its PowerShell window for PATH, sign-in, project trust, or extension errors.');
    } else if (terminal.seen !== undefined && this.now() - terminal.seen >= HEARTBEAT_MS) {
      this.#disconnect('interrupted', 'Lost the Pi connection. Check the visible terminal and any partial edits before retrying.');
    }
  }

  async #handle(req, res) {
    const reply = (status, result) => {
      res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify(result));
    };
    this.#expire();
    const terminal = this.#terminal;
    if (req.method !== 'POST' || req.url !== '/poll' || req.headers.origin ||
        !terminal || req.headers.authorization !== `Bearer ${terminal.token}`) return reply(403, {});
    try {
      const body = await readJson(req);
      if (this.#terminal !== terminal) return reply(403, {});
      terminal.seen = this.now();
      terminal.activity = body.ready === true ? 'idle' : 'busy';
      const task = this.#active;
      if (body.result?.id && task?.id === body.result.id && task.status === 'running') {
        const { status, report } = body.result;
        if (['completed', 'failed', 'interrupted'].includes(status) && typeof report === 'string') {
          this.#finish(status, undefined, report.slice(0, MAX_REPORT));
        }
      }
      if (body.closed === true) {
        this.#disconnect('interrupted', 'Pi closed or switched sessions. Check for partial edits if it was working.');
        return reply(200, {});
      }
      if (this.#active && body.activeId === this.#active.id) this.#active.acknowledged = true;
      if (this.#active && !this.#active.acknowledged && body.ready === true) {
        this.#active.status = 'running';
        return reply(200, { task: { id: this.#active.id, brief: this.#active.brief } });
      }
      return reply(200, {});
    } catch {
      if (!res.destroyed) reply(400, {});
    }
  }
}
