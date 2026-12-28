import type { ProviderSubagent } from "./rpc";

/** A provider's subagent as Paseo lists it. Not every version and provider fills every field. */
export type ListedSubagent = Pick<ProviderSubagent, "id" | "parentAgentId" | "title" | "status"> & {
  parentSubagentId?: string | null;
  provider?: string;
  description?: string | null;
  model?: string | null;
  thinkingOptionId?: string | null;
  subtitle?: string | null;
};

/** The daemon that answers. Its identity stands for one connection. */
export interface SubagentSource {
  key: object;
  list(parentAgentId: string): Promise<{ subagents: readonly ListedSubagent[] }>;
  /** Whether an error means that nobody answers at all. That says nothing about one parent. */
  lost(error: unknown): boolean;
}

/** The longest wait for one parent. Paseo can start a whole provider process to answer for one. */
const PARENT_MS = 3_000;
/** For this long the next parents are asked. The rest is left for the next read. */
const ASK_MS = 8_000;
/** What a read needs at most, with ten seconds to connect. */
export const READ_MS = 10_000 + ASK_MS + PARENT_MS;
/** A slow or failed parent is left alone for this long, an idle one twice as long after every further failure. */
const REST_MS = 15_000;
const MAX_REST_MS = 10 * 60_000;
/** Parents waited for at the same time when a large sidebar first mounts. */
const READERS = 6;

interface Parent {
  running: ListedSubagent[];
  /** On its way. An answer after `waitUntil` is used by the next read. */
  request?: Promise<void>;
  waitUntil: number;
  settledAt: number;
  failures: number;
}

function restMs({ waitUntil, settledAt, failures }: Parent, live: boolean): number {
  if (!failures) return settledAt > waitUntil ? REST_MS : 0;
  // An agent at work may have been repaired since, and its subagents matter now.
  return live ? REST_MS : Math.min(REST_MS * 2 ** (failures - 1), MAX_REST_MS);
}

function atMost(request: Promise<void>, ms: number): Promise<void> {
  let timer: ReturnType<typeof setTimeout>;
  const limit = new Promise<void>((resolve) => { timer = setTimeout(resolve, ms); });
  return Promise.race([request, limit]).finally(() => clearTimeout(timer));
}

/** Reads every parent on its own: a slow or broken one costs neither the others nor the connection. */
export function createSubagentReader() {
  // A new connection can be a new daemon, so what is known of the parents goes with the old one.
  const known = new WeakMap<object, Map<string, Parent>>();

  /** The running subagents, and the ids of the parents without an answer so far. */
  return async function read(ids: readonly string[], live: boolean, { key, list, lost }: SubagentSource) {
    const parents = known.get(key) ?? new Map<string, Parent>();
    known.set(key, parents);
    const unread: string[] = [];
    const queue = [...ids];
    const askUntil = Date.now() + ASK_MS;

    async function send(id: string, parent: Parent) {
      try {
        const { subagents } = await list(id);
        parent.running = subagents.filter((child) => child.status === "running" && child.parentAgentId === id);
        parent.failures = 0;
      } catch (error) {
        if (lost(error)) throw error;
        parent.running = [];
        parent.failures++;
      } finally {
        parent.settledAt = Date.now();
        parent.request = undefined;
      }
    }

    async function ask(id: string) {
      const parent = parents.get(id) ?? { running: [], waitUntil: 0, settledAt: 0, failures: 0 };
      parents.set(id, parent);
      const now = Date.now();
      if (!parent.request && now >= parent.settledAt + restMs(parent, live)) {
        if (now >= askUntil) return void unread.push(id);
        parent.waitUntil = now + PARENT_MS;
        parent.request = send(id, parent);
        parent.request.catch(() => {}); // It can end when nobody waits any more.
      }
      if (parent.request && now < parent.waitUntil) await atMost(parent.request, parent.waitUntil - now);
      if (parent.request || parent.failures) unread.push(id);
    }

    await Promise.all(Array.from({ length: READERS }, async () => {
      for (let id = queue.shift(); id !== undefined; id = queue.shift()) await ask(id);
    }));
    return { running: ids.flatMap((id) => parents.get(id)?.running ?? []), unread };
  };
}

/** The first line of a task, which can be a whole prompt. The sidebar has no room for more. */
function firstLine(task: string | null | undefined): string | undefined {
  return task?.split("\n").map((line) => line.trim()).find(Boolean)?.slice(0, 200);
}

/** What the sidebar shows of a subagent. */
export function subagentRow(hostId: string, child: ListedSubagent): ProviderSubagent {
  const item: ProviderSubagent = {
    hostId, parentAgentId: child.parentAgentId, parentSubagentId: child.parentSubagentId ?? null,
    id: child.id, title: child.title, status: child.status,
  };
  if (child.model) item.model = child.model;
  if (child.thinkingOptionId) item.thinkingOptionId = child.thinkingOptionId;
  if (child.subtitle) item.subtitle = child.subtitle;
  const task = firstLine(child.description);
  if (task) item.description = task;
  // omp has no subtitle and writes "scout · model (provider)" in the title.
  const split = child.provider === "omp" && !item.subtitle ? child.title?.lastIndexOf(" · ") ?? -1 : -1;
  if (split > 0) {
    item.title = child.title!.slice(0, split);
    item.subtitle = child.title!.slice(split + 3);
  }
  return item;
}
