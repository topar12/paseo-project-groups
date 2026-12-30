import { defineSettings } from "@getpaseo/plugin";
import { z } from "zod";

/** One user-defined group. `projects` holds project ref keys in display order. */
export const groupSchema = z.object({
  id: z.string().min(1),
  name: z.string(),
  projects: z.array(z.string()).default([]),
});

export type ProjectGroup = z.infer<typeof groupSchema>;

/**
 * Groups, their project membership and sub-projects. Host scope so every client of this daemon
 * sees the same grouping.
 */
export const groupsDocument = defineSettings({
  id: "groups",
  scope: "host",
  version: 1,
  schema: z.object({
    groups: z.array(groupSchema).default([]),
    /** Sub-project ref key -> parent project ref key. A sub-project is in no group. One level deep. */
    parents: z.record(z.string(), z.string()).default({}),
  }),
});

export type GroupsValues = z.infer<typeof groupsDocument.schema>;

/**
 * Manual workspace order: project ref key -> workspace ref keys, top first. Host scope like the
 * groups, so every device shows the same order. A document of its own, so saving groups never
 * touches it.
 */
export const workspaceOrderDocument = defineSettings({
  id: "workspace-order",
  scope: "host",
  version: 1,
  schema: z.object({
    projects: z.record(z.string(), z.array(z.string())).default({}),
  }),
});

export type WorkspaceOrderValues = z.infer<typeof workspaceOrderDocument.schema>;

export const VIEW_MODES = ["project", "relation", "status"] as const;
export type ViewMode = (typeof VIEW_MODES)[number];

/** The chosen view and what is folded in it. Device scope because both are per-screen preferences. */
export const layoutDocument = defineSettings({
  id: "layout",
  scope: "device",
  version: 1,
  schema: z.object({
    collapsed: z.array(z.string()).default([]),
    mode: z.enum(VIEW_MODES).default("project"),
  }),
});

export const TEXT_SIZES = [11, 12, 13, 14, 15] as const;
export const DENSITIES = ["compact", "comfortable", "spacious"] as const;
export const INDENTS = ["narrow", "normal", "wide"] as const;
export const GROUP_SPACINGS = ["none", "small", "medium", "large", "xlarge"] as const;
export const LANGUAGES = ["auto", "en", "es", "ko", "zh-CN"] as const;
export const WORKSPACE_SORTS = ["name", "created", "lastPrompt", "manual"] as const;
export const PASEO_WORKSPACE_LIMIT = 7;
export const WORKSPACE_LIMIT_CHOICES = ["auto", "3", "5", "7", "10", "20", "all"] as const;
// Keep counts saved by earlier builds readable without offering them on every device.
const WORKSPACE_LIMITS = [...WORKSPACE_LIMIT_CHOICES, "1", "2", "4", "6", "8", "9", "15", "30", "50"] as const;
export const WORKSPACE_TITLES = ["title", "branch"] as const;
export const ROW_TRAILINGS = ["diff", "timestamp", "none"] as const;
export const STATUS_TITLE_SIZES = ["normal", "large", "xlarge"] as const;
export const RELATION_WIDTHS = [1, 2, 3] as const;
export const RUNNING_INDICATORS = ["spinner", "cat", "dog", "rabbit", "rocket"] as const;

