import { connectionLost, type DaemonCall, type LocalDaemon } from "./daemon";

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

type List = NonNullable<LocalDaemon["listProviderSubagents"]>;
type Child = Awaited<ReturnType<List>>["subagents"][number];

interface Parent {
  running: Child[];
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
  const known = new WeakMap<LocalDaemon, Map<string, Parent>>();

  /** The running subagents, and the ids of the parents without an answer so far. */
  return async function read(ids: readonly string[], live: boolean, daemon: LocalDaemon, call: DaemonCall, list: List) {
    const parents = known.get(daemon) ?? new Map<string, Parent>();
    known.set(daemon, parents);
    const unread: string[] = [];
    const queue = [...ids];
    const askUntil = Date.now() + ASK_MS;

    async function send(id: string, parent: Parent) {
      let sent = false;
      try {
        const { subagents } = await call(() => {
          sent = true;
          return list(id);
        });
        parent.running = subagents.filter((child) => child.status === "running" && child.parentAgentId === id);
        parent.failures = 0;
      } catch (error) {
        // Without a connection nobody answers. That says nothing about this parent.
        if (!sent || connectionLost(daemon, error)) throw error;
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
