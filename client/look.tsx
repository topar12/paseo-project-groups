import type { PluginSidebarViewProps } from "@getpaseo/plugin/client";
import { createContext, useContext } from "react";
import { Platform } from "react-native";
import {
  appearanceDocument,
  VIEW_MODES,
  type AppearanceValues,
  type RowTrailing,
  type RunningIndicator,
  type ViewMode,
  type WorkspaceSort,
  type WorkspaceTitle,
} from "../shared/settings";
import type { Indicator } from "./model";

/** Concrete sizes derived from the appearance settings. Every row reads these. */
export interface Look {
  text: number;
  line: number;
  small: number;
  smallLine: number;
  icon: number;
  /** Rows are pressed with a finger: they and the buttons on them are larger. */
  touch: boolean;
  row: number;
  /** An agent's row under its workspace. */
  tabRow: number;
  header: number;
  groupGap: number;
  projectIndent: number;
  workspaceIndent: number;
  emptyIndent: number;
  /** The views to choose from, always with By project. */
  views: readonly ViewMode[];
  boldGroupNames: boolean;
  showProjectIcons: boolean;
  showHostTags: boolean;
  showStatusDots: boolean;
  runningIndicator: RunningIndicator;
  /** The colors picked for statuses. Null follows the theme. */
  statusColors: Readonly<Partial<Record<Indicator, string | null>>>;
  /** The section titles in By status. */
  statusTitle: { size: number; line: number; row: number; dot: number };
  showFoldedStatus: boolean;
  trailing: RowTrailing;
  showBranch: boolean;
  showLabels: boolean;
  showPinned: boolean;
  showRelations: boolean;
  relationWidth: AppearanceValues["relationWidth"];
  relationColor: string | null;
  workspaceSort: WorkspaceSort;
  workspaceLimit: AppearanceValues["workspaceLimit"];
  workspaceTitle: WorkspaceTitle;
  showBackground: boolean;
  openSubagentsInSidePanel: boolean;
}

/** True only on mobile touch operating systems, not native desktop builds (macos/linux/windows). */
export const TOUCH_OS = Platform.OS === "ios" || Platform.OS === "android";

/**
 * True where everything is pressed with a finger: mobile touch operating systems, and browsers whose
 * main pointer cannot hover, as on phones and tablets. `matchMedia` is called on the global object
 * itself because a detached one throws in browsers.
 */
export const FINGER = TOUCH_OS || (() => {
  const target = globalThis as { matchMedia?: (query: string) => { matches: boolean } };
  return typeof target.matchMedia === "function" && target.matchMedia("(hover: none)").matches;
})();

/** Sizes in the dialogs. They are drawn outside the sidebar and cannot read its look, so these go by the device. */
export const DIALOG = FINGER ? { row: 44, buttonPadding: 14 } : { row: 36, buttonPadding: 8 };

/** Row heights from the Row spacing setting. Paseo's own rows are 44 high where they are pressed with a finger. */
const ROW = {
  pointer: { compact: 24, comfortable: 28, spacious: 34 },
  touch: { compact: 36, comfortable: 44, spacious: 50 },
} as const;
/** Space between groups. "small" matches the spacing before this setting existed. */
export const GROUP_GAP = { none: 0, small: 6, medium: 14, large: 24, xlarge: 36 } as const;
/** What a By status title is larger by than the small text of the other headings. */
const STATUS_TITLE = { normal: 0, large: 2, xlarge: 4 } as const;
const INDENT = {
  narrow: { project: 10, workspace: 26 },
  normal: { project: 16, workspace: 36 },
  wide: { project: 22, workspace: 46 },
} as const;

export const DEFAULT_APPEARANCE: AppearanceValues = appearanceDocument.schema.parse({});

/**
 * The text sizes of the app's own rows: `base` for names, `sm` for the line below. Undefined before
 * Paseo 0.21, which does not pass them. The pinned SDK does not list them yet.
 */
export const appFontSize = (theme: PluginSidebarViewProps["theme"]) =>
  (theme as { fontSize?: { base: number; sm: number } }).fontSize;

/** `app` is what `appFontSize` returns. Without it, "Same as app" cannot be followed and the chosen size stays. */
export function lookFrom(values: AppearanceValues, touch = false, app?: ReturnType<typeof appFontSize>): Look {
  const fromApp = values.appTextSize ? app : undefined;
  const text = fromApp?.base ?? values.textSize;
  const small = fromApp?.sm ?? Math.max(9, text - 1);
  // Rows grow with large text so two-line Korean glyphs never clip.
  const least = Math.round(text * 1.34) + 8;
  const row = Math.max(ROW[touch ? "touch" : "pointer"][values.density], least);
  const header = touch ? row : row + 2;
  const indent = INDENT[values.indent];
  const larger = STATUS_TITLE[values.statusTitleSize];
  const statusLine = Math.round((small + larger) * 1.4);
  return {
    text,
    line: Math.round(text * 1.34),
    small,
    smallLine: Math.round(small * 1.4),
    icon: text + 1,
    touch,
    row,
    tabRow: touch ? Math.max(row - 8, least) : row,
    header,
    groupGap: GROUP_GAP[values.groupSpacing],
    projectIndent: indent.project,
    workspaceIndent: indent.workspace,
    emptyIndent: indent.project + 12,
    views: VIEW_MODES.filter(
      (view) => view === "project" || (view === "relation" ? values.showRelationView : values.showStatusView),
    ),
    boldGroupNames: values.boldGroupNames,
    showProjectIcons: values.showProjectIcons,
    showHostTags: values.showHostTags,
    showStatusDots: values.showStatusDots,
    runningIndicator: values.runningIndicator,
    statusColors: {
      running: values.runningColor,
      // Waiting for work that is still going looks like that work.
      waiting: values.runningColor,
      needs_input: values.needsInputColor,
      failed: values.failedColor,
      attention: values.attentionColor,
    },
    statusTitle: { size: small + larger, line: statusLine, row: Math.max(header, statusLine + 8), dot: 6 + larger / 2 },
    showFoldedStatus: values.showFoldedStatus,
    trailing: values.rowTrailing ?? (values.showDiffStats ? "diff" : "none"),
    showBranch: values.showBranch,
    showLabels: values.showLabels,
    showPinned: values.showPinned,
    showRelations: values.showRelations,
    relationWidth: values.relationWidth,
    relationColor: values.relationColor,
    workspaceSort: values.workspaceSort,
    workspaceLimit: values.workspaceLimit,
    workspaceTitle: values.workspaceTitle,
    showBackground: values.showBackground,
    openSubagentsInSidePanel: values.openSubagentsInSidePanel,
  };
}

export const LookContext = createContext<Look>(lookFrom(DEFAULT_APPEARANCE));
export const useLook = () => useContext(LookContext);

/** Padding around the icons in the toolbar above the list. */
export const toolPadding = (look: Look) => (look.touch ? 11 : 6);

/** Actions the sidebar needs from the client context, which the view props do not carry. */
export interface ViewActions {
  openAppearanceSettings(): void;
  focusedSubagentParent?(workspaceId: string): string | undefined;
  /** `inSidePanel` is the setting: false opens a tab on a wide screen too. */
  openSubagent?(workspaceId: string, parentAgentId: string, subagentId: string, compact: boolean, inSidePanel?: boolean): void;
  /** Opens the chat of an agent next to its parent's, in the same workspace. Throws where Paseo cannot. */
  openHiredAgent?(workspaceId: string, agentId: string): void;
}
export const ViewActionsContext = createContext<ViewActions>({ openAppearanceSettings: () => {} });
export const useViewActions = () => useContext(ViewActionsContext);
