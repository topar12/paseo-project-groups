import { getPaseoClient } from "@getpaseo/plugin/client";

/**
 * Opens a folder on a host other than the plugin's. The app's interface has no call that only adds a
 * project, so the folder also gets a workspace there. An existing project keeps the one it has.
 */
export async function openFolderOn(hostId: string, path: string) {
  const { id, projectId } = await getPaseoClient(hostId).workspaces.open({ cwd: path });
  if (!projectId) throw new Error("No project");
  return { status: "added" as const, serverId: hostId, projectId, workspaceId: id };
}
