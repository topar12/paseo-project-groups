/// <reference types="node" />
import type { RpcInput, RpcOutput } from "@getpaseo/plugin";
import { homedir } from "node:os";
import { basename, dirname, isAbsolute, resolve } from "node:path";
import type { addFolderRpc, folderSuggestionsRpc, projectIdsRpc, removeProjectRpc, renameProjectRpc } from "../shared/rpc";
import type { DaemonConnection, DaemonProjectAnswer, LocalDaemon } from "./daemon";

type AddFolderOutput = RpcOutput<typeof addFolderRpc>;

/** `~` is the home folder of the daemon's user. Other paths must be full paths. */
function folderPath(input: string): string | null {
  const path = input.trim();
  const expanded = path === "~" ? homedir() : path.startsWith("~/") ? resolve(homedir(), path.slice(2)) : path;
  return isAbsolute(expanded) ? resolve(expanded) : null;
}

/** `~` in place of the home folder, as Paseo shows paths. */
function shownPath(path: string): string {
  const home = homedir();
  return path === home ? "~" : path.startsWith(`${home}/`) ? `~${path.slice(home.length)}` : path;
}

function added(daemon: LocalDaemon, answer: DaemonProjectAnswer): AddFolderOutput | null {
  const serverId = daemon.getLastServerInfoMessage()?.serverId;
  const projectId = answer.project?.projectId;
  if (typeof serverId !== "string" || !serverId || typeof projectId !== "string" || !projectId) return null;
  return { status: "added", serverId, projectId };
}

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
    addFolder({ path, create }: RpcInput<typeof addFolderRpc>): Promise<AddFolderOutput> {
      return connection.run(async (daemon, call) => {
        const folder = folderPath(path);
        if (folder === null) return { status: "failed", code: "relative", message: null };
        if (!(create ? daemon.createProjectDirectory : daemon.addProject)) {
          return { status: "failed", code: "unsupported", message: null };
        }
        console.log(`[project-groups] ${create ? "creating and adding" : "adding"} folder ${folder}`);
        const answer = await call(() =>
          create
            ? daemon.createProjectDirectory!({ parentPath: dirname(folder), name: basename(folder) })
            : daemon.addProject!(folder),
        );
        const result = added(daemon, answer);
        if (result) return result;
        if (!create && answer.errorCode === "directory_not_found") return { status: "missing", path: folder };
        return { status: "failed", code: "daemon", message: answer.error ?? answer.errorCode ?? null };
      });
    },
    folderSuggestions({ query }: RpcInput<typeof folderSuggestionsRpc>): Promise<RpcOutput<typeof folderSuggestionsRpc>> {
      return connection.run(async (daemon, call) => {
        if (!daemon.getDirectorySuggestions) return { folders: [], error: null, supported: false };
        // The same request as Paseo's Open project field, so both lists agree.
        const answer = await call(() =>
          daemon.getDirectorySuggestions!({ query, includeDirectories: true, includeFiles: false, limit: 30 }),
        );
        const folders = (answer.entries ?? [])
          .filter((entry) => entry.kind === "directory" && typeof entry.path === "string")
          .map((entry) => ({ path: entry.path, shown: shownPath(entry.path) }));
        return { folders, error: answer.error ?? null, supported: true };
      });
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
