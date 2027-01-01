import type { PluginWorkspaceSnapshot } from "@getpaseo/plugin";
import {
  openExternalUrl,
  useWorkspace,
  useWorkspaces,
  useProject,
  type PluginSidebarViewProps,
  type ProjectRef,
  type WorkspaceRef,
} from "@getpaseo/plugin/client";
import { Icon, TextInput } from "@getpaseo/plugin/client/ui";
import { createContext, memo, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode, type Ref } from "react";
import { Pressable, Text, View } from "react-native";
import { ink, isDark, openFill, relatedFill, sidebarGround } from "./colors";
import { useDrag, useDragHandle, useDragSlot, useOptionalDragHandle, useOptionalDragSlot } from "./drag";
import { DecorIcon, useDecorations } from "./decor";
import { useT } from "./i18n";
import { appFontSize, FINGER, useLook, type Look } from "./look";
import { LabelChip, labelKey, useLabelCatalog } from "./labels";
import {
  compactTimeAgo,
  mostUrgent,
  NO_PROJECT_KEY,
  projectKeyOf,
  type Indicator,
} from "./model";
import { usePullRequest, type CheckSummary, type PullRequest } from "./pull-requests";
import { ProjectIcon } from "./project-icon";
import { RAIL_CONTENT_INSET } from "./relationship-rail";
import { isPet, RunningSpinner } from "./running-spinner";
import { currentProps, rowFocusProps, rowMenuProps, sidebarNavProps, type RowFocus } from "./web";
import type { ProjectGroup } from "../shared/settings";

type Theme = PluginSidebarViewProps["theme"];

/** The order and membership of each project's workspaces. */
export interface WorkspaceOrderState {
  /** Saved order: project ref key -> workspace ref keys, top first. */
  projects: Readonly<Record<string, readonly string[]>>;
  /** Workspace ref key -> project ref key for every workspace not being archived, hidden ones included. */
  projectOf: ReadonlyMap<string, string>;
  /** The shown lists of workspaces, their short versions and the ones opened in full, by `listKeyIn`. */
  listed: ReadonlyMap<string, readonly WorkspaceRef[]>;
  previews: ReadonlyMap<string, readonly WorkspaceRef[]>;
  expandedProjects: ReadonlySet<string>;
}

export const WorkspaceOrders = createContext<WorkspaceOrderState>({
  projects: {}, projectOf: new Map(), listed: new Map(), previews: new Map(), expandedProjects: new Set(),
});

const NO_WORKSPACES: readonly WorkspaceRef[] = [];

/** What a workspace row needs to be dragged within its project. See `WorkspaceDragSubject`. */
export interface WorkspaceDrag {
  projectKey: string;
  shown: readonly string[];
}

export function useListedWorkspaces(listKey: string) {
  const { previews, listed, expandedProjects } = useContext(WorkspaceOrders);
  const preview = previews.get(listKey);
  return preview && !expandedProjects.has(listKey) ? preview : listed.get(listKey) ?? NO_WORKSPACES;
}

const ROUNDED_INSET = 4;
const PET_OVERHANG = 11;

export function rowStyles(theme: Theme, look: Look) {
  return {
    row: {
      flexDirection: "row" as const,
      alignItems: "center" as const,
      minHeight: look.row,
      paddingRight: 8,
      gap: 6,
    },
    header: {
      flexDirection: "row" as const,
      alignItems: "center" as const,
      minHeight: look.header,
      paddingLeft: 8,
      paddingRight: 8,
      // Space between groups comes from spacers in the list, so the first group stays at the top.
      marginTop: 2,
      gap: 6,
      // Headings reach the edge of the list, which would cut an outline drawn around them.
      borderRadius: 5,
      outlineOffset: -2,
    },
    groupName: {
      flex: 1,
      color: theme.colors.foreground,
      fontSize: look.text,
      lineHeight: look.line,
      fontWeight: look.boldGroupNames ? ("600" as const) : ("400" as const),
    },
    mutedHeading: {
      flex: 1,
      color: theme.colors.foregroundMuted,
      fontSize: look.small,
      lineHeight: look.smallLine,
      fontWeight: "600" as const,
    },
    // Project and workspace names follow the app's own sidebar rows.
    projectName: {
      flex: 1,
      color: theme.colors.foregroundMuted,
      fontSize: look.text,
      lineHeight: look.line,
      fontWeight: "400" as const,
    },
    workspaceName: { flex: 1, color: theme.colors.foreground, fontSize: look.text, lineHeight: look.line, opacity: 0.76 },
    detail: { color: theme.colors.foregroundMuted, fontSize: look.small, lineHeight: look.smallLine },
    hint: {
      color: theme.colors.foregroundMuted,
      fontSize: look.small,
      lineHeight: look.smallLine,
      fontStyle: "italic" as const,
    },
    input: {
      flex: 1,
      color: theme.colors.foreground,
      fontSize: look.text,
      lineHeight: look.line,
      paddingVertical: 2,
      paddingHorizontal: 6,
      borderRadius: 4,
      borderWidth: 1,
      borderColor: theme.colors.accent,
      backgroundColor: theme.colors.surface1,
    },
    selected: { backgroundColor: openFill(theme) },
    rounded: { borderRadius: 6, marginHorizontal: ROUNDED_INSET },
  };
}

export function useRowStyles(theme: Theme) {
  const look = useLook();
  return useMemo(() => rowStyles(theme, look), [theme, look]);
}

/**
 * Room around a row button's icon. A finger gets more, mostly above and below, where a row has it to
 * spare. The last button reaches this far into the padding at the row's end: that costs the name
 * nothing, and its icon ends where the text of other rows does.
 */
const buttonPadding = (touch: boolean) => (touch ? { x: 8, y: 10 } : { x: 5, y: 4 });
/** Space between row buttons, so one button's background never touches the next. */
const BUTTON_GAP = 2;

export function ActionButton({
  icon,
  label,
  color,
  size,
  theme,
  touch = false,
  padding,
  buttonRef,
  onPress,
  onHoverIn,
}: {
  icon: string;
  label: string;
  color: string;
  size: number;
  theme: Theme;
  /** A layout without hover, where buttons are always shown and pressed with a finger. */
  touch?: boolean;
  /** Room around the icon, for a button that is not in a row. */
  padding?: number;
  buttonRef?: Ref<View>;
  onPress: () => void;
  /** Entering a child counts as leaving the row on web, so the button re-asserts the hover. */
  onHoverIn?: () => void;
}) {
  const [hovered, setHovered] = useState(false);
  const { x, y } = buttonPadding(touch);
  return (
    <Pressable
      ref={buttonRef}
      accessibilityRole="button"
      accessibilityLabel={label}
      hitSlop={4}
      onPress={onPress}
      onHoverIn={() => {
        setHovered(true);
        onHoverIn?.();
      }}
      onHoverOut={() => setHovered(false)}
      // Only the button under the pointer or finger stands out, so the row's own highlight keeps
      // meaning the open workspace and related agents.
      style={({ pressed }: { pressed: boolean }) => ({
        paddingHorizontal: padding ?? x,
        paddingVertical: padding ?? y,
        borderRadius: 5,
        backgroundColor: hovered || pressed ? openFill(theme) : undefined,
      })}
    >
      <Icon name={icon} size={size} color={hovered ? theme.colors.foreground : color} />
    </Pressable>
  );
}

/** Space between a name and what follows it. */
const NAME_GAP = 6;

/**
 * Style of the name in a `NameLine`: it takes the line, and keeps room for about six letters before
 * what follows it gives way. `beside` is the width of what always stays next to the name.
 */
export const nameBox = (look: Look, beside = 0) =>
  ({ flexGrow: 1, flexShrink: 1, flexBasis: look.text * 4 + beside, minWidth: 0 }) as const;

/** Taller than any content of `IfRoom`, which cuts what passes the line. */
const ROOM_HEIGHT = 60;

/**
 * Something at the end of a wrapping line, drawn whole or not at all: a cut count reads as another
 * one. What the line has no room for goes to a second line, where this has no height.
 *
 * Two things are for the native apps. They give text no more height than the box around it, so the
 * content has a box with a height of its own. They also leave out the `flexBasis` of a line's only
 * flexible child, and the line would not wrap, so this one can shrink too, though it never has to.
 */
