import { useRpc, type AgentRef } from "@getpaseo/plugin/client";
import { useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import { providerSubagentsRpc, type ProviderSubagent } from "../shared/rpc";

const EMPTY: readonly ProviderSubagent[] = [];

// Only poll live parents and those whose children are still working. An idle
// group is fetched once when its membership changes, including after a turn.
function useProviderList(refs: readonly AgentRef[], live: boolean) {
  const read = useRpc(providerSubagentsRpc);
  const parents = refs.map(({ hostId, id }) => ({ hostId, id }));
  const { data } = useQuery({
    queryKey: ["project-groups", "provider-subagents", live, parents],
    enabled: parents.length > 0,
    queryFn: () => read({ parents }),
    refetchInterval: (query) => live || query.state.data?.subagents.some((item) => item.status === "running")
      ? 4000 : false,
    retry: 1,
  });
  return data?.subagents ?? EMPTY;
}

export function useProviderSubagents(groups: readonly { key: string; items: readonly AgentRef[] }[]) {
  const live = useProviderList(groups.find((group) => group.key === "live")?.items ?? [], true);
  const idle = useProviderList(groups.find((group) => group.key === "idle")?.items ?? [], false);
  return useMemo(() => [...live, ...idle], [live, idle]);
}