/** A color the user picked. Null follows the active theme. */
const pickedColor = z.string().regex(/^#[0-9a-f]{6}$/i).nullable().default(null);

/** Sidebar look. Device scope because text size and spacing depend on the screen. */
export const appearanceDocument = defineSettings({
  id: "appearance",
  scope: "device",
  version: 1,
  schema: z.object({
    textSize: z.number().int().min(10).max(18).default(12),
    /** Take both text sizes from the app's own setting instead of `textSize`. */
    appTextSize: z.boolean().default(false),
    density: z.enum(DENSITIES).default("comfortable"),
    indent: z.enum(INDENTS).default("normal"),
    /** Extra space between groups, separate from row height. */
    groupSpacing: z.enum(GROUP_SPACINGS).default("small"),
    /** The other two views in the toolbar's switch. By project is always there: groups are edited in it. */
    showRelationView: z.boolean().default(true),
    showStatusView: z.boolean().default(true),
    boldGroupNames: z.boolean().default(true),
    showProjectIcons: z.boolean().default(true),
    /** With several hosts connected, a host name tag after each project in a group. */
    showHostTags: z.boolean().default(true),
    showStatusDots: z.boolean().default(true),
    /** What a running workspace shows, in its row and on a folded row's icon. */
    runningIndicator: z.enum(RUNNING_INDICATORS).default("spinner"),
    /** The marks of running and waiting work use it, and their titles in By status. */
    runningColor: pickedColor,
    /** The other statuses, in the same places. Done has no mark. */
    needsInputColor: pickedColor,
    failedColor: pickedColor,
    attentionColor: pickedColor,
    /** The section titles in By status, compared with the text size. */
    statusTitleSize: z.enum(STATUS_TITLE_SIZES).default("normal"),
    /** A folded project or group shows its most urgent workspace status on its icon. */
    showFoldedStatus: z.boolean().default(true),
    /** Replaced by `rowTrailing`; read only when that is unset. */
    showDiffStats: z.boolean().default(true),
    /** What sits right of a workspace name: changed lines, last activity, or nothing. */
    rowTrailing: z.enum(ROW_TRAILINGS).optional(),
    /** A line under the workspace name with its branch, like the app's "Show branch". */
    showBranch: z.boolean().default(false),
    showPullRequests: z.boolean().default(true),
    showLabels: z.boolean().default(true),
    showPinned: z.boolean().default(true),
    /**
     * In By project and By status, lines between parent and child agents in other workspaces, the child
     * count and the family highlight. The "By relation" view does not depend on it.
     */
    showRelations: z.boolean().default(true),
    /** Shared by local branches, the relation tree and cross-workspace rails. */
    relationWidth: z.literal(RELATION_WIDTHS).default(2),
    relationColor: pickedColor,
    /** Order of workspaces inside a project. Times sort newest first, like the app. */
    workspaceSort: z.enum(WORKSPACE_SORTS).default("name"),
    workspaceLimit: z.enum(WORKSPACE_LIMITS).default("all"),
    /** `branch` shows the branch name where the workspace has one. */
    workspaceTitle: z.enum(WORKSPACE_TITLES).default("title"),
    /** Helper workspaces agents create in the background. */
    showBackground: z.boolean().default(false),
    /** On a wide screen, open same-workspace subagents in the Explorer sidebar beside their parent. */
    openSubagentsInSidePanel: z.boolean().default(true),
    /** Plugin text language. `auto` follows the app language. */
    language: z.enum(LANGUAGES).default("auto"),
  }),
});

export type AppearanceValues = z.infer<typeof appearanceDocument.schema>;
export type WorkspaceSort = (typeof WORKSPACE_SORTS)[number];
export type WorkspaceTitle = (typeof WORKSPACE_TITLES)[number];
export type RowTrailing = (typeof ROW_TRAILINGS)[number];
export type RunningIndicator = (typeof RUNNING_INDICATORS)[number];

/** A color and/or icon the user chose for one sidebar item. Null means "use the default". */
export const decorationSchema = z.object({
  color: z
    .string()
    .regex(/^#[0-9a-fA-F]{6}$/)
    .nullable()
    .default(null),
  /** `lucide:<IconName>` or `emoji:<text>`. Projects and groups only. */
  icon: z.string().max(64).nullable().default(null),
});

export type Decoration = z.infer<typeof decorationSchema>;

/**
 * Colors and icons keyed by group id, project ref key and workspace ref key. Host scope so every
 * client of this daemon sees the same look. Paseo's own project icons are not changed.
 */
export const decorationsDocument = defineSettings({
  id: "decorations",
  scope: "host",
  version: 1,
  schema: z.object({
    groups: z.record(z.string(), decorationSchema).default({}),
    projects: z.record(z.string(), decorationSchema).default({}),
    workspaces: z.record(z.string(), decorationSchema).default({}),
  }),
});

export type DecorationsValues = z.infer<typeof decorationsDocument.schema>;
export type DecorationKind = keyof DecorationsValues;