function IfRoom({ align = "center", style, children }: { align?: "center" | "flex-start"; style?: object; children: ReactNode }) {
  const row = { flexDirection: "row", alignItems: align } as const;
  return (
    <View style={[{ flexShrink: 1, alignSelf: "stretch", alignItems: "flex-end", justifyContent: align, overflow: "hidden" }, style]}>
      <View style={{ height: 0, ...row }}>
        <View style={{ height: ROOM_HEIGHT, ...row }}>{children}</View>
      </View>
    </View>
  );
}

/**
 * A row from its name to its end. The name comes first: `detail` (a count, changed lines or a time)
 * and then `badge` leave the line when the name would get too short.
 *
 * The buttons show in the detail's place, and take room from the name only while they show. They
 * exist only then, so Tab never stops on a button nobody can see. `held` keeps them, unseen, for
 * focus to come back to. Touch layouts show the detail and the buttons side by side.
 */
export function NameLine({
  show,
  held,
  touch = false,
  detail = null,
  badge = null,
  buttons,
  slots,
  iconSize,
  reserve,
  line,
  children,
}: {
  show: boolean;
  held: boolean;
  touch?: boolean;
  detail?: ReactNode;
  badge?: ReactNode;
  buttons: ReactNode;
  /** How many buttons there are. */
  slots: number;
  iconSize: number;
  /**
   * Keeps the buttons' room free while they are hidden, so that showing them moves nothing: "fit"
   * as long as the name has its room, "always" for a button before them or a line that could wrap.
   */
  reserve?: "fit" | "always";
  /** Height of the name's own line, when it can have more lines below it. */
  line?: number;
  /** One element with the `nameBox` style. */
  children: ReactNode;
}) {
  const reach = buttonPadding(touch).x;
  const width = slots > 0 ? slots * (iconSize + 2 * reach) + (slots - 1) * BUTTON_GAP - reach : 0;
  const room = slots > 0 ? width + NAME_GAP : 0;
  const open = touch || show || reserve === "always";
  const align = line === undefined ? "center" : "flex-start";
  return (
    <View
      style={{
        flexGrow: 1,
        flexShrink: 1,
        // Beside an icon it takes what is left; above other lines it is as tall as its content.
        flexBasis: line === undefined ? 0 : "auto",
        minWidth: 0,
        flexDirection: "row",
        flexWrap: "wrap",
        alignItems: align,
        columnGap: NAME_GAP,
        paddingRight: open ? room : 0,
      }}
    >
      {children}
      {badge !== null ? <IfRoom>{badge}</IfRoom> : null}
      {detail !== null || (reserve === "fit" && !touch) ? (
        // Reaches into the buttons' room, except on touch layouts.
        <IfRoom
          align={align}
          style={touch ? undefined : {
            minWidth: open || reserve ? width : 0,
            marginRight: open ? -room : 0,
            opacity: show ? 0 : 1,
          }}
        >
          {detail}
        </IfRoom>
      ) : null}
      {show || held ? (
        <View
          style={{
            position: "absolute",
            right: -reach,
            top: 0,
            ...(line === undefined ? { bottom: 0 } : { height: line }),
            flexDirection: "row",
            alignItems: "center",
            gap: BUTTON_GAP,
            opacity: show ? 1 : 0,
          }}
        >
          {buttons}
        </View>
      ) : null}
    </View>
  );
}

/**
 * When a row shows its buttons: under the pointer, or while keyboard focus is in the row. Wherever
 * hover cannot happen (narrow layouts, the native apps, touch-only browsers such as a tablet) they
 * always show. `focusProps` go on the View around the row, `actions` on its NameLine.
 */
export function useHover(
  layout: PluginSidebarViewProps["layout"],
  onHover?: (hovering: boolean) => void,
  renaming = false,
) {
  const alwaysShow = !canHover(layout);
  const [hovered, setHovered] = useState(false);
  const [focus, setFocus] = useState<RowFocus>(null);
  const focusProps = useMemo(() => (alwaysShow ? undefined : rowFocusProps(setFocus)), [alwaysShow]);
  const onHoverIn = useCallback(() => { setHovered(true); onHover?.(true); }, [onHover]);
  const onHoverOut = useCallback(() => { setHovered(false); onHover?.(false); }, [onHover]);
  // The name field replaces the row, so neither the pointer nor focus is seen to leave it.
  useEffect(() => {
    if (!renaming) return;
    onHoverOut();
    setFocus(null);
  }, [renaming, onHoverOut]);
  return {
    hovered,
    canHover: !alwaysShow,
    onHoverIn,
    onHoverOut,
    focusProps,
    actions: { show: alwaysShow || hovered || focus === "seen", held: focus === "held", touch: alwaysShow },
  };
}

/**
 * False on narrow layouts, on mobile touch apps and in touch-only browsers. Hover-only buttons such
 * as Archive are left out there: those layouts show row buttons all the time.
 */
export function canHover(layout: PluginSidebarViewProps["layout"]): boolean {
  return !layout.compact && layout.platform !== "ios" && layout.platform !== "android" && !FINGER;
}

/** Always holds what the latest render passed. Handlers read it when they run, so a new one does not draw a row again. */
export interface Latest<T> {
  readonly current: T;
}

export function useLatest<T>(value: T): Latest<T> {
  const latest = useRef(value);
  latest.current = value;
  return latest;
}

/** Archiving stops a run in progress, so these states ask first, as Paseo does. */
export function isBusyIndicator(indicator: string | null | undefined): boolean {
  return indicator === "running" || indicator === "waiting" || indicator === "needs_input";
}

/**
 * A group or project name being edited in its row. The field is uncontrolled so IME composition
 * stays native, and it keeps the name it started from if the name changes meanwhile. Submit and
 * blur both save; Escape cancels.
 */
function NameField({
  initial,
  label,
  theme,
  onSubmit,
  onCancel,
}: {
  initial: string;
  label: string;
  theme: Theme;
  onSubmit: (name: string) => void;
  onCancel: () => void;
}) {
  const styles = useRowStyles(theme);
  const [start] = useState(initial);
  const draft = useRef(initial);
  const submit = () => onSubmit(draft.current);
  return (
    <TextInput
      accessibilityLabel={label}
      autoFocus
      selectTextOnFocus
      autoCapitalize="none"
      autoCorrect={false}
      // Avoid sending intermediate IME text back to the native input.
      defaultValue={start}
      onChangeText={(text) => {
        draft.current = text;
      }}
      onSubmitEditing={submit}
      onBlur={submit}
      onKeyPress={(event) => {
        if (event.nativeEvent.key === "Escape") onCancel();
      }}
      placeholder={label}
      placeholderTextColor={theme.colors.foregroundMuted}
      style={styles.input}
    />
  );
}

