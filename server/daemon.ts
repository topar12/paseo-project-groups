/// <reference types="node" />
import type { ProviderSubagent } from "../shared/rpc";
import { randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import { connect } from "node:net";
import { pathToFileURL } from "node:url";

const TIMEOUT_MS = 10_000;

export interface DaemonIcon {
  mimeType: string;
  data: string;
}

/** The daemon's answer when it adds a folder as a project. */
export interface DaemonProjectAnswer {
  project: { projectId: string } | null;
  error: string | null;
  errorCode?: string | null;
}

/** Only the internal daemon operations that the plugin uses. */
export interface LocalDaemon {
  connect(): Promise<void>;
  close(): Promise<void>;
  getConnectionState?(): { status: string };
  getLastServerInfoMessage(): { serverId: string } | null;
  listProviderSubagents?(parentAgentId: string): Promise<{
    subagents: readonly (Omit<ProviderSubagent, "hostId" | "parentSubagentId" | "description" | "model" | "thinkingOptionId" | "subtitle"> & {
      parentSubagentId?: string | null;
      provider?: string;
      description?: string | null;
      model?: string | null;
      thinkingOptionId?: string | null;
      subtitle?: string | null;
    })[];
  }>;
  listProjects(): Promise<{ projects?: unknown }>;
  getProjectIcon(projectId: string): Promise<{ icon: DaemonIcon | null; error?: string | null }>;
  removeProject(projectId: string): Promise<{ removedWorkspaceIds?: readonly string[] }>;
  renameProject(projectId: string, customName: string | null): Promise<unknown>;
  /** Optional because older daemons lack them. */
  addProject?(cwd: string): Promise<DaemonProjectAnswer>;
  createProjectDirectory?(input: { parentPath: string; name: string }): Promise<DaemonProjectAnswer>;
  getDirectorySuggestions?(options: {
    query: string;
    includeDirectories?: boolean;
    includeFiles?: boolean;
    limit?: number;
  }): Promise<{ entries?: readonly { path: string; kind: string }[]; error?: string | null }>;
  listWorkspaceLabels(): Promise<{ labels: readonly { name: string; color: string }[] }>;
  clearWorkspaceAttention(workspaceId: string): Promise<void>;
  markWorkspaceUnread(workspaceId: string): Promise<void>;
}

type SocketConfig = { headers?: Record<string, string>; protocols?: string[] };

/** The Paseo host modules that the plugin loads at runtime. */
export interface HostModules {
  DaemonClient: new (config: {
    url: string;
    clientId: string;
    clientType: "cli";
    localCredential?: () => string | undefined;
    connectTimeoutMs: number;
    reconnect: { enabled: boolean };
    webSocketFactory: (target: string, config?: SocketConfig) => unknown;
  }) => LocalDaemon;
  control: {
    resolvePaseoHome(env: NodeJS.ProcessEnv): string;
    readDaemonInstance(home: string): Promise<{ listen?: string | null; ownerEndpoint?: string | null } | null>;
    /** Removed in Paseo 0.22, whose daemons no longer accept the local credential. */
    readLocalCredentialForTarget?(home: string, listen: string): string | null | undefined;
  };
  WebSocket: new (target: string, protocols: string[] | undefined, options: Record<string, unknown>) => unknown;
}

/** Resolve the host's internal modules at runtime to match the running Paseo version. */
async function loadHostModules(): Promise<HostModules> {
  const entry = process.argv[1];
  if (!entry) throw new Error("Paseo host modules are unavailable");
  const require = createRequire(entry);
  const load = (name: string) => import(pathToFileURL(require.resolve(name)).href);
  const [client, control, ws] = await Promise.all([
    load("@getpaseo/client/internal/daemon-client"),
    load("@getpaseo/server/daemon-control"),
    load("ws"),
  ]);
  return { DaemonClient: client.DaemonClient, control, WebSocket: ws.default ?? ws.WebSocket };
}

export async function createLocalDaemon(load: () => Promise<HostModules> = loadHostModules): Promise<LocalDaemon> {
  const { DaemonClient, control, WebSocket } = await load();
  const home = process.env.PASEO_HOME || control.resolvePaseoHome(process.env);
  const instance = await control.readDaemonInstance(home);
  const client = {
    clientId: `cid_project_groups_${randomUUID()}`,
    clientType: "cli" as const,
    connectTimeoutMs: TIMEOUT_MS,
    reconnect: { enabled: false },
  };
  // Paseo 0.22+ admits its own user without a password only on this private socket or pipe.
  // Its TCP listener asks for the password even on localhost.
  const owner = instance?.ownerEndpoint?.trim();
  if (owner) {
    return new DaemonClient({
      ...client,
      url: "ws://localhost/ws",
      webSocketFactory: (target: string, config?: SocketConfig) =>
        new WebSocket(target, config?.protocols, { headers: config?.headers, createConnection: () => connect(owner) }),
    });
  }
  // Older daemons publish only the listener and accept the local credential file.
  const listen = instance?.listen?.trim();
  if (!listen) throw new Error("Paseo daemon address is unavailable");
  const socketPath = listen.startsWith("unix://") || listen.startsWith("/")
    ? listen.replace(/^unix:\/\//, "")
    : undefined;
  const url = socketPath ? `ws+unix://${socketPath}:/ws` : `ws://${listen}/ws`;
  return new DaemonClient({
    ...client,
    url,
    localCredential: () => control.readLocalCredentialForTarget?.(home, listen) ?? undefined,
    webSocketFactory: (target: string, config?: SocketConfig) =>
      new WebSocket(target, config?.protocols, { headers: config?.headers, ...(socketPath ? { socketPath } : {}) }),
  });
}

export type DaemonCall = <T>(send: () => Promise<T>) => Promise<T>;

type Connection = {
  client: Promise<LocalDaemon>;
  ready: Promise<LocalDaemon>;
  rejectPending: Set<(error: unknown) => void>;
  closing?: Promise<void>;
  daemon?: LocalDaemon;
};

function disconnected(daemon: LocalDaemon | undefined): boolean {
  const status = daemon?.getConnectionState?.().status;
  return status === "disconnected" || status === "disposed";
}

function hasCode(error: unknown, code: string): boolean {
  return typeof error === "object" && error !== null && "code" in error && error.code === code;
}

export function connectionLost(daemon: LocalDaemon | undefined, error: unknown): boolean {
  return disconnected(daemon) || hasCode(error, "DAEMON_CONNECTION_LOST");
}

/** One socket per plugin instance. A retired generation owns its cleanup, even while connecting. */
export function createDaemonConnection(createClient: () => LocalDaemon | Promise<LocalDaemon> = createLocalDaemon) {
  let current: Connection | undefined;
  let stopped = false;
  const closing = new Set<Promise<void>>();

  function retire(connection: Connection, error: unknown) {
    if (connection.closing) return;
    if (current === connection) current = undefined;
    const closed = connection.client.then((daemon) => daemon.close()).catch(() => {});
    connection.closing = closed;
    closing.add(closed);
    void closed.then(() => closing.delete(closed));
    for (const reject of connection.rejectPending) reject(error);
    connection.rejectPending.clear();
  }

  function start(): Connection {
    const client = Promise.resolve().then(createClient);
    const ready = client.then(async (daemon) => {
      if (connection.closing) throw new Error("Paseo daemon connection closed");
      await daemon.connect();
      connection.daemon = daemon;
      return daemon;
    }).catch((error) => {
      retire(connection, error);
      throw error;
    });
    const connection: Connection = { client, ready, rejectPending: new Set() };
    return connection;
  }

  return {
    async run<T>(
      operation: (daemon: LocalDaemon, call: DaemonCall) => Promise<T>,
      { timeoutMs = TIMEOUT_MS }: { timeoutMs?: number } = {},
    ): Promise<T> {
      if (stopped) throw new Error("Paseo daemon connection closed");
      if (current && disconnected(current.daemon)) retire(current, new Error("Paseo daemon disconnected"));
      const connection = current ??= start();
      const deadline = Date.now() + timeoutMs;
      let expired = false;
      const timeoutError = new Error("Paseo daemon request timed out");
      function expire() {
        expired = true;
        retire(connection, timeoutError);
        return timeoutError;
      }
      function checkActive() {
        if (expired) throw timeoutError;
        if (connection.closing) throw new Error("Paseo daemon connection closed");
        if (Date.now() >= deadline) throw expire();
      }

      let rejectPending!: (error: unknown) => void;
      const cancelled = new Promise<never>((_, reject) => { rejectPending = reject; });
      connection.rejectPending.add(rejectPending);
      const timer = setTimeout(expire, timeoutMs);
      const result = connection.ready.then(async (daemon) => {
        checkActive();
        const value = await operation(daemon, async (send) => {
          // Check again after each await before sending the next RPC, especially writes.
          checkActive();
          return send();
        });
        checkActive();
        return value;
      }).catch((error) => {
        if (connectionLost(connection.daemon, error) || hasCode(error, "DAEMON_REQUEST_TIMEOUT")) retire(connection, error);
        throw error;
      });
      void result.catch(() => {});
      try {
        return await Promise.race([result, cancelled]);
      } finally {
        clearTimeout(timer);
        connection.rejectPending.delete(rejectPending);
      }
    },

    async close() {
      stopped = true;
      if (current) retire(current, new Error("Paseo daemon connection closed"));
      await Promise.all(closing);
    },
  };
}

export type DaemonConnection = ReturnType<typeof createDaemonConnection>;
