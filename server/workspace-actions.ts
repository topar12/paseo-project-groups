import type { RpcInput, RpcOutput } from "@getpaseo/plugin";
import type {
  labelCatalogRpc,
  markWorkspaceRpc,
  ModelCatalogEntry,
  modelCatalogRpc,
  providerSubagentsRpc,
  ProviderSubagent,
} from "../shared/rpc";
import { readCodexModels } from "./codex-models";
import { createSubagentReader, READ_MS, subagentRow } from "../shared/subagent-reader";
import { connectionLost, type DaemonConnection } from "./daemon";

function records(value: unknown): Record<string, unknown>[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item) => item !== null && typeof item === "object" && !Array.isArray(item));
}

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function modelLabel(item: Record<string, unknown>) {
  const id = text(item.id);
  const label = text(item.label);
  return id && label ? { id, label } : undefined;
}

function modelCatalog(entries: unknown): RpcOutput<typeof modelCatalogRpc> {
  const models: ModelCatalogEntry[] = [];
  let loading = false;
  for (const entry of records(entries)) {
    if (entry.enabled === false) continue;
    const provider = text(entry.provider);
    if (!provider) continue;
    const status = text(entry.status);
    if (status === "idle" || status === "loading") loading = true;
    for (const model of records(entry.models)) {
      const name = modelLabel(model);
      if (!name) continue;
      const item: ModelCatalogEntry = { provider, ...name };
      const aliases = Array.isArray(model.aliases) ? model.aliases.map(text).filter(Boolean) : [];
      if (aliases.length) item.aliases = aliases;
      const options = records(model.thinkingOptions).map(modelLabel).filter((option) => option !== undefined);
      if (options.length) item.thinkingOptions = options;
      models.push(item);
    }
  }
  return { models, loading };
}

export function createWorkspaceActions(connection: DaemonConnection, lookup = readCodexModels) {
  const readParents = createSubagentReader();
  return {
    subagents({ parents, live }: RpcInput<typeof providerSubagentsRpc>): Promise<RpcOutput<typeof providerSubagentsRpc>> {
      return connection.run(async (daemon, call) => {
        const hostId = daemon.getLastServerInfoMessage()?.serverId;
        const list = daemon.listProviderSubagents?.bind(daemon);
        if (!hostId || !list) return { hostId: hostId ?? null, subagents: [], unread: [] };
        const ids = [...new Set(parents.filter((ref) => ref.hostId === hostId).map((ref) => ref.id))];
        const subagents: ProviderSubagent[] = [];
        const codex: ProviderSubagent[] = [];
        /** Set once the connection takes no more requests: those parents were never asked. */
        let refused = false;
        const { running, unread } = await readParents(ids, live, {
          key: daemon,
          list: (id) => {
            let sent = false;
            return call(() => {
              sent = true;
              return list(id);
            }).finally(() => { if (!sent) refused = true; });
          },
          lost: (error) => refused || connectionLost(daemon, error),
        });
        for (const child of running) {
          const item = subagentRow(hostId, child);
          subagents.push(item);
          if (child.provider === "codex" && (!item.model || !item.thinkingOptionId)) codex.push(item);
        }
        if (codex.length) {
          const models = lookup(codex.map((worker) => worker.id));
          for (const worker of codex) {
            const info = models.get(worker.id);
            if (info?.model) worker.model ??= info.model;
            if (info?.thinkingOptionId) worker.thinkingOptionId ??= info.thinkingOptionId;
          }
        }
        return { hostId, subagents, unread };
      }, { timeoutMs: READ_MS });
    },

    labels({ hostId }: RpcInput<typeof labelCatalogRpc>): Promise<RpcOutput<typeof labelCatalogRpc>> {
      return connection.run(async (daemon, call) => {
        if (daemon.getLastServerInfoMessage()?.serverId !== hostId) return { labels: null };
        const { labels } = await call(() => daemon.listWorkspaceLabels());
        return { labels: labels.map(({ name, color }) => ({ name, color })) };
      });
    },

    models({ hostId }: RpcInput<typeof modelCatalogRpc>): Promise<RpcOutput<typeof modelCatalogRpc>> {
      return connection.run(async (daemon, call) => {
        if (daemon.getLastServerInfoMessage()?.serverId !== hostId || typeof daemon.getProvidersSnapshot !== "function") {
          return { models: null, loading: false };
        }
        const snapshot = daemon.getProvidersSnapshot.bind(daemon);
        const result = await call(() => snapshot());
        return modelCatalog(result?.entries);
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