export function GroupHeader({
  group,
  statusKeys,
  count,
  collapsed,
  renaming,
  dragging,
  view,
  onToggle,
  onRename,
  onCancelRename,
  onNewWorkspace,
  onMenu,
  relation,
}: {
  group: ProjectGroup;
  /** Ref keys of the group's projects and their sub-projects. */
  statusKeys: readonly string[];
  count: number;
  collapsed: boolean;
  renaming: boolean;
  dragging: boolean;
  view: PluginSidebarViewProps;
  onToggle: (id: string) => void;
  onRename: (id: string, name: string) => void;
  onCancelRename: () => void;
  /** Opens the group's project list, or the new folder dialog for an empty group. */
  onNewWorkspace: (id: string) => void;
  onMenu: (id: string) => void;
  relation?: FoldRelation;
}) {
  const look = useLook();
  const styles = useRowStyles(view.theme);
  const controller = useDrag();
  const slotRef = useDragSlot(`g:${group.id}`, { kind: "group", groupId: group.id });
  const hover = useHover(view.layout, relation?.onHover, renaming);
  const muted = view.theme.colors.foregroundMuted;
  const t = useT();
  const decorations = useDecorations();
  const decoration = decorations.get("groups", group.id);
  const decorate = useCallback(() => {
    if (controller.recentlyDropped()) return;
    decorations.open({ kind: "groups", key: group.id, name: group.name });
  }, [controller, decorations, group.id, group.name]);
  const members = useMemo(() => new Set(statusKeys), [statusKeys]);
  const inside = (item: PluginWorkspaceSnapshot) => members.has(projectKeyOf(item)) && isListed(item, look);
  const status = useFoldedStatus(collapsed && look.showFoldedStatus ? inside : null);
  const holdsActive = useHoldsActive(view, collapsed ? inside : null);
  const color = decoration.color && ink(view.theme, decoration.color, { filled: holdsActive || relation?.highlighted });

  const toggle = useCallback(() => {
    if (controller.recentlyDropped()) return;
    onToggle(group.id);
  }, [controller, onToggle, group.id]);
  const handle = useDragHandle({ kind: "group", id: group.id, label: group.name }, toggle);

  const button = { color: muted, size: look.icon, theme: view.theme, touch: !hover.canHover, onHoverIn: hover.onHoverIn };
  const create = useCallback(() => {
    if (controller.recentlyDropped()) return;
    onNewWorkspace(group.id);
  }, [controller, onNewWorkspace, group.id]);

  if (renaming) {
    return (
      <View ref={slotRef} style={styles.header}>
        <Icon name="FolderPen" size={look.icon} color={muted} />
        <NameField
          initial={group.name}
          label={t("group.nameLabel")}
          theme={view.theme}
          onSubmit={(name) => onRename(group.id, name)}
          onCancel={onCancelRename}
        />
      </View>
    );
  }

  return (
    <View
      ref={slotRef}
      {...handle.pressCapture}
      {...hover.focusProps}
      {...rowMenuProps(() => onMenu(group.id))}
      style={dragging ? { opacity: 0.4 } : undefined}
    >
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t(collapsed ? "common.expand" : "common.collapse", { name: group.name })}
        accessibilityState={{ expanded: !collapsed }}
        aria-expanded={!collapsed}
          {...sidebarNavProps({ pgNav: "" })}
          accessibilityHint={t("group.dragHint")}
        onPress={toggle}
        onLongPress={handle.onLongPress}
        onPressOut={handle.onPressOut}
        onHoverIn={hover.onHoverIn}
        onHoverOut={hover.onHoverOut}
        style={styles.header}
      >
        <FoldedFill theme={view.theme} inset={4} holdsActive={holdsActive} highlighted={relation?.highlighted} />
        <Icon name={collapsed ? "ChevronRight" : "ChevronDown"} size={look.icon - 1} color={muted} />
        <Badged status={status} theme={view.theme} reserve={look.showFoldedStatus}>
          {decoration.icon ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t("group.decorate", { name: group.name })}
              onPress={decorate}
            >
              <DecorIcon
                icon={decoration.icon}
                fallback={null}
                color={color ?? muted}
                size={look.icon}
              />
            </Pressable>
          ) : null}
        </Badged>
        <NameLine
          {...hover.actions}
          slots={2}
          iconSize={look.icon}
          detail={
            <Text selectable={false} style={styles.detail}>
              {count}
            </Text>
          }
          buttons={
            <>
              <ActionButton {...button} icon="Plus" label={t("project.newWorkspace", { name: group.name })} onPress={create} />
              <ActionButton
                {...button}
                icon="Ellipsis"
                label={t("project.actions", { name: group.name })}
                onPress={() => onMenu(group.id)}
              />
            </>
          }
        >
          <Text
            selectable={false}
            numberOfLines={1}
            style={[styles.groupName, color ? { color } : null]}
          >
            {group.name}
          </Text>
        </NameLine>
      </Pressable>
    </View>
  );
}

/**
 * A small host name after a project name, so projects of different hosts can be told apart. It is
 * cut before the name is, down to its first letter.
 */
export function HostTag({ label, theme }: { label: string; theme: Theme }) {
  const look = useLook();
  return (
    <Text
      selectable={false}
      numberOfLines={1}
      style={{
        flexShrink: 1000,
        minWidth: 28,
        maxWidth: 96,
        color: theme.colors.foregroundMuted,
        fontSize: Math.max(9, look.small - 1),
        lineHeight: look.smallLine,
        paddingHorizontal: 5,
        borderRadius: 4,
        borderWidth: 1,
        borderColor: theme.colors.border,
      }}
    >
      {label}
    </Text>
  );
}

/** A project's name with its host's tag right after it. */
export function ProjectName({ name, color, host, theme }: {
  name: string;
  color?: string | null;
  host?: string | null;
  theme: Theme;
}) {
  const look = useLook();
  // The name shrinks to fit next to the host tag instead of filling the row, which would push the
  // tag to the far edge. `flex: 0` would collapse it on web, so drop `flex` altogether.
  const { flex: _fill, ...text } = useRowStyles(theme).projectName;
  return (
    <View style={{ ...nameBox(look), flexDirection: "row", alignItems: "center", gap: NAME_GAP }}>
      <Text selectable={false} numberOfLines={1} style={[{ ...text, flexShrink: 1 }, color ? { color } : null]}>
        {name}
      </Text>
      {host ? <HostTag label={host} theme={theme} /> : null}
    </View>
  );
}

export function UngroupedHeader({
  projects,
  count,
  collapsed,
  view,
  onToggle,
  hostId = null,
  hostLabel = null,
  relation,
}: {
  /** Ref keys of the projects in no group and their sub-projects. */
  projects: readonly string[];
  count: number;
  collapsed: boolean;
  view: PluginSidebarViewProps;
  onToggle: () => void;
  /** Set when Ungrouped is split by host: this section holds that host's projects. */
  hostId?: string | null;
  hostLabel?: string | null;
  relation?: FoldRelation;
}) {
  const look = useLook();
  const styles = useRowStyles(view.theme);
  const t = useT();
  const slotRef = useDragSlot(hostId ? `ungrouped:${hostId}` : "ungrouped", { kind: "ungrouped", hostId });
  const title = hostLabel ? `${t("sidebar.ungrouped")} · ${hostLabel}` : t("sidebar.ungrouped");
  const controller = useDrag();
  const muted = view.theme.colors.foregroundMuted;
  const toggle = useCallback(() => {
    if (controller.recentlyDropped()) return;
    onToggle();
  }, [controller, onToggle]);
  const members = useMemo(() => new Set(projects), [projects]);
  const inside = (item: PluginWorkspaceSnapshot) => members.has(projectKeyOf(item)) && isListed(item, look);
  const status = useFoldedStatus(collapsed && look.showFoldedStatus ? inside : null);
  const holdsActive = useHoldsActive(view, collapsed ? inside : null);
  return (
    <View ref={slotRef}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t(collapsed ? "common.expand" : "common.collapse", { name: title })}
        accessibilityState={{ expanded: !collapsed }}
        aria-expanded={!collapsed}
        {...sidebarNavProps({ pgNav: "" })}
        onPress={toggle}
        onHoverIn={() => relation?.onHover(true)}
        onHoverOut={() => relation?.onHover(false)}
        style={styles.header}
      >
        <FoldedFill theme={view.theme} inset={4} holdsActive={holdsActive} highlighted={relation?.highlighted} />
        <Icon name={collapsed ? "ChevronRight" : "ChevronDown"} size={look.icon - 1} color={muted} />
        <Badged status={status} theme={view.theme} reserve={look.showFoldedStatus}>
          {null}
        </Badged>
        <Text selectable={false} numberOfLines={1} style={styles.mutedHeading}>
          {title}
        </Text>
        <Text selectable={false} style={styles.detail}>
          {count}
        </Text>
      </Pressable>
    </View>
  );
}

/** What a By status heading says: the status's dot and name in its color, and how many are in it. */
export function StatusTitle({ status, count, theme, filled }: {
  status: Indicator;
  count: number;
  theme: Theme;
  /** There is a row's fill behind it. */
  filled?: boolean;
}) {
  const { statusColors, statusTitle: { size, line, dot } } = useLook();
  const styles = useRowStyles(theme);
  const t = useT();
  const color = indicatorColor(status, theme, statusColors);
  // Done has no color of its own.
  const titleColor = status === "done" ? null : { color: ink(theme, color, { filled }) };
  return (
    <>
      <View style={{ width: dot, height: dot, borderRadius: dot / 2, backgroundColor: color }} />
      <Text selectable={false} numberOfLines={1} style={[styles.mutedHeading, { fontSize: size, lineHeight: line }, titleColor]}>
        {t(`status.${status}`)}
      </Text>
      <Text selectable={false} style={styles.detail}>{count}</Text>
    </>
  );
}

