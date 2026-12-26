import { useRpc, type AgentRef } from "@getpaseo/plugin/client";
import { useQuery } from "@tanstack/react-query";
import { useMemo, useRef, type RefObject } from "react";
import { providerSubagentsRpc, type ProviderSubagent } from "../shared/rpc";

const EMPTY: readonly ProviderSubagent[] = [];

// Only poll live parents and those whose children are still working. An idle
// group is fetched once when its membership changes, including after a turn.
function useProviderList(
  refs: readonly AgentRef[],
  live: boolean,
  shown: RefObject<readonly ProviderSubagent[]>,
) {
  const read = useRpc(providerSubagentsRpc);
  const parents = refs.map(({ hostId, id }) => ({ hostId, id }));
  const { data, isPending } = useQuery({
    queryKey: ["project-groups", "provider-subagents", live, parents],
    enabled: parents.length > 0,
    queryFn: () => read({ parents }),
    refetchInterval: (query) => live || query.state.data?.subagents.some((item) => item.status === "running")
      ? 4000 : false,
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
  const live = useProviderList(groups.find((group) => group.key === "live")?.items ?? [], true, shown);
  const idle = useProviderList(groups.find((group) => group.key === "idle")?.items ?? [], false, shown);
  const rows = useMemo(() => [...live, ...idle], [live, idle]);
  shown.current = rows;
  return rows;
}
