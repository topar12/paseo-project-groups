import { defineRpc, PLUGIN_SVG_ICON_MAX_BYTES } from "@getpaseo/plugin";
import { z } from "zod";

/**
 * Removes a project from Paseo through the plugin's local daemon connection, because the plugin
 * SDK has no project removal call. Paseo archives the project's workspaces; files on disk stay.
 * `hostId` makes the server refuse a project that belongs to another host.
 */
export const removeProjectRpc = defineRpc({
  name: "project.remove",
  input: z.object({ projectId: z.string().min(1), hostId: z.string().refine((id) => id.trim().length > 0) }),
  output: z.object({ removedWorkspaceIds: z.array(z.string()) }),
});

/**
 * Renames a project in Paseo through the plugin's local daemon connection, because the plugin SDK
 * has no project rename call. A null name goes back to the name Paseo picks. `done` is false for
 * a project of another host, which this daemon cannot rename.
 */
export const renameProjectRpc = defineRpc({
  name: "project.rename",
  input: z.object({
    projectId: z.string().min(1),
    hostId: z.string().refine((id) => id.trim().length > 0),
    name: z.string().refine((name) => name.trim().length > 0).nullable(),
  }),
  output: z.object({ done: z.boolean() }),
});

/**
 * Adds a folder as a project through the plugin's local daemon connection, because the plugin SDK
 * has no call to add a project. A missing folder comes back as `missing` and is created only when
 * the user confirms with `create`. `serverId` names the host, which is always the plugin's own.
 */
export const addFolderRpc = defineRpc({
  name: "project.add-folder",
  input: z.object({ path: z.string().refine((path) => path.trim().length > 0), create: z.boolean() }),
  output: z.discriminatedUnion("status", [
    z.object({ status: z.literal("added"), serverId: z.string(), projectId: z.string() }),
    z.object({ status: z.literal("missing"), path: z.string() }),
    z.object({
      status: z.literal("failed"),
      /** `relative`: not a full path. `unsupported`: this Paseo has no such daemon call. */
      code: z.enum(["relative", "unsupported", "daemon"]),
      message: z.string().nullable(),
    }),
  ]),
});

/** Text the add-folder field takes as a path; anything else is a folder name to search for. */
export function isFullPath(text: string): boolean {
  return text.startsWith("/") || text === "~" || text.startsWith("~/");
}

/**
 * Finds folders for the add-folder field. A name goes to the daemon's search, the same request as
 * Paseo's own Open project field, which covers only the home folder. A full path lists the folders
 * in it anywhere on the host, read by the plugin. `shown` puts `~` for the home folder.
 * `supported` is false when a name cannot be searched because the daemon lacks the call.
 */
export const folderSuggestionsRpc = defineRpc({
  name: "project.folder-suggestions",
  input: z.object({ query: z.string() }),
  output: z.object({
    folders: z.array(z.object({ path: z.string(), shown: z.string() })),
    error: z.string().nullable(),
    supported: z.boolean(),
  }),
});

/**
 * The daemon's own server id and project ids, read over the local daemon connection. Unlike the
 * client's project list, this answer is never partial: it fails instead.
 */
export const projectIdsRpc = defineRpc({
  name: "project.ids",
  input: z.object({}),
  output: z.object({ serverId: z.string(), projectIds: z.array(z.string()) }),
});

// Match Paseo's maximum custom icon size. Base64 encodes each three bytes as four characters.
export const MAX_ICON_BYTES = 512 * 1024;
export const MAX_ICON_BASE64_LENGTH = 4 * Math.ceil(MAX_ICON_BYTES / 3);
export const MAX_ICON_URI_LENGTH = "data:image/jpeg;base64,".length + MAX_ICON_BASE64_LENGTH;

/** Paseo's uploaded or discovered icon. SVGs use the host renderer on native clients too. */
export const projectIconSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("image"), uri: z.string().max(MAX_ICON_URI_LENGTH) }),
  z.object({ kind: z.literal("svg"), svg: z.string().max(PLUGIN_SVG_ICON_MAX_BYTES) }),
]);

export type ProjectIcon = z.infer<typeof projectIconSchema>;

export const projectIconRpc = defineRpc({
  name: "project.icon",
  input: z.object({
    hostId: z.string().min(1),
    projectId: z.string().min(1),
    revision: z.string().nullable().optional(),
  }),
  output: z.object({ icon: projectIconSchema.nullable() }),
});

/**
 * A host's workspace labels with their colors, which the plugin SDK does not expose. `labels` is
 * null when the call reached another host's daemon.
 */
export const labelCatalogRpc = defineRpc({
  name: "labels.list",
  input: z.object({ hostId: z.string().min(1) }),
  output: z.object({ labels: z.array(z.object({ name: z.string(), color: z.string() })).nullable() }),
});

const modelCatalogEntry = z.object({
  provider: z.string().min(1),
  id: z.string().min(1),
  label: z.string().min(1),
  aliases: z.array(z.string().min(1)).optional(),
  thinkingOptions: z.array(z.object({ id: z.string().min(1), label: z.string().min(1) })).optional(),
});
export type ModelCatalogEntry = z.infer<typeof modelCatalogEntry>;

/**
 * Model and thinking labels from the host's provider snapshot. `models` is null for another host
 * or an older daemon. While `loading` is true, the list includes the models already available.
 */
export const modelCatalogRpc = defineRpc({
  name: "models.list",
  input: z.object({ hostId: z.string().min(1) }),
  output: z.object({ models: z.array(modelCatalogEntry).nullable(), loading: z.boolean() }),
});

/** Mark as read clears a workspace's attention; mark as unread sets it again. */
export const markWorkspaceRpc = defineRpc({
  name: "workspace.mark",
  input: z.object({ hostId: z.string().min(1), workspaceId: z.string().min(1), read: z.boolean() }),
  output: z.object({ done: z.boolean() }),
});

// Provider-owned workers (e.g. Codex) are not Paseo tabs. Return no messages, and only the first line of the task.
const providerSubagent = z.object({
  id: z.string().min(1),
  hostId: z.string().min(1),
  parentAgentId: z.string().min(1),
  parentSubagentId: z.string().nullable(),
  /** The kind of worker for most providers, such as "scout". */
  title: z.string().nullable(),
  /** What the worker was asked to do. */
  description: z.string().optional(),
  status: z.enum(["running", "completed", "failed", "canceled"]),
  model: z.string().optional(),
  thinkingOptionId: z.string().optional(),
  subtitle: z.string().optional(),
});
export type ProviderSubagent = z.infer<typeof providerSubagent>;
export const providerSubagentsRpc = defineRpc({
  name: "agents.subagents",
  input: z.object({
    parents: z.array(z.object({ hostId: z.string().min(1), id: z.string().min(1) })),
    /** Whether these agents are at work. */
    live: z.boolean(),
  }),
  output: z.object({
    /** The daemon's own host. It answers for no other. */
    hostId: z.string().nullable(),
    subagents: z.array(providerSubagent),
    /** Ids of the parents that have not answered yet: worth asking for again later. */
    unread: z.array(z.string()),
  }),
});