/** The heading of a section in By status. */
export function StatusHeader({
  status,
  members,
  collapsed,
  view,
  onToggle,
  relation,
}: {
  status: Indicator;
  /** Ref keys of the section's workspaces. */
  members: readonly string[];
  collapsed: boolean;
  view: PluginSidebarViewProps;
  onToggle: () => void;
  relation?: FoldRelation;
}) {
  const look = useLook();
  const styles = useRowStyles(view.theme);
  const t = useT();
  const title = t(`status.${status}`);
  const inside = (item: PluginWorkspaceSnapshot) => members.includes(item.ref.key);
  const holdsActive = useHoldsActive(view, collapsed ? inside : null);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={t(collapsed ? "common.expand" : "common.collapse", { name: title })}
      accessibilityState={{ expanded: !collapsed }}
      aria-expanded={!collapsed}
      {...sidebarNavProps({ pgNav: "" })}
      onPress={onToggle}
      onHoverIn={() => relation?.onHover(true)}
      onHoverOut={() => relation?.onHover(false)}
      style={[styles.header, { minHeight: look.statusTitle.row }]}
    >
      <FoldedFill theme={view.theme} inset={4} holdsActive={holdsActive} highlighted={relation?.highlighted} />
      <Icon
        name={collapsed ? "ChevronRight" : "ChevronDown"}
        size={look.icon - 1}
        color={view.theme.colors.foregroundMuted}
      />
      <StatusTitle status={status} count={members.length} theme={view.theme} filled={holdsActive || relation?.highlighted} />
    </Pressable>
  );
}

export function EmptyGroupRow({ groupId, view }: { groupId: string; view: PluginSidebarViewProps }) {
  const look = useLook();
  const styles = useRowStyles(view.theme);
  const t = useT();
  const slotRef = useDragSlot(`e:${groupId}`, { kind: "empty", groupId });
  return (
    <View ref={slotRef} style={[styles.row, { paddingLeft: look.emptyIndent }]}>
      <Text selectable={false} style={styles.hint}>
        {t("sidebar.dropHere")}
      </Text>
    </View>
  );
}

const INDICATOR_COLOR = {
  running: "accent",
  waiting: "accent",
  needs_input: "statusWarning",
  failed: "statusDanger",
  attention: "statusSuccess",
} as const;

/** The status dot color for an indicator, as picked in the settings or from the theme; transparent when done. */
export function indicatorColor(indicator: Indicator, theme: Theme, picked: Look["statusColors"]): string {
  if (indicator === "done") return "transparent";
  return picked[indicator] ?? theme.colors[INDICATOR_COLOR[indicator]];
}

/** Width of the status dot's slot. A pet needs room to hop; tree lines center on this slot. */
export function statusSlotWidth(runningIndicator: Look["runningIndicator"]): number {
  return isPet(runningIndicator) ? 22 : 12;
}

/** Negative left pull for a pet slot, bounded by the free horizontal room before the rail. */
export function petLeftMargin(availableLeft: number): number {
  const pull = Math.max(0, Math.min(PET_OVERHANG, Math.floor(availableLeft)));
  return pull === 0 ? 0 : -pull;
}

export function StatusDot({ color, running = false, theme, inTree = false, leftRoom = PET_OVERHANG }: {
  color: string;
  running?: boolean;
  theme: Theme;
  inTree?: boolean;
  leftRoom?: number;
}) {
  const { runningIndicator, statusColors } = useLook();
  // Use the existing indent in project rows, clamped so pets stay clear of relationship rail dots.
  // Tree rows need the indent for their guides.
  const slot = isPet(runningIndicator)
    ? { width: statusSlotWidth(runningIndicator), marginLeft: inTree ? 0 : petLeftMargin(leftRoom), marginRight: 1 }
    : { width: statusSlotWidth(runningIndicator) };
  return (
    <View
      pointerEvents="none"
      style={{ ...slot, height: 12, flexShrink: 0, alignItems: "center", justifyContent: "center" }}
    >
      {running ? (
        <RunningSpinner color={statusColors.running ?? (isPet(runningIndicator) ? theme.colors.foreground : color)} size={12} kind={runningIndicator} />
      ) : (
        <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: color }} />
      )}
    </View>
  );
}

/** A workspace that appears under its project row. */
export function isListed(
  item: PluginWorkspaceSnapshot,
  look: Pick<Look, "showPinned" | "showBackground">,
): boolean {
  // Pinned workspaces live in the Pinned section unless the user hid it.
  return (!look.showPinned || !item.pinnedAt) && (look.showBackground || !item.background) && !item.archivingAt;
}

/** Whether a project row has any workspaces or sub-projects listed beneath it. */
export function hasListedRows(listedWorkspaces: number, subProjects: number): boolean {
  return listedWorkspaces > 0 || subProjects > 0;
}

const NOOP = () => {};

/**
 * Most urgent workspace status for a folded row, or "done" when `where` is null.
 * Grouping by indicator returns only the statuses present, not every workspace.
 */
function useFoldedStatus(where: ((item: PluginWorkspaceSnapshot) => boolean) | null): Indicator {
  const groups = useWorkspaces({ where: where ?? (() => false), groupBy: (item) => item.indicator });
  return mostUrgent(groups.map((group) => group.key));
}

/** True when the open workspace matches `where`, so a folded row can show it is inside. */
function useHoldsActive(
  view: PluginSidebarViewProps,
  where: ((item: PluginWorkspaceSnapshot) => boolean) | null,
): boolean {
  const key = view.active.workspace?.key;
  const hits = useWorkspaces({ where: (item) => !!where && item.ref.key === key && where(item) });
  return hits.length > 0;
}

/** How a heading that can fold takes part in the highlight of related rows. */
export interface FoldRelation {
  /** It is folded and hides part of a highlighted family. */
  highlighted: boolean;
  onHover(hovering: boolean): void;
}

/**
 * The fill behind a folded row: the open workspace's when it hides that one, or else the highlight of
 * related rows. `inset` matches the selected workspace row's side margin on rows that
 * have none of their own.
 */
function FoldedFill({ theme, inset, holdsActive, highlighted = false }: {
  theme: Theme;
  inset: number;
  holdsActive: boolean;
  highlighted?: boolean;
}) {
  if (!holdsActive && !highlighted) return null;
  return (
    <View
      pointerEvents="none"
      style={{
        position: "absolute",
        top: 0,
        bottom: 0,
        left: inset,
        right: inset,
        borderRadius: 6,
        // On web a positioned view paints over the arrow beside it, which is a plain svg.
        zIndex: -1,
        backgroundColor: holdsActive ? openFill(theme) : relatedFill(theme),
      }}
    />
  );
}

/**
 * Paseo's folded-project badge: alert for input, spinner for running, dot otherwise.
 * `backdrop` cuts it out of the icon it sits on.
 */
function StatusBadge({
  status,
  theme,
  backdrop,
}: {
  status: Indicator;
  theme: Theme;
  backdrop: boolean;
}) {
  const t = useT();
  const { runningIndicator, statusColors } = useLook();
  if (status === "done") return null;
  const color = indicatorColor(status, theme, statusColors);
  return (
    <View
      accessible
      accessibilityRole="text"
      accessibilityLabel={t(`status.${status}`)}
      pointerEvents="none"
      style={{
        width: 12,
        height: 12,
        borderRadius: 6,
        alignItems: "center",
        justifyContent: "center",
        backgroundColor: backdrop ? sidebarGround(theme) : undefined,
      }}
    >
      {status === "running" ? (
        <RunningSpinner color={statusColors.running ?? (isPet(runningIndicator) ? theme.colors.foreground : color)} size={10} kind={runningIndicator} />
      ) : status === "needs_input" ? (
        <Icon name="CircleAlert" size={11} color={color} />
      ) : (
        <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: color }} />
      )}
    </View>
  );
}

/**
 * Puts the status badge on the icon's lower right corner, like Paseo. Without an icon the badge
 * takes the icon's place, in a slot kept while `reserve` is on so the name never shifts.
 */
export function Badged({
  status,
  theme,
  reserve,
  children,
}: {
  status: Indicator;
  theme: Theme;
  reserve: boolean;
  children: ReactNode;
}) {
  if (!children) {
    return reserve ? (
      <View style={{ width: 12, height: 12 }}>
        <StatusBadge status={status} theme={theme} backdrop={false} />
      </View>
    ) : null;
  }
  if (status === "done") return <>{children}</>;
  return (
    <View>
      {children}
      <View pointerEvents="none" style={{ position: "absolute", right: -4, bottom: -4 }}>
        <StatusBadge status={status} theme={theme} backdrop />
      </View>
    </View>
  );
}

