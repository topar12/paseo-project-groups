import { useRpc, type AgentRef } from "@getpaseo/plugin/client";
import type { RpcInput, RpcOutput } from "@getpaseo/plugin";
import { useQuery } from "@tanstack/react-query";
import { useMemo, useRef, useState, type RefObject } from "react";
import { providerSubagentsRpc, type ProviderSubagent } from "../shared/rpc";

type Parents = RpcInput<typeof providerSubagentsRpc>["parents"];
type Answer = RpcOutput<typeof providerSubagentsRpc>;
/** The answer of every idle parent that needs no new question, also while it is on its way. */
type Asked = Map<string, Promise<Answer>>;

const EMPTY: readonly ProviderSubagent[] = [];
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

// Only poll live parents and those whose children are still working. For parents without an answer
// ask now and then: the daemon side decides when each of them gets another try.
function useProviderList(
  refs: readonly AgentRef[],
  live: boolean,
  shown: RefObject<readonly ProviderSubagent[]>,
  asked: Asked,
) {
  const call = useRpc(providerSubagentsRpc);
  const read = (some: Parents) => call({ parents: some, live });
  const parents = refs.map(({ hostId, id }) => ({ hostId, id }));
  const { data, isPending } = useQuery({
    queryKey: ["project-groups", "provider-subagents", live, parents],
    enabled: parents.length > 0,
    queryFn: () => live ? read(parents) : readIdle(parents, asked, read),
    refetchInterval: (query) => {
      if (live || query.state.data?.subagents.some((item) => item.status === "running")) return 4000;
      return query.state.data?.unread.length ? 10_000 : false;
    },
    retry: 1,
    // A cached answer for the same parents would bring back subagents that have finished since.
    gcTime: 0,
  });
  // An agent that starts or stops moves to the other list, and both lists ask again. Until they have
  // their answers, its subagents stay as they were.
  const kept = useMemo(
    () => shown.current.filter((item) =>
      parents.some((parent) => parent.id === item.parentAgentId && parent.hostId === item.hostId)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [JSON.stringify(parents)],
  );
  return data?.subagents ?? (isPending ? kept : EMPTY);
}

export function useProviderSubagents(groups: readonly { key: string; items: readonly AgentRef[] }[]) {
  /** What both lists showed last. */
  const shown = useRef(EMPTY);
  const [asked] = useState<Asked>(() => new Map());
  const running = groups.find((group) => group.key === "live")?.items ?? [];
  // Once they stop, they are asked again.
  for (const { id } of running) asked.delete(id);
  const live = useProviderList(running, true, shown, asked);
  const idle = useProviderList(groups.find((group) => group.key === "idle")?.items ?? [], false, shown, asked);
  const rows = useMemo(() => [...live, ...idle], [live, idle]);
  shown.current = rows;
  return rows;
}
