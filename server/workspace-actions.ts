import type { RpcInput, RpcOutput } from "@getpaseo/plugin";
import type { labelCatalogRpc, markWorkspaceRpc, providerSubagentsRpc, ProviderSubagent } from "../shared/rpc";
import type { DaemonConnection } from "./daemon";

export function createWorkspaceActions(connection: DaemonConnection) {
  return {
    subagents({ parents }: RpcInput<typeof providerSubagentsRpc>): Promise<RpcOutput<typeof providerSubagentsRpc>> {
      return connection.run(async (daemon, call) => {
        const hostId = daemon.getLastServerInfoMessage()?.serverId;
        const list = daemon.listProviderSubagents?.bind(daemon);
        if (!hostId || !list) return { subagents: [] };
        const ids = [...new Set(parents.filter((ref) => ref.hostId === hostId).map((ref) => ref.id))];
        const subagents: ProviderSubagent[] = [];
        // Bound concurrent daemon reads when a large sidebar first mounts.
        for (let start = 0; start < ids.length; start += 6) {
          const results = await Promise.allSettled(ids.slice(start, start + 6).map((id) => call(() => list(id))));
          for (const [offset, result] of results.entries()) {
            if (result.status === "rejected") continue; // A parent can close between listing and reading.
            for (const child of result.value.subagents) {
              if (child.status !== "running" || child.parentAgentId !== ids[start + offset]) continue;
              subagents.push({
                hostId, parentAgentId: child.parentAgentId, parentSubagentId: child.parentSubagentId ?? null,
                id: child.id, title: child.title, status: child.status,
              });
            }
          }
        }
        return { subagents };
      });
    },

    labels({ hostId }: RpcInput<typeof labelCatalogRpc>): Promise<RpcOutput<typeof labelCatalogRpc>> {
      return connection.run(async (daemon, call) => {
        if (daemon.getLastServerInfoMessage()?.serverId !== hostId) return { labels: null };
        const { labels } = await call(() => daemon.listWorkspaceLabels());
        return { labels: labels.map(({ name, color }) => ({ name, color })) };
      });
    },

    mark({ hostId, workspaceId, read }: RpcInput<typeof markWorkspaceRpc>): Promise<RpcOutput<typeof markWorkspaceRpc>> {
      return connection.run(async (daemon, call) => {
        if (daemon.getLastServerInfoMessage()?.serverId !== hostId) return { done: false };
        await call(() => read ? daemon.clearWorkspaceAttention(workspaceId) : daemon.markWorkspaceUnread(workspaceId));
        return { done: true };
      });
    },
  };
}