export interface WorkspaceTabs {
  count: number;
  expanded: boolean;
  selected: boolean;
  toggle(): void;
}

/** Roughly the width of `TabDisclosure`, with the space before it. */
const TAB_TOGGLE_WIDTH = 40;

export function TabDisclosure({ tabs, name, theme }: {
  tabs: Omit<WorkspaceTabs, "selected">;
  name: string;
  theme: Theme;
}) {
  const look = useLook();
  const t = useT();
  const styles = useRowStyles(theme);
  return (
    <Pressable
      {...sidebarNavProps({ pgNav: "" })}
      accessibilityRole="button"
      accessibilityLabel={t(tabs.expanded ? "relation.collapseTabs" : "relation.expandTabs", {
        name, count: tabs.count,
      })}
      accessibilityState={{ expanded: tabs.expanded }}
      aria-expanded={tabs.expanded}
      hitSlop={3}
      onPress={(event) => { event?.stopPropagation(); tabs.toggle(); }}
      style={({ pressed }) => ({
        flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 3,
        paddingHorizontal: 4, minHeight: look.row - 4, minWidth: 30, borderRadius: 5,
        backgroundColor: pressed ? openFill(theme) : undefined,
      })}
    >
      <Text style={styles.detail}>{tabs.count}</Text>
      <Icon name={tabs.expanded ? "ChevronDown" : "ChevronRight"} size={look.icon} color={theme.colors.foregroundMuted} />
    </Pressable>
  );
}

export function useRowWorkspace(reference: WorkspaceRef, showProject: boolean) {
  const look = useLook();
  return useWorkspace(reference, (item) => ({
    title: (look.workspaceTitle === "branch" ? item.branch : null) ?? item.title ?? item.name,
    indicator: item.indicator,
    indicatorLabel: item.indicatorLabel,
    additions: item.diffStat?.additions ?? 0,
    deletions: item.diffStat?.deletions ?? 0,
    project: showProject ? item.projectDisplayName : null,
    branch: item.branch,
    labels: item.labels,
    enteredAt: item.statusEnteredAt,
    worktree: item.kind === "worktree",
  }));
}

// Add two points above and below just the single-line workspace title.
export function workspaceRowHeight(look: Look, hasDetails: boolean) {
  return hasDetails || look.touch ? look.row : look.row + 4;
}

/** What ends a workspace's row, from the Row details setting: its changed lines, its time or nothing. */
export function workspaceDetail(
  workspace: { additions: number; deletions: number; enteredAt?: string | null },
  look: Look,
  theme: Theme,
  style: object,
): ReactNode {
  if (look.trailing === "diff" && (workspace.additions || workspace.deletions)) {
    return (
      <Text selectable={false} numberOfLines={1} style={style}>
        <Text style={{ color: theme.colors.statusSuccess }}>+{workspace.additions}</Text>{" "}
        <Text style={{ color: theme.colors.statusDanger }}>−{workspace.deletions}</Text>
      </Text>
    );
  }
  if (look.trailing === "timestamp" && workspace.enteredAt) return <TimeAgo iso={workspace.enteredAt} style={style} />;
  return null;
}

/** What a row does when it is pressed or hovered. */
interface WorkspaceRowActions {
  open(): void;
  onHover(hovered: boolean): void;
  toggleTabs(): void;
  menu(): void;
  archive(confirm: boolean): void;
}

export function WorkspaceRow({
  reference,
  indent,
  view,
  onMenu,
  onArchive,
  onOpen,
  relation,
  tabs,
  showProject = false,
  hostLabel = null,
  drag,
}: {
  reference: WorkspaceRef;
  indent: number;
  view: PluginSidebarViewProps;
  onMenu: (reference: WorkspaceRef) => void;
  /** `confirm` is true for a worktree or a run in progress, which archive only after asking. */
  onArchive?: (reference: WorkspaceRef, confirm: boolean) => void;
  onOpen?: (openDefault: () => void) => void;
  tabs?: WorkspaceTabs;
  relation?: {
    key: string;
    highlighted: boolean;
    open(): void;
    onHover(hovered: boolean): void;
    /** Must be the same element while it looks the same. */
    trailing: ReactNode;
  };
  showProject?: boolean;
  hostLabel?: string | null;
  /** Set where the row can be dragged within its project. Pinned rows have none. */
  drag?: WorkspaceDrag;
}) {
  const openDefault = relation?.open ?? (() => view.navigation.openWorkspace(reference));
  const actions = useLatest<WorkspaceRowActions>({
    open: () => (onOpen ? onOpen(openDefault) : openDefault()),
    onHover: (hovered) => relation?.onHover(hovered),
    toggleTabs: () => tabs?.toggle(),
    menu: () => onMenu(reference),
    archive: (confirm) => onArchive?.(reference, confirm),
  });
  return (
    <WorkspaceRowContent
      reference={reference}
      indent={indent}
      theme={view.theme}
      layout={view.layout}
      active={view.active.workspace?.key === reference.key && !(tabs?.expanded && tabs.selected)}
      agentKey={relation?.key}
      highlighted={relation?.highlighted ?? false}
      trailing={relation?.trailing}
      tabCount={tabs?.count}
      tabsExpanded={tabs?.expanded ?? false}
      archivable={onArchive !== undefined}
      showProject={showProject}
      hostLabel={hostLabel}
      drag={drag}
      actions={actions}
    />
  );
}

/**
 * The part of a workspace row that draws. It takes only what it shows, so that opening another
 * workspace or folding a group draws just the rows that then look different.
 */
const WorkspaceRowContent = memo(function WorkspaceRowContent({
  reference,
  indent,
  theme,
  layout,
  active,
  agentKey,
  highlighted,
  trailing: relationBadge,
  tabCount,
  tabsExpanded,
  archivable,
  showProject,
  hostLabel,
  drag,
  actions,
}: {
  reference: WorkspaceRef;
  indent: number;
  theme: Theme;
  layout: PluginSidebarViewProps["layout"];
  active: boolean;
  agentKey: string | undefined;
  highlighted: boolean;
  trailing: ReactNode;
  tabCount: number | undefined;
  tabsExpanded: boolean;
  archivable: boolean;
  showProject: boolean;
  hostLabel: string | null;
  drag: WorkspaceDrag | undefined;
  actions: Latest<WorkspaceRowActions>;
}) {
  const look = useLook();
  const styles = useRowStyles(theme);
  const onHover = useCallback((hovered: boolean) => actions.current.onHover(hovered), [actions]);
  const hover = useHover(layout, onHover);
  const t = useT();
  const picked = useDecorations().get("workspaces", reference.key).color;
  const workspace = useRowWorkspace(reference, showProject);
  const meta = useWorkspaceMeta(reference, workspace, { hostLabel });
  const open = () => actions.current.open();
  const handle = useOptionalDragHandle(
    drag
      ? { kind: "workspace", key: reference.key, label: workspace?.title ?? reference.id, ...drag }
      : null,
    open,
  );
  if (!workspace) return null;
  const color = indicatorColor(workspace.indicator, theme, look.statusColors);
  const { flex: _fill, ...titleStyle } = styles.workspaceName;
  const canArchive = archivable && hover.canHover;
  const button = {
    color: theme.colors.foregroundMuted,
    size: look.icon,
    theme,
    touch: !hover.canHover,
    onHoverIn: hover.onHoverIn,
  };
  const name = (
    // As tall as the badge, which adds no height of its own.
    <View style={{ ...nameBox(look), minHeight: look.row - 4, justifyContent: "center", paddingVertical: meta ? 3 : 0 }}>
      <Text
        selectable={false}
        numberOfLines={1}
        style={[
          titleStyle,
          picked ? { color: ink(theme, picked, { filled: active || highlighted }), opacity: 1 } : null,
          active || hover.hovered ? { opacity: 1 } : null,
        ]}
      >
        {workspace.title}
      </Text>
      {meta && <MetaLine {...meta} theme={theme} />}
    </View>
  );
  return (
    <View {...handle?.pressCapture} {...hover.focusProps} {...rowMenuProps(() => actions.current.menu())}>
      <Pressable
        {...sidebarNavProps({ pgNav: "", ...(agentKey ? { pgAgent: agentKey } : {}) })}
        accessibilityRole="button"
        accessibilityState={{ selected: active }}
        {...currentProps(active)}
        accessibilityLabel={
          workspace.indicatorLabel
            ? t("workspace.openWithStatus", { name: workspace.title, status: workspace.indicatorLabel })
            : t("workspace.open", { name: workspace.title })
        }
        accessibilityHint={handle ? t("workspace.dragHint") : undefined}
        // The click that ends a drag must not open the workspace.
        onPress={() => (handle?.recentlyDropped() ? undefined : open())}
        onLongPress={handle?.onLongPress}
        onPressOut={handle?.onPressOut}
        onHoverIn={hover.onHoverIn}
        onHoverOut={hover.onHoverOut}
        style={[
          styles.row, styles.rounded, { paddingLeft: indent, minHeight: workspaceRowHeight(look, !!meta) },
          active ? styles.selected : highlighted && { backgroundColor: relatedFill(theme) },
        ]}
      >
        {look.showStatusDots ? (
          <StatusDot
            theme={theme}
            color={color}
            running={workspace.indicator === "running"}
            leftRoom={look.showRelations ? ROUNDED_INSET + indent - RAIL_CONTENT_INSET : undefined}
          />
        ) : null}
        <NameLine
          {...hover.actions}
          slots={canArchive ? 2 : 1}
          iconSize={look.icon}
          badge={relationBadge}
          detail={workspaceDetail(workspace, look, theme, styles.detail)}
          // Archive must never take the tab toggle's place under the pointer.
          reserve={tabCount !== undefined ? "always" : relationBadge ? "fit" : undefined}
          buttons={
            <>
              {canArchive ? (
                <ActionButton
                  {...button}
                  icon="Archive"
                  label={t("workspace.archiveNamed", { name: workspace.title })}
                  onPress={() => actions.current.archive(workspace.worktree || isBusyIndicator(workspace.indicator))}
                />
              ) : null}
              <ActionButton
                {...button}
                icon="Ellipsis"
                label={t("workspace.actions", { name: workspace.title })}
                onPress={() => actions.current.menu()}
              />
            </>
          }
        >
          {tabCount === undefined ? name : (
            <View style={{ ...nameBox(look, TAB_TOGGLE_WIDTH), flexDirection: "row", alignItems: "center", gap: NAME_GAP }}>
              {name}
              <TabDisclosure
                tabs={{ count: tabCount, expanded: tabsExpanded, toggle: () => actions.current.toggleTabs() }}
                name={workspace.title}
                theme={theme}
              />
            </View>
          )}
        </NameLine>
      </Pressable>
    </View>
  );
});

