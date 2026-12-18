import type { PluginServerContext } from "@getpaseo/plugin/server";
import { createDaemonConnection } from "./server/daemon";
import { createProjectActions } from "./server/remove-project";
import { createProjectIconReader } from "./server/project-icon";
import { createWorkspaceActions } from "./server/workspace-actions";
import {
  addFolderRpc,
  folderSuggestionsRpc,
  labelCatalogRpc,
  markWorkspaceRpc,
  projectIconRpc,
  projectIdsRpc,
  providerSubagentsRpc,
  removeProjectRpc,
  renameProjectRpc,
} from "./shared/rpc";
import { decorationsDocument, groupsDocument, workspaceOrderDocument } from "./shared/settings";

export default function contribute(server: PluginServerContext) {
  // Host-scoped documents are stored by the daemon, so the server entry registers them.
  server.registerSettings(groupsDocument);
  server.registerSettings(workspaceOrderDocument);
  server.registerSettings(decorationsDocument);
  const daemon = createDaemonConnection();
  const projects = createProjectActions(daemon);
  server.handle(removeProjectRpc, projects.removeProject);
  server.handle(projectIdsRpc, projects.projectIds);
  server.handle(renameProjectRpc, projects.renameProject);
  server.handle(addFolderRpc, projects.addFolder);
  server.handle(folderSuggestionsRpc, projects.folderSuggestions);
  const icons = createProjectIconReader(daemon);
  server.handle(projectIconRpc, icons.read);
  const workspaces = createWorkspaceActions(daemon);
  server.handle(labelCatalogRpc, workspaces.labels);
  server.handle(providerSubagentsRpc, workspaces.subagents);
  server.handle(markWorkspaceRpc, workspaces.mark);
  return daemon.close;
}
