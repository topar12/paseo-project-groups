import { getPaseoClient, useRpc, type AgentRef } from "@getpaseo/plugin/client";
import type { RpcInput, RpcOutput } from "@getpaseo/plugin";
import { useQueries } from "@tanstack/react-query";
import { useMemo, useRef, useState } from "react";
import { providerSubagentsRpc, type ProviderSubagent } from "../shared/rpc";
import { createSubagentReader, subagentRow, type SubagentSource } from "../shared/subagent-reader";

type Parents = RpcInput<typeof providerSubagentsRpc>["parents"];
/** `otherHost`: Paseo opens a subagent's own panel only on the plugin's host. */
export type SidebarSubagent = ProviderSubagent & { otherHost?: true };
type Answer = Omit<RpcOutput<typeof providerSubagentsRpc>, "hostId" | "subagents"> & { subagents: SidebarSubagent[] };
/** The answer of every idle parent that needs no new question, also while it is on its way. */
type Asked = Map<string, Promise<Answer>>;

/** One request: the agents of one host, at work or idle. */
interface ParentList {
  hostId: string;
  live: boolean;
  parents: Parents;
}

const EMPTY: readonly SidebarSubagent[] = [];
const NOTHING: Promise<Answer> = Promise.resolve({ subagents: [], unread: [] });

/** Asks only for the parents that are new here, have subagents at work or gave no answer yet. */
async function readIdle(parents: Parents, asked: Asked, read: (parents: Parents) => Promise<Answer>): Promise<Answer> {
  const fresh = parents.filter(({ id }) => !asked.has(id));
  if (fresh.length) {
    const answer = read(fresh);
    for (const { id } of fresh) asked.set(id, answer);
    const settle = (again: (id: string) => boolean) => {
      for (const { id } of fresh) {
        if (asked.get(id) !== answer) continue; // It has started since.
        if (again(id)) asked.delete(id);
        else asked.set(id, NOTHING);
      }
    };
    answer.then(({ subagents, unread }) => {
      const open = new Set([...unread, ...subagents.map((item) => item.parentAgentId)]);
      settle((id) => open.has(id));
    }, () => settle(() => true));
  }
  const answers = await Promise.all(parents.map(async ({ id }) => {
    const { subagents, unread } = await asked.get(id)!;
    return { subagents: subagents.filter((item) => item.parentAgentId === id), unread: unread.filter((item) => item === id) };
  }));
  return { subagents: answers.flatMap((item) => item.subagents), unread: answers.flatMap((item) => item.unread) };
}

const readParents = createSubagentReader();

/** Added to agent handles in Paseo 0.23. */
type SubagentHandle = { providerSubagents?: { list(): ReturnType<SubagentSource["list"]> } };

/** The plugin's daemon answers only for its own host. The app is connected to the others. */
async function readThroughApp(hostId: string, parents: Parents, live: boolean): Promise<Answer> {
  // Throws while the host is offline: the query keeps its rows and asks again.
  const client = getPaseoClient(hostId);
  const handle = (id: string) => client.agents.ref(id) as SubagentHandle;
  if (!parents.length || !handle(parents[0]!.id).providerSubagents) return NOTHING;
  const { running, unread } = await readParents(parents.map(({ id }) => id), live, {
    key: client,
    list: (id) => handle(id).providerSubagents!.list(),
    lost: () => {
      try {
        return getPaseoClient(hostId) !== client;
      } catch {
        return true;
      }
    },
  });
  return { subagents: running.map((child) => ({ ...subagentRow(hostId, child), otherHost: true })), unread };
}

function parentLists(groups: readonly { key: string; items: readonly AgentRef[] }[]): ParentList[] {
  return ["live", "idle"].flatMap((key) => {
    const hosts = new Map<string, ParentList>();
    for (const { hostId, id } of groups.find((group) => group.key === key)?.items ?? []) {
      const list = hosts.get(hostId) ?? { hostId, live: key === "live", parents: [] };
      hosts.set(hostId, list);
      list.parents.push({ hostId, id });
    }
    return [...hosts.values()];
  });
}

export function useProviderSubagents(groups: readonly { key: string; items: readonly AgentRef[] }[]) {
  const call = useRpc(providerSubagentsRpc);
  /** The host of the daemon behind `call`, once it has answered. */
  const own = useMemo<{ hostId?: string }>(() => ({}), [call]);
  /** What the sidebar showed last. */
  const shown = useRef(EMPTY);
  const [asked] = useState<Asked>(() => new Map());
  const lists = useMemo(() => parentLists(groups), [groups]);
  // Once they stop, they are asked again.
  for (const { live, parents } of lists) if (live) for (const { id } of parents) asked.delete(id);

  async function read({ hostId, live }: ParentList, parents: Parents): Promise<Answer> {
    if (!own.hostId || own.hostId === hostId) {
      const answer = await call({ parents, live });
      own.hostId ??= answer.hostId ?? undefined;
      if (!own.hostId || own.hostId === hostId) return answer;
    }
    return readThroughApp(hostId, parents, live);
  }

  // Each host has its own requests, so a slow one holds up only its own subagents.
  const rows = useQueries({
    queries: lists.map((list) => ({
      queryKey: ["project-groups", "provider-subagents", list.live, list.parents],
      queryFn: () => list.live ? read(list, list.parents) : readIdle(list.parents, asked, (some) => read(list, some)),
      // Only poll live parents and those whose children are still working. For parents without an answer
      // ask now and then: the reader decides when each of them gets another try.
      refetchInterval: (query: { state: { status: string; data?: Answer } }) => {
        const { status, data } = query.state;
        if (list.live || data?.subagents.some((item) => item.status === "running")) return 4000;
        return status === "error" || data?.unread.length ? 10_000 : false;
      },
      retry: 1,
      // A cached answer for the same parents would bring back subagents that have finished since.
      gcTime: 0,
    })),
    combine: (results) => results.flatMap(({ data, isPending }, index) => {
      if (data) return data.subagents;
      if (!isPending) return EMPTY;
      // An agent that starts or stops moves to the other list, and both lists ask again. Until they
      // have their answers, its subagents stay as they were.
      const { hostId, parents } = lists[index]!;
      return shown.current.filter((item) => item.hostId === hostId && parents.some(({ id }) => id === item.parentAgentId));
    }),
  });
  shown.current = rows;
  return rows;
}