function MetaLabelChips({
  hostId,
  labels,
  theme,
}: {
  hostId: string;
  labels: readonly string[];
  theme: Theme;
}) {
  const look = useLook();
  const catalog = useLabelCatalog(hostId);
  return (
    <>
      {labels.map((label) => (
        <LabelChip
          key={`label:${labelKey(label)}`}
          name={label}
          color={catalog.colors.get(labelKey(label))}
          theme={theme}
          fontSize={look.small}
          lineHeight={look.smallLine}
        />
      ))}
    </>
  );
}

/** Match the PR against the actual branch even when the branch text is hidden. */
export function useWorkspaceMeta(
  ref: WorkspaceRef,
  workspace: ReturnType<typeof useRowWorkspace>,
  {
    project = workspace?.project,
    title = workspace?.title,
    hostLabel = null,
  }: { project?: string | null; title?: string; hostLabel?: string | null } = {},
) {
  const look = useLook();
  const pr = usePullRequest(ref, workspace?.branch);
  if (!workspace) return null;
  const branch = look.showBranch && workspace.branch && workspace.branch !== title ? workspace.branch : null;
  const labels = look.showLabels ? workspace.labels : [];
  return pr || project || hostLabel || branch || labels.length
    ? { hostId: ref.hostId, project, hostLabel, branch, labels, pr }
    : null;
}

/** The app's own text for this line, whatever size the rest of the sidebar has. */
function nativeMetaText(theme: Theme) {
  const size = appFontSize(theme)?.sm ?? 12;
  return { fontSize: size, lineHeight: Math.max(16, Math.round(size * 1.34)), color: theme.colors.foregroundMuted };
}

function pullRequestIcon(state: PullRequest["state"], theme: Theme) {
  switch (state) {
    case "open": return ["GitPullRequest", theme.colors.statusSuccess];
    case "closed": return ["GitPullRequestClosed", theme.colors.statusDanger];
    // PluginTheme omits statusMerged. Use Paseo’s dark and light defaults.
    case "merged": return ["GitMerge", isDark(theme) ? "#a890d5" : "#7347af"];
  }
}

// Paseo 0.21.5 keeps WorkspaceMetaRow private. Use the same host Lucide
// icons and link policy, including the external-link affordance on hover.
export function PullRequestDetails({ pr, theme }: {
  pr: Omit<PullRequest, "url"> & { url?: string };
  theme: Theme;
}) {
  const t = useT();
  const [hovered, setHovered] = useState(false);
  const { colors } = theme;
  const { url } = pr;
  const [name, color] = pullRequestIcon(pr.state, theme);
  const suffix = pr.state === "open" ? "" : " " + t(`pr.${pr.state}`);
  const content = (
    <>
      <Icon name={hovered ? "ExternalLink" : name} size={12} color={hovered ? colors.foreground : color} />
      <Text
        selectable={false}
        numberOfLines={1}
        style={[nativeMetaText(theme), { color: colors.foreground, fontVariant: ["tabular-nums"] }]}
      >
        {pr.number}{suffix}
      </Text>
    </>
  );
  const style = { flexDirection: "row", alignItems: "center", gap: 3, flexShrink: 0 } as const;
  // The settings sample has no destination.
  return (
    <>
      {url ? (
        <Pressable
          accessibilityRole="link"
          accessibilityLabel={t("pr.link", { number: pr.number })}
          hitSlop={4}
          onHoverIn={() => setHovered(true)}
          onHoverOut={() => setHovered(false)}
          onPressIn={(event) => event.stopPropagation()}
          onPress={(event) => {
            event.stopPropagation();
            void openExternalUrl(url).catch(() => {});
          }}
          style={({ pressed }) => [style, pressed && { opacity: 0.82 }]}
        >
          {content}
        </Pressable>
      ) : <View style={style}>{content}</View>}
      {pr.checks && <Checks checks={pr.checks} theme={theme} />}
    </>
  );
}

