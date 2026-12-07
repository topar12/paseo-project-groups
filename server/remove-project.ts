import type { RpcInput, RpcOutput } from "@getpaseo/plugin";
import type { projectIdsRpc, removeProjectRpc, renameProjectRpc } from "../shared/rpc";
import type { DaemonConnection, LocalDaemon } from "./daemon";

export const NOT_ON_THIS_DAEMON =
  "This project is not on the daemon running the plugin. Remove it from the default sidebar view.";

/** Fail the whole read if any entry is invalid. The caller uses absence to prune saved links. */
async function ownProjects(daemon: LocalDaemon): Promise<RpcOutput<typeof projectIdsRpc>> {
  const serverId = daemon.getLastServerInfoMessage()?.serverId;
  const listed = (await daemon.listProjects())?.projects;
  if (typeof serverId !== "string" || !serverId.trim() || !Array.isArray(listed)) throw new Error("Unexpected answer from the Paseo daemon.");
  const projectIds: string[] = [];
  for (const project of listed) {
    const projectId = project?.projectId;
    if (typeof projectId !== "string" || !projectId.trim()) throw new Error("Unexpected answer from the Paseo daemon.");
    projectIds.push(projectId);
  }
  return { serverId, projectIds };
}

/**
 * These handlers use the same local daemon connection as icons and labels because the
 * plugin API has no project removal or rename. Running the `paseo` CLI failed on some desktop
 * installs with `spawn EINVAL`.
 */
export function createProjectActions(connection: DaemonConnection) {
  return {
    projectIds: (): Promise<RpcOutput<typeof projectIdsRpc>> =>
      connection.run((daemon, call) => call(() => ownProjects(daemon))),
    removeProject({ projectId, hostId }: RpcInput<typeof removeProjectRpc>): Promise<RpcOutput<typeof removeProjectRpc>> {
      // The daemon archives the project's workspaces one at a time.
      return connection.run(async (daemon, call) => {
        if (hostId !== daemon.getLastServerInfoMessage()?.serverId) throw new Error(NOT_ON_THIS_DAEMON);
        const listed = await call(() => ownProjects(daemon));
        if (!listed.projectIds.includes(projectId)) throw new Error(NOT_ON_THIS_DAEMON);
        const result = await call(() => {
          console.log(`[project-groups] removing project ${projectId}`);
          return daemon.removeProject(projectId);
        });
        return { removedWorkspaceIds: [...(result?.removedWorkspaceIds ?? [])] };
      }, { timeoutMs: 60_000 });
    },
    renameProject({ projectId, hostId, name }: RpcInput<typeof renameProjectRpc>): Promise<RpcOutput<typeof renameProjectRpc>> {
      return connection.run(async (daemon, call) => {
        if (hostId !== daemon.getLastServerInfoMessage()?.serverId) return { done: false };
        await call(() => daemon.renameProject(projectId, name === null ? null : name.trim()));
        return { done: true };
      });
    },
  };
}