// The SDK exposes Lucide icons, but no native quarter-filled progress icon.
function checksIcon(checks: CheckSummary) {
  if (checks.state === "passed") return "CircleCheck";
  if (checks.state === "failed") return "CircleX";
  if (!checks.quarters) return "Circle";
  const arc = ["", "0 1 19 12", "0 1 12 19", "1 1 5 12"][checks.quarters];
  return { svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24">
    <circle cx="12" cy="12" r="11" stroke="currentColor" stroke-width="2" fill="none"/>
    <path d="M12 12V5A7 7 0 ${arc}Z" fill="currentColor"/></svg>` };
}

function Checks({ checks, theme }: { checks: CheckSummary; theme: Theme }) {
  const t = useT();
  const color = {
    passed: theme.colors.statusSuccess,
    failed: theme.colors.statusDanger,
    running: theme.colors.statusWarning,
  }[checks.state];
  return (
    <View
      accessible
      accessibilityLabel={t(`checks.${checks.state}Accessible`)}
      style={{ flexDirection: "row", alignItems: "center", gap: 3, minWidth: 0, flexShrink: 1 }}
    >
      <Icon icon={checksIcon(checks)} size={12} color={color} />
      <Text selectable={false} numberOfLines={1} style={[nativeMetaText(theme), { color, flexShrink: 1 }]}>
        {t(`checks.${checks.state}`)}
      </Text>
    </View>
  );
}

/** Keep the plugin's original metadata order and spacing on rows without a PR. */
export function MetaLine({
  pr,
  hostId,
  project = null,
  hostLabel = null,
  branch,
  labels,
  theme,
}: {
  hostId: string;
  pr?: PullRequest;
  project?: string | null;
  hostLabel?: string | null;
  branch: string | null;
  labels: readonly string[];
  theme: Theme;
}) {
  const look = useLook();
  const styles = useRowStyles(theme);
  const detail = pr ? nativeMetaText(theme) : styles.detail;
  const identity = (name: string, icon: string) => (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 3, flexShrink: 1, minWidth: 0 }}>
      <Icon name={icon} size={pr ? 12 : look.small} color={theme.colors.foregroundMuted} />
      <Text selectable={false} numberOfLines={1} style={[detail, { flexShrink: 1 }]}>
        {name}
      </Text>
    </View>
  );
  const projectItem = project ? identity(project, "Folder") : null;
  const hostItem = hostLabel ? <HostTag label={hostLabel} theme={theme} /> : null;
  const originItem = projectItem && hostItem ? (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 4, flexShrink: 1, minWidth: 0 }}>
      {projectItem}
      {hostItem}
    </View>
  ) : projectItem ?? hostItem;
  const branchItem = branch && identity(branch, "GitBranch");
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: pr ? 8 : 4, minWidth: 0, overflow: "hidden" }}>
      {pr ? (
        <>
          {branchItem}
          {originItem}
          <PullRequestDetails pr={pr} theme={theme} />
        </>
      ) : (
        <>
          {originItem}
          {(project || hostLabel) && (branch || labels.length) ? <Text style={styles.detail}>·</Text> : null}
          {branchItem}
          {branch && labels.length ? <Text style={styles.detail}>·</Text> : null}
        </>
      )}
      {labels.length ? <MetaLabelChips hostId={hostId} labels={labels} theme={theme} /> : null}
    </View>
  );
}

const MINUTE_MS = 60_000;
const STATIC_AGE_MS = 7 * 24 * 60 * 60 * 1000;
const minuteListeners = new Set<() => void>();
let minuteTimer: ReturnType<typeof setInterval> | null = null;
let minuteNow = Date.now();

function subscribeMinuteClock(listener: () => void): () => void {
  minuteListeners.add(listener);
  if (minuteTimer === null) {
    minuteTimer = setInterval(() => {
      minuteNow = Date.now();
      for (const notify of minuteListeners) notify();
    }, MINUTE_MS);
  }
  return () => {
    minuteListeners.delete(listener);
    if (minuteListeners.size === 0 && minuteTimer !== null) {
      clearInterval(minuteTimer);
      minuteTimer = null;
    }
  };
}

function needsMinuteTick(iso: string, now: number): boolean {
  const time = Date.parse(iso);
  return Number.isFinite(time) && now - time < STATIC_AGE_MS;
}

/** A compact age that keeps itself current via a shared minute clock while under 7 days old. */
export function TimeAgo({ iso, style }: { iso: string; style: object }) {
  const [state, setState] = useState(() => ({ iso, now: Date.now() }));
  const now = state.iso === iso ? state.now : Date.now();
  if (state.iso !== iso) setState({ iso, now });
  const live = needsMinuteTick(iso, now);
  useEffect(() => {
    if (!live) return;
    return subscribeMinuteClock(() => setState((prev) => ({ iso: prev.iso, now: minuteNow })));
  }, [live]);
  return (
    <Text selectable={false} numberOfLines={1} style={style}>
      {compactTimeAgo(iso, now)}
    </Text>
  );
}

/** What a project's heading does when it is pressed or hovered. */
interface ProjectHeadingActions {
  onHover(hovered: boolean): void;
  toggle(): void;
  create(): void;
  menu(): void;
}

/** A project's own row. Like `WorkspaceRowContent`, it takes only what it shows. */
const ProjectHeading = memo(function ProjectHeading({
  reference,
  name,
  indent,
  draggable,
  expandable,
  collapsed,
  status,
  holdsActive,
  highlighted,
  hiddenRows,
  pinnedCount,
  hostLabel,
  theme,
  layout,
  actions,
}: {
  reference: ProjectRef;
  name: string;
  indent: number;
  draggable: boolean;
  expandable: boolean;
  collapsed: boolean;
  status: Indicator;
  holdsActive: boolean;
  highlighted: boolean;
  /** Workspaces and sub-projects that folding hides. 0 while the project is open. */
  hiddenRows: number;
  pinnedCount: number;
  hostLabel: string | null;
  theme: Theme;
  layout: PluginSidebarViewProps["layout"];
  actions: Latest<ProjectHeadingActions>;
}) {
  const look = useLook();
  const styles = useRowStyles(theme);
  const controller = useDrag();
  const onHover = useCallback((hovered: boolean) => actions.current.onHover(hovered), [actions]);
  const hover = useHover(layout, onHover);
  const muted = theme.colors.foregroundMuted;
  const t = useT();
  const decorations = useDecorations();
  const decoration = decorations.get("projects", reference.key);
  const color = decoration.color && ink(theme, decoration.color, { filled: holdsActive || highlighted });
  const decorate = useCallback(() => {
    if (controller.recentlyDropped()) return;
    decorations.open({ kind: "projects", key: reference.key, name });
  }, [controller, decorations, reference.key, name]);
  const toggle = useCallback(() => {
    if (!expandable || controller.recentlyDropped()) return;
    actions.current.toggle();
  }, [actions, controller, expandable]);
  const handle = useOptionalDragHandle(
    draggable ? { kind: "project", key: reference.key, label: name } : null,
    expandable ? toggle : NOOP,
  );
  const button = { color: muted, size: look.icon, theme, touch: !hover.canHover, onHoverIn: hover.onHoverIn };
  return (
    <View {...handle?.pressCapture} {...hover.focusProps} {...rowMenuProps(() => actions.current.menu())}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={expandable ? t(collapsed ? "common.expand" : "common.collapse", { name }) : name}
        accessibilityState={expandable ? { expanded: !collapsed } : undefined}
        aria-expanded={expandable ? !collapsed : undefined}
        {...sidebarNavProps({ pgNav: "" })}
        accessibilityHint={draggable ? t("project.dragHint") : undefined}
        onPress={expandable ? toggle : undefined}
        onLongPress={handle?.onLongPress}
        onPressOut={handle?.onPressOut}
        onHoverIn={hover.onHoverIn}
        onHoverOut={hover.onHoverOut}
        style={[styles.row, styles.rounded, { paddingLeft: indent }]}
      >
        <FoldedFill theme={theme} inset={0} holdsActive={holdsActive} highlighted={highlighted} />
        {expandable ? (
          <Icon name={collapsed ? "ChevronRight" : "ChevronDown"} size={look.icon - 1} color={muted} />
        ) : pinnedCount > 0 ? (
          <View
            accessible
            accessibilityRole="text"
            accessibilityLabel={t("project.pinnedCount", { count: pinnedCount })}
            style={{ width: look.icon - 1, alignItems: "center", justifyContent: "center" }}
          >
            <Icon name="Pin" size={Math.max(9, look.icon - 3)} color={muted} />
          </View>
        ) : (
          <View style={{ width: look.icon - 1 }} />
        )}
        <Badged status={status} theme={theme} reserve={look.showFoldedStatus}>
          {decoration.icon || look.showProjectIcons ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t("group.decorate", { name })}
              hitSlop={4}
              onPress={decorate}
              onHoverIn={hover.onHoverIn}
            >
              <ProjectIcon
                reference={reference}
                icon={decoration.icon}
                color={color ?? muted}
                size={look.icon}
              />
            </Pressable>
          ) : null}
        </Badged>
        <NameLine
          {...hover.actions}
          slots={2}
          iconSize={look.icon}
          detail={
            hiddenRows ? (
              <Text selectable={false} style={styles.detail}>
                {hiddenRows}
              </Text>
            ) : null
          }
          buttons={
            <>
              <ActionButton {...button} icon="Plus" label={t("project.newWorkspace", { name })} onPress={() => actions.current.create()} />
              <ActionButton {...button} icon="Ellipsis" label={t("project.actions", { name })} onPress={() => actions.current.menu()} />
            </>
          }
        >
          <ProjectName name={name} color={color} host={hostLabel} theme={theme} />
        </NameLine>
      </Pressable>
    </View>
  );
});

type RenderWorkspace = (workspace: WorkspaceRef, indent: number, rowIndex?: number, drag?: WorkspaceDrag) => ReactNode;
type RenderOverflow = (listKey: string, indent: number, count: number, expanded: boolean, rows: () => ReactNode) => ReactNode;

// A status change can rebuild every project's list. Only a change of order or membership affects dragging.
function useSteadyWorkspaces(rows: readonly WorkspaceRef[]) {
  const kept = useRef(rows);
  const previous = kept.current;
  if (rows !== previous && (rows.length !== previous.length || rows.some((row, i) => row.key !== previous[i].key))) {
    kept.current = rows;
  }
  return kept.current;
}

/** One project's workspaces. `listKey` says which of its lists: By status can have several (`listKeyIn`). */
function useWorkspaceList(projectKey: string, listKey: string, look: Look) {
  const { listed, previews, expandedProjects } = useContext(WorkspaceOrders);
  const workspaces = listed.get(listKey) ?? NO_WORKSPACES;
  const preview = previews.get(listKey);
  const expanded = expandedProjects.has(listKey);
  const shown = useSteadyWorkspaces(preview && !expanded ? preview : workspaces);
  const drag = useMemo(() => ({ projectKey, shown: shown.map((item) => item.key) }), [projectKey, shown]);
  const hidden = preview && !expanded && look.workspaceLimit !== "auto" && look.showFoldedStatus
    ? (item: PluginWorkspaceSnapshot) =>
        projectKeyOf(item) === projectKey && workspaces.some((row) => row.key === item.ref.key) &&
        !preview.some((row) => row.key === item.ref.key)
    : null;

  function renderRows(indent: number, renderWorkspace: RenderWorkspace, renderOverflow: RenderOverflow) {
    const row = (workspace: WorkspaceRef, index: number) => renderWorkspace(workspace, indent, index, drag);
    if (!preview) return shown.map(row);
    const overflowRows = () => {
      if (expanded) return shown.slice(preview.length).map((workspace, i) => row(workspace, i + preview.length));
      // The open workspace and unfinished work can come from anywhere in the sorted list.
      const visible = new Set(drag.shown);
      return workspaces.filter((workspace) => !visible.has(workspace.key))
        .map((workspace) => renderWorkspace(workspace, indent));
    };
    return (
      <>
        {(expanded ? shown.slice(0, preview.length) : shown).map(row)}
        {renderOverflow(listKey, indent, workspaces.length - preview.length, expanded, overflowRows)}
      </>
    );
  }

  return { workspaces, hidden, renderRows };
}

export function ProjectBlock({
  reference,
  listKey = reference.key,
  groupId,
  section,
  nested,
  subProjects,
  collapsed,
  dragging,
  pinnedCount = 0,
  view,
  onToggle,
  onMenu,
  renameFrom = null,
  renameRow,
  onRename = NOOP,
  onCancelRename = NOOP,
  renderWorkspace,
  renderOverflow,
  hostLabel = null,
  relation,
  children,
}: {
  reference: ProjectRef;
  /** Which of the project's lists this block shows (`listKeyIn`). */
  listKey?: string;
  groupId: string | null;
  /**
   * The section of By status it shows in, with only its workspaces of that status. Its place follows
   * them, so it cannot be dragged there.
   */
  section?: Indicator;
  /** Shown under its parent project, one indent step in. */
  nested: boolean;
  /** Ref keys of the projects shown under this one; folding rolls their status up. */
  subProjects: readonly string[];
  collapsed: boolean;
  dragging: boolean;
  /** Number of this project's workspaces currently shown in the Pinned section. */
  pinnedCount?: number;
  view: PluginSidebarViewProps;
  onToggle: (listKey: string) => void;
  onMenu: (reference: ProjectRef, listKey: string) => void;
  /**
   * While renaming from the project's ⋯ menu, the name it showed then; the name becomes a text
   * field starting from it. Null otherwise.
   */
  renameFrom?: string | null;
  /** The row with the name field, while there is one. */
  renameRow?: Ref<View>;
  /** Called with the typed name. Submit and blur both call it. */
  onRename?: (reference: ProjectRef, typed: string) => void;
  onCancelRename?: () => void;
  renderWorkspace: RenderWorkspace;
  renderOverflow: RenderOverflow;
  /** Host name shown after the project name when several hosts are connected; null hides it. */
  hostLabel?: string | null;
  relation?: FoldRelation;
  /** Sub-project blocks, hidden while folded. */
  children?: ReactNode;
}) {
  const look = useLook();
  const styles = useRowStyles(view.theme);
  const project = useProject(reference, (item) => ({ name: item.displayName }));
  const { workspaces, hidden, renderRows } = useWorkspaceList(reference.key, listKey, look);
  const count = workspaces.length;
  const expandable = hasListedRows(count, subProjects.length);
  const rolledUp = (item: PluginWorkspaceSnapshot) =>
    (projectKeyOf(item) === reference.key || subProjects.includes(projectKeyOf(item))) && isListed(item, look) &&
    (!section || mostUrgent([item.indicator]) === section);
  const status = useFoldedStatus(collapsed && look.showFoldedStatus ? rolledUp : hidden);
  const holdsActive = useHoldsActive(view, collapsed ? rolledUp : null);
  // A sub-project sits where its parent's workspaces start.
  const shift = nested ? look.workspaceIndent - look.projectIndent : 0;
  const slotRef = useOptionalDragSlot(
    `p:${reference.key}`,
    section ? null : { kind: "project", projectKey: reference.key, groupId },
  );
  const t = useT();
  const actions = useLatest<ProjectHeadingActions>({
    onHover: (hovered) => relation?.onHover(hovered),
    toggle: () => onToggle(listKey),
    create: () => view.navigation.openProject(reference),
    menu: () => onMenu(reference, listKey),
  });
  const indent = look.projectIndent + shift;
  const workspaceIndent = look.workspaceIndent + shift;

  if (!project) return null;
  return (
    // A sub-project is no drop slot of its own: its parent's slot spans it, so a drop next to it
    // lands next to the parent.
    <View ref={nested ? undefined : slotRef} style={dragging ? { opacity: 0.4 } : undefined}>
      {renameFrom !== null ? (
        <View ref={renameRow} style={[styles.row, styles.rounded, { paddingLeft: indent }]}>
          <View style={{ width: look.icon - 1 }} />
          <Icon name="FolderPen" size={look.icon} color={view.theme.colors.foregroundMuted} />
          <NameField
            initial={renameFrom}
            label={t("project.nameLabel")}
            theme={view.theme}
            onSubmit={(typed) => onRename(reference, typed)}
            onCancel={onCancelRename}
          />
        </View>
      ) : (
        <ProjectHeading
          reference={reference}
          name={project.name}
          indent={indent}
          draggable={!section}
          expandable={expandable}
          collapsed={collapsed}
          status={status}
          holdsActive={holdsActive}
          highlighted={relation?.highlighted ?? false}
          hiddenRows={collapsed ? count + subProjects.length : 0}
          pinnedCount={pinnedCount}
          hostLabel={hostLabel}
          theme={view.theme}
          layout={view.layout}
          actions={actions}
        />
      )}
      {collapsed ? null : renderRows(workspaceIndent, renderWorkspace, renderOverflow)}
      {collapsed ? null : children}
    </View>
  );
}

export function SectionHeading({ title, view, status }: { title: string; view: PluginSidebarViewProps; status?: Indicator }) {
  const styles = useRowStyles(view.theme);
  return (
    <View style={styles.header}>
      <Text accessibilityRole="header" selectable={false} style={styles.mutedHeading}>
        {title}
      </Text>
      {status && status !== "done" ? <StatusBadge status={status} theme={view.theme} backdrop={false} /> : null}
    </View>
  );
}

/** The workspaces that belong to no project. Mounted only while one is listed. */
export function NoProjectSection({
  view,
  renderWorkspace,
  renderOverflow,
}: {
  view: PluginSidebarViewProps;
  renderWorkspace: RenderWorkspace;
  renderOverflow: RenderOverflow;
}) {
  const t = useT();
  const { hidden, renderRows } = useWorkspaceList(NO_PROJECT_KEY, NO_PROJECT_KEY, useLook());
  const status = useFoldedStatus(hidden);
  return (
    <View>
      <SectionHeading title={t("sidebar.noProject")} view={view} status={status} />
      {renderRows(18, renderWorkspace, renderOverflow)}
    </View>
  );
}

export function TextButton({
  icon,
  label,
  view,
  onPress,
}: {
  icon: string;
  label: string;
  view: PluginSidebarViewProps;
  onPress: () => void;
}) {
  const look = useLook();
  const styles = useRowStyles(view.theme);
  const muted = view.theme.colors.foregroundMuted;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={[styles.row, styles.rounded, { paddingLeft: 8, paddingRight: 8, minWidth: 0 }]}
    >
      <Icon name={icon} size={look.icon} color={muted} />
      <Text selectable={false} numberOfLines={1} style={[styles.detail, { flexShrink: 1 }]}>
        {label}
      </Text>
    </Pressable>
  );
}
