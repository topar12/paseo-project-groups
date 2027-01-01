import {
  useAgents,
  useHosts,
  usePaseo,
  useProjects,
  useRpc,
  useSettings,
  useWorkspaces,
  type AgentRef,
  type PluginSidebarViewProps,
  type ProjectRef,
  type WorkspaceRef,
} from "@getpaseo/plugin/client";
import { Icon, ScrollView, useToast } from "@getpaseo/plugin/client/ui";
import { Fragment, useCallback, useEffect, useMemo, useRef, useState, type ComponentProps, type ReactNode } from "react";
import { Animated, Platform, Pressable, Text, View, type ScrollView as NativeScrollView } from "react-native";
import { addFolderRpc, folderSuggestionsRpc, projectIdsRpc, removeProjectRpc, renameProjectRpc } from "../shared/rpc";
import {
  appearanceDocument,
  decorationsDocument,
  groupsDocument,
  layoutDocument,
  PASEO_WORKSPACE_LIMIT,
  workspaceOrderDocument,
  type Decoration,
  type DecorationKind,
  type DecorationsValues,
  type ProjectGroup,
  type ViewMode,
} from "../shared/settings";
import { ink, openFill, relatedFill, sidebarGround } from "./colors";
import {
  DecorateDialog,
  DecorationsContext,
  DecorIcon,
  EMPTY_DECORATION,
  isEmptyDecoration,
  useDecorations,
  type DecorateTarget,
  type Decorations,
} from "./decor";
import {
  AddFolderDialog,
  ArchiveAgentDialog,
  DeleteGroupDialog,
  GroupMenuDialog,
  MoveProjectDialog,
  NewWorkspaceDialog,
  ProjectMenuDialog,
  RemoveProjectDialog,
  WorkspaceMenuDialog,
  type MenuOrder,
} from "./dialogs";
import { DragProvider, useDragController } from "./drag";
import type { Hit } from "./hit";
import { useT } from "./i18n";
import { DisplayMenuButton } from "./display-menu";
import { appFontSize, DEFAULT_APPEARANCE, LookContext, lookFrom, toolPadding, TOUCH_OS, useLook, useViewActions } from "./look";
import { PullRequests, usePullRequests } from "./pull-requests";
import { useProviderSubagents } from "./provider-subagents";
import { ProjectIcon } from "./project-icon";
import {
  addGroup,
  canNest,
  compareManual,
  compareWorkspaceTimes,
  dropProjects,
  foldAllKeys,
  groupOfProject,
  listKeyIn,
  moveGroup,
  mostUrgent,
  moveWorkspace,
  nestProject,
  nextGroupName,
  NO_PROJECT_KEY,
  placeBelowParents,
  placeProject,
  parseProjectKey,
  projectKeyOf,
  projectSettingsPath,
  removeGroup,
  renameGroup,
  savedWorkspaceOrder,
  sectionOf,
  sidebarLayout,
  STATUS_SECTIONS,
  statusSections,
  type DragSubject,
  type DropTarget,
  type Parents,
  type Placement,
  type StatusSection,
} from "./model";
import {
  ActionButton,
  EmptyGroupRow,
  GroupHeader,
  ProjectBlock,
  NoProjectSection,
  SectionHeading,
  StatusHeader,
  TextButton,
  UngroupedHeader,
  WorkspaceOrders,
  canHover,
  hasListedRows,
  isListed,
  useListedWorkspaces,
  useRowStyles,
  type WorkspaceDrag,
  type WorkspaceOrderState,
} from "./rows";
import { useOptimisticSettings, useSettingsSaver, useSettingsValues, type SettingsTransform } from "./save";
import { agentRelationships, foldFamilies, relationshipFamilies, type AgentRelationships } from "./relationship-model";
import { assignFamilyColors, useRelationshipRail } from "./relationship-rail";
import {
  FoldAnchor,
  LiveRelationshipRail,
  RelationshipWorkspace,
  RelationshipsList,
  createRelationshipHoverStore,
  type RelationshipActions,
} from "./relationships";
import { useReducedMotion } from "./running-spinner";
import { MovingRow, SectionMoves } from "./section-moves";
import { useStore, type Store } from "./store";
import { addTooltips, bindSidebarKeys, currentProps, hasFolderWindow, localHost } from "./web";
import { WorkspaceOverflow } from "./workspace-overflow";

const UNGROUPED_KEY = "u";
const WEB = Platform.OS === "web";

/** No plugin API opens it; on web the app's router follows a pushed URL without a reload. */
function navigateTo(path: string) {
  // The plugin builds without DOM types.
  const browser = globalThis as unknown as {
    history?: { pushState?(state: null, unused: string, url: string): void };
    dispatchEvent?(event: unknown): void;
    PopStateEvent?: new (type: string) => unknown;
  };
  if (
    typeof browser.history?.pushState !== "function" ||
    typeof browser.dispatchEvent !== "function" ||
    typeof browser.PopStateEvent !== "function"
  ) {
    return;
  }
  browser.history.pushState(null, "", path);
  browser.dispatchEvent(new browser.PopStateEvent("popstate"));
}
const EMPTY_GROUPS: readonly ProjectGroup[] = [];
const EMPTY_KEYS: readonly string[] = [];
const EMPTY_PARENTS: Parents = {};
const EMPTY_ORDERS: Readonly<Record<string, readonly string[]>> = {};
/** Startup and reconnects settle before a missing parent is checked with the daemon. */
const PARENT_CHECK_DELAY_MS = 3000;
const PARENT_CHECK_RETRY_MS = 30_000;
const EMPTY_DECORATIONS: DecorationsValues = { groups: {}, projects: {}, workspaces: {} };

type Theme = PluginSidebarViewProps["theme"];

type Dialog =
  /** `listKey` says which of the project's rows opened it. */
  | { kind: "project"; reference: ProjectRef; listKey: string }
  | { kind: "remove-project"; reference: ProjectRef }
  | { kind: "workspace"; reference: WorkspaceRef; step?: "archive" }
  | { kind: "archive-agent"; agent: AgentRef; name: string }
  | { kind: "delete-group"; group: ProjectGroup }
  | { kind: "new-workspace"; groupId: string; name: string }
  | { kind: "add-folder"; groupId: string; name: string }
  | { kind: "move-project"; key: string; open: string; from: string; groupId: string; name: string }
  | { kind: "group"; group: ProjectGroup }
  | { kind: "decorate"; target: DecorateTarget };

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** The place of `key` in a list, for its menu. Undefined when there is nothing to move it past. */
function menuOrder(
  keys: readonly string[],
  key: string,
  move: (step: -1 | 1, past: string) => void,
): MenuOrder | undefined {
  const index = keys.indexOf(key);
  if (index < 0 || keys.length < 2) return undefined;
  return {
    place: index + 1,
    of: keys.length,
    move: (step) => {
      const past = keys[index + step];
      if (past !== undefined) move(step, past);
    },
  };
}

/** A workspace's menu. Its place in the project is read here, since a dialog is drawn outside the plugin's tree. */
function WorkspaceMenu({ projectKey, listKey, onMove, ...dialog }: Omit<ComponentProps<typeof WorkspaceMenuDialog>, "order"> & {
  projectKey: string | undefined;
  /** Undefined where the project's order does not show. */
  listKey: string | undefined;
  onMove: (subject: DragSubject, target: DropTarget) => void;
}) {
  const { key } = dialog.reference;
  const shown = useListedWorkspaces(listKey ?? "").map((item) => item.key);
  const order = projectKey === undefined || listKey === undefined ? undefined : menuOrder(shown, key, (step, past) => {
    const before = step < 0 ? past : shown[shown.indexOf(past) + 1];
    onMove(
      { kind: "workspace", key, projectKey, label: "", shown },
      before === undefined
        ? { kind: "workspace-end", projectKey }
        : { kind: "workspace-before", projectKey, workspaceKey: before },
    );
  });
  return <WorkspaceMenuDialog {...dialog} order={order} />;
}

function DropIndicator({ store, theme }: { store: Store<Hit | null>; theme: Theme }) {
  const indicator = useStore(store)?.indicator;
  if (!indicator) return null;
  if (indicator.kind === "line") {
    return (
      <View
        style={{
          position: "absolute",
          left: 8,
          right: 8,
          top: indicator.y - 1,
          height: 2,
          borderRadius: 1,
          backgroundColor: theme.colors.accent,
          pointerEvents: "none",
        }}
      />
    );
  }
  return (
    <View
      style={{
        position: "absolute",
        left: 4,
        right: 4,
        top: indicator.y,
        height: indicator.height,
        borderRadius: 6,
        borderWidth: 1.5,
        borderColor: theme.colors.accent,
        pointerEvents: "none",
      }}
    />
  );
}

function Ghost({ subject, reference, y, theme }: {
  subject: DragSubject;
  reference?: ProjectRef;
  y: Animated.Value;
  theme: Theme;
}) {
  const look = useLook();
  const decoration = useDecorations().get(
    subject.kind === "group" ? "groups" : subject.kind === "workspace" ? "workspaces" : "projects",
    subject.kind === "group" ? subject.id : subject.key,
  );
  const color = decoration.color && ink(theme, decoration.color, { filled: true });
  return (
    <Animated.View
      style={{
        position: "absolute",
        left: 20,
        right: 8,
        top: 0,
        minHeight: look.row,
        // Opaque with a shadow so rows underneath never show through the dragged row.
        shadowColor: "#000",
        shadowOpacity: 0.18,
        shadowRadius: 10,
        shadowOffset: { width: 0, height: 3 },
        elevation: 6,
        paddingHorizontal: 10,
        flexDirection: "row",
        alignItems: "center",
        gap: 6,
        borderRadius: 6,
        borderWidth: 1,
        borderColor: theme.colors.accent,
        backgroundColor: theme.colors.surface1,
        pointerEvents: "none",
        transform: [{ translateY: y }],
      }}
    >
      {reference ? (
        <ProjectIcon
          reference={reference}
          icon={decoration.icon}
          color={color ?? theme.colors.foregroundMuted}
          size={look.icon}
        />
      ) : (
        <DecorIcon
          icon={decoration.icon}
          fallback={subject.kind === "group" ? "Layers" : subject.kind === "workspace" ? "AppWindow" : "Folder"}
          color={color ?? theme.colors.foregroundMuted}
          size={look.icon}
        />
      )}
      <Text
        numberOfLines={1}
        style={{
          color: color ?? theme.colors.foreground,
          fontSize: look.text,
          lineHeight: look.line,
        }}
      >
        {subject.label}
      </Text>
    </Animated.View>
  );
}

function StatusMessage({
  message,
  view,
  actions,
}: {
  message: string;
  view: PluginSidebarViewProps;
  actions?: { label: string; icon: string; onPress: () => void }[];
}) {
  const styles = useRowStyles(view.theme);
  return (
    <View style={{ padding: 12, gap: 4 }}>
      <Text style={styles.detail}>{message}</Text>
      {actions?.map((action) => (
        <TextButton
          key={action.label}
          icon={action.icon}
          label={action.label}
          view={view}
          onPress={action.onPress}
        />
      ))}
    </View>
  );
}

const STATUS_FOLD_KEYS = STATUS_SECTIONS.map((status) => `s:${status}`);

const MODE_LABELS = {
  project: "relation.projects",
  relation: "relation.relationships",
  status: "relation.statuses",
} as const satisfies Record<ViewMode, string>;

/** One of the views in the toolbar's switch. */
function ModeButton({ label, selected, theme, onPress }: {
  label: string;
  selected: boolean;
  theme: PluginSidebarViewProps["theme"];
  onPress: () => void;
}) {
  const look = useLook();
  const [hovered, setHovered] = useState(false);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ selected }}
      {...currentProps(selected)}
      hitSlop={4}
      onPress={onPress}
      onHoverIn={() => setHovered(true)}
      onHoverOut={() => setHovered(false)}
      style={{
        flexShrink: 1,
        justifyContent: "center",
        minHeight: look.touch ? 36 : 24,
        paddingHorizontal: 5,
        borderRadius: 6,
        // The fills of the rows below: the open one, and one under the pointer.
        backgroundColor: selected ? openFill(theme) : hovered ? relatedFill(theme) : undefined,
      }}
    >
      <Text
        selectable={false}
        numberOfLines={1}
        style={{
          color: selected || hovered ? theme.colors.foreground : theme.colors.foregroundMuted,
          fontSize: look.small,
          lineHeight: look.smallLine,
          // One weight for all, so the names keep their places when the view changes.
          fontWeight: "500",
        }}
      >
        {label}
      </Text>
    </Pressable>
  );
}

function ToolbarRow({
  view,
  allFolded,
  onCreateGroup,
  onFoldAll,
  mode,
  setMode,
}: {
  view: PluginSidebarViewProps;
  allFolded: boolean;
  onCreateGroup: () => void;
  onFoldAll: () => void;
  mode: ViewMode;
  setMode: (mode: ViewMode) => void;
}) {
  const t = useT();
  const look = useLook();
  const padding = toolPadding(look);
  const button = { color: view.theme.colors.foregroundMuted, size: look.icon, theme: view.theme, padding };
  return (
    <View
      style={{
        flexDirection: "row",
        // Where the view names leave no room beside them, the buttons take a second line.
        flexWrap: "wrap",
        alignItems: "center",
        paddingTop: 4,
        paddingBottom: 4,
        borderBottomWidth: 1,
        borderBottomColor: view.theme.colors.border,
      }}
    >
      {look.views.length > 1 ? (
        <View style={{ flexDirection: "row", flexShrink: 1, minWidth: 0, marginLeft: 4, gap: 2 }}>
          {look.views.map((value) => (
            <ModeButton
              key={value}
              label={t(MODE_LABELS[value])}
              selected={mode === value}
              theme={view.theme}
              onPress={() => setMode(value)}
            />
          ))}
        </View>
      ) : null}
      <View style={{ flexDirection: "row", alignItems: "center", marginLeft: "auto", marginRight: look.touch ? 2 : 6 }}>
        <ActionButton {...button} icon="FolderPlus" label={t("sidebar.newGroup")} onPress={onCreateGroup} />
        {/* The relation tree has no folds. An empty slot of the same width keeps the
            buttons from moving when the view changes. */}
        {mode === "relation" ? (
          <View pointerEvents="none" style={{ width: look.icon + 2 * padding }} />
        ) : (
          <ActionButton
            {...button}
            icon={allFolded ? "ChevronsUpDown" : "ChevronsDownUp"}
            label={allFolded ? t("sidebar.expandAll") : t("sidebar.collapseAll")}
            onPress={onFoldAll}
          />
        )}
        <DisplayMenuButton view={view} />
      </View>
    </View>
  );
}

/** The latest value, or while `hold` is set the last one from before it. */
function useHeld<T>(value: T, hold: boolean): T {
  const held = useRef(value);
  if (!hold) held.current = value;
  return held.current;
}

/**
 * The workspace each workspace was started from, by the parent of its first agent that has one. The
 * same map until a parent changes, since agents change status far more often.
 */
function useParentWorkspaces({ parents, workspaces }: AgentRelationships): ReadonlyMap<string, string> {
  const held = useRef<ReadonlyMap<string, string>>(new Map());
  return useMemo(() => {
    const next = new Map<string, string>();
    for (const [child, parent] of parents) {
      const from = workspaces.get(parent.key);
      const to = workspaces.get(child);
      if (from !== undefined && to !== undefined && from !== to && !next.has(to)) next.set(to, from);
    }
    const same = next.size === held.current.size && [...next].every(([key, from]) => held.current.get(key) === from);
    return same ? held.current : (held.current = next);
  }, [parents, workspaces]);
}

/**
 * The view props, the same object until one of them changes. The app passes an equal theme as a new
 * object whenever it draws the view again, for example when a toast opens.
 */
function useSteadyView({ theme: given, layout, active, navigation, dismiss }: PluginSidebarViewProps): PluginSidebarViewProps {
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const theme = useMemo(() => given, [JSON.stringify(given)]);
  return useMemo(() => ({ theme, layout, active, navigation, dismiss }), [theme, layout, active, navigation, dismiss]);
}

export function GroupsView(props: PluginSidebarViewProps) {
  const view = useSteadyView(props);
  const appearance = useSettingsValues(useSettings(appearanceDocument));
  const touch = !canHover(view.layout);
  const look = useMemo(
    () => lookFrom(appearance ?? DEFAULT_APPEARANCE, touch, appFontSize(view.theme)),
    [appearance, touch, view.theme],
  );
  const hosts = useHosts();
  const prHosts = appearance?.showPullRequests
    ? hosts.filter((host) => host.status === "online").map((host) => host.serverId)
    : [];
  const pullRequests = usePullRequests(prHosts, look.showBackground);
  return (
    <LookContext.Provider value={look}>
      <PullRequests.Provider value={pullRequests}>
        <GroupsList view={view} hosts={hosts} />
      </PullRequests.Provider>
    </LookContext.Provider>
  );
}

/** The list-wide values that rows read through context. */
function RowContexts({
  decorations,
  orders,
  children,
}: {
  decorations: Decorations;
  orders: WorkspaceOrderState;
  children: ReactNode;
}) {
  return (
    <DecorationsContext.Provider value={decorations}>
      <WorkspaceOrders.Provider value={orders}>{children}</WorkspaceOrders.Provider>
    </DecorationsContext.Provider>
  );
}

function GroupsList({ view, hosts }: { view: PluginSidebarViewProps; hosts: ReturnType<typeof useHosts> }) {
  const groupsState = useSettings(groupsDocument);
  const layoutState = useSettings(layoutDocument);
  const decorationsState = useSettings(decorationsDocument);
  const orderState = useSettings(workspaceOrderDocument);
  // A drag switches the Sort setting to Manual, so this view saves appearance too.
  const appearanceSaver = useSettingsSaver(useSettings(appearanceDocument));
  const removeProjectCall = useRpc(removeProjectRpc);
  const projectIdsCall = useRpc(projectIdsRpc);
  const addFolderCall = useRpc(addFolderRpc);
  const searchFoldersCall = useRpc(folderSuggestionsRpc);
  const renameProjectCall = useRpc(renameProjectRpc);
  const toast = useToast();
  const paseo = usePaseo();
  const t = useT();
  const look = useLook();
  const styles = useRowStyles(view.theme);

  const { values: placement, save: saveGroupsDocument } = useOptimisticSettings(groupsState);
  const { values: layoutValues, save: saveLayout } = useOptimisticSettings(layoutState);
  const { values: looks, save: saveDecorationsDocument } = useOptimisticSettings(decorationsState);
  const { values: orderValues, save: saveOrderDocument } = useOptimisticSettings(orderState);
  const decorationValues = looks ?? EMPTY_DECORATIONS;
  const groups = placement?.groups ?? EMPTY_GROUPS;
  const parents = placement?.parents ?? EMPTY_PARENTS;
  /** Set by a switch in this window, so switching works even while the settings cannot be read. */
  const [pickedMode, setPickedMode] = useState<ViewMode | null>(null);
  const chosenMode = pickedMode ?? layoutValues?.mode ?? "project";
  // A view that is turned off stays chosen, so turning it on again brings it back.
  const mode = look.views.includes(chosenMode) ? chosenMode : "project";
  const byRelation = mode === "relation";
  const byStatus = mode === "status";
  const collapsedList = layoutValues?.collapsed ?? EMPTY_KEYS;
  const collapsed = useMemo(() => new Set(collapsedList), [collapsedList]);
  const [expandedProjects, setExpandedProjects] = useState<ReadonlySet<string>>(() => new Set());
  useEffect(() => {
    setExpandedProjects((current) => current.size ? new Set() : current);
  }, [look.workspaceLimit]);
  const showMore = useCallback((listKey: string, expanded: boolean) => {
    setExpandedProjects((current) => {
      const next = new Set(current);
      if (expanded) next.add(listKey);
      else next.delete(listKey);
      return next;
    });
  }, []);

  const [renamingId, setRenamingId] = useState<string | null>(null);
  const renamingRef = useRef<string | null>(null);
  renamingRef.current = renamingId;
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [removing, setRemoving] = useState(false);
  /** The project whose name is being edited, with the name it showed when editing began. */
  const [renamingProject, setRenamingProject] = useState<{ key: string; listKey: string; name: string } | null>(null);
  const renamingProjectRef = useRef<string | null>(null);
  renamingProjectRef.current = renamingProject?.key ?? null;
  /**
   * The server id of the daemon running the plugin, the only host whose projects can be renamed
   * here. Undefined until a project menu first asks; null when asking failed, and then the menu
   * leaves it to the server.
   */
  const [pluginHost, setPluginHost] = useState<string | null | undefined>(undefined);
  const closeDialog = useCallback(() => setDialog(null), []);

  const projects = useProjects({ orderBy: "displayName" });
  const pinned = useWorkspaces({
    where: (item) =>
      look.showPinned && !!item.pinnedAt && (look.showBackground || !item.background) && !item.archivingAt,
    orderBy: "pinnedAt",
  });
  const hoverStore = useMemo(() => createRelationshipHoverStore(), []);
  const automatic = !byRelation && look.workspaceLimit === "auto";
  const visibleWorkspaces = useWorkspaces({
    where: (item) => (look.showBackground || !item.background) && !item.archivingAt,
    orderBy: byStatus ? ["statusEnteredAt", "desc"] : undefined,
    groupBy: (item) => {
      const listed = isListed(item, look);
      const bucket = !listed ? "p" : automatic && item.indicator !== "done" ? "a" : "l";
      const project = `${bucket}:${projectKeyOf(item)}`;
      return byStatus && listed ? [project, `s:${mostUrgent([item.indicator])}`] : project;
    },
  });
  const orders = orderValues?.projects ?? EMPTY_ORDERS;
  const workspaceOrder = useMemo(() => {
    if (byRelation) return undefined;
    if (look.workspaceSort === "name") return "name" as const;
    if (look.workspaceSort !== "manual") return compareWorkspaceTimes(look.workspaceSort);
    return compareManual(Object.values(orders).flat());
  }, [byRelation, look.workspaceSort, orders]);
  // Every workspace with its project, hidden ones included: a drag keeps a hidden workspace's
  // place in the manual order and drops the ones that are gone. One query for the whole list.
  const allWorkspaces = useWorkspaces({
    where: (item) => !item.archivingAt,
    orderBy: workspaceOrder,
    groupBy: projectKeyOf,
  });
  const workspaceProjectOf = useMemo(
    () => new Map(allWorkspaces.flatMap((group) => group.items.map((item) => [item.key, group.key] as const))),
    [allWorkspaces],
  );
  const { workspaceProjects, listedProjects, unfinished } = useMemo(() => {
    const projectsByWorkspace = new Map<string, string>();
    const listed = new Set<string>();
    const unfinished = new Set<string>();
    for (const group of visibleWorkspaces) {
      if (group.key.startsWith("s:")) continue;
      const active = group.key.startsWith("a:");
      const isListedGroup = active || group.key.startsWith("l:");
      const projectKey =
        isListedGroup || group.key.startsWith("p:") ? group.key.slice(2) : group.key;
      if (isListedGroup && group.items.length > 0) listed.add(projectKey);
      for (const workspace of group.items) {
        projectsByWorkspace.set(workspace.key, projectKey);
        if (active) unfinished.add(workspace.key);
      }
    }
    return { workspaceProjects: projectsByWorkspace, listedProjects: listed, unfinished };
  }, [visibleWorkspaces]);
  const pinnedKeys = useMemo(() => new Set(pinned.map((workspace) => workspace.key)), [pinned]);
  const pinnedCountByProject = useMemo(() => {
    const counts = new Map<string, number>();
    for (const workspace of pinned) {
      const projectKey = workspaceProjects.get(workspace.key);
      if (projectKey) counts.set(projectKey, (counts.get(projectKey) ?? 0) + 1);
    }
    return counts;
  }, [pinned, workspaceProjects]);
  const agentGroups = useAgents({
    where: (agent) => !agent.background && workspaceProjects.has(agent.workspace.key),
    orderBy: ["createdAt", "asc"],
    groupBy: (agent) => [
      `w:${agent.workspace.key}`,
      ...(agent.parentAgent ? [`a:${agent.parentAgent.key}`] : []),
      agent.status === "running" || (agent.backgroundWork?.count ?? 0) > 0 ? "live" : "idle",
    ],
  });
  const providerRows = useProviderSubagents(agentGroups);
  const relationships = useMemo(
    () => agentRelationships(agentGroups, byRelation ? "relation" : "project", providerRows),
    [agentGroups, byRelation, providerRows],
  );
  const parentWorkspaces = useParentWorkspaces(relationships);
  /**
   * Every project's workspaces below its heading, in the chosen order, with the workspaces an agent
   * started below the one it works in. In Manual that holds until a move saves their own places.
   */
  const listed = useMemo(() => {
    if (byRelation) return new Map<string, readonly WorkspaceRef[]>();
    const moved = new Set(look.workspaceSort === "manual" ? Object.values(orders).flat() : []);
    const parentOf = new Map([...parentWorkspaces].filter(([key]) => !moved.has(key)));
    return new Map(allWorkspaces.map(({ key, items }) =>
      [key, placeBelowParents(items.filter((item) => workspaceProjects.has(item.key) && !pinnedKeys.has(item.key)), parentOf)] as const));
  }, [allWorkspaces, byRelation, look.workspaceSort, orders, parentWorkspaces, pinnedKeys, workspaceProjects]);
  const families = useMemo(() => relationshipFamilies(relationships), [relationships]);
  const shownColors = useRef<ReadonlyMap<string, string>>(undefined);
  const familyColors = useMemo(
    () => (shownColors.current = assignFamilyColors(families.map((family) => family.parent.key), shownColors.current)),
    [families],
  );
  const activeAgentKey = useMemo(() => {
    const activeKey = view.active.agent?.key;
    if (activeKey) {
      const resolved = relationships.rootOf.get(activeKey);
      if (resolved && relationships.agents.has(resolved.key)) return resolved.key;
    }
    const workspaceKey = view.active.workspace?.key;
    if (!workspaceKey) return null;
    const agents = relationships.byWorkspace.get(workspaceKey);
    return agents?.length === 1 ? agents[0].key : null;
  }, [relationships.agents, relationships.byWorkspace, relationships.rootOf, view.active.agent, view.active.workspace]);

  const byKey = useMemo(() => new Map(projects.map((project) => [project.key, project])), [projects]);
  const order = useMemo(() => projects.map((project) => project.key), [projects]);
  const layout = useMemo(() => sidebarLayout(groups, parents, order), [groups, order, parents]);
  /** The project a project shows under: its parent, or itself at the top level. */
  const topProjectOf = useCallback(
    (project: string) => {
      const parent = parents[project];
      return parent !== undefined && layout.children.get(parent)?.includes(project) ? parent : project;
    },
    [layout, parents],
  );
  const liveSections = useMemo(
    () =>
      !byStatus ? [] : statusSections(
        (status) => visibleWorkspaces.find((group) => group.key === `s:${status}`)?.items ?? [],
        (workspace) => {
          const project = workspaceProjects.get(workspace.key);
          if (project === undefined || project === NO_PROJECT_KEY) return null;
          const top = topProjectOf(project);
          return byKey.has(top) ? { project, top } : undefined;
        },
        listed,
      ),
    [byKey, byStatus, listed, topProjectOf, visibleWorkspaces, workspaceProjects],
  );
  const refsOf = useCallback(
    (keys: readonly string[]) =>
      keys.map((key) => byKey.get(key)).filter((item): item is ProjectRef => item !== undefined),
    [byKey],
  );
  /** The keys plus their sub-projects, for the status of a folded section. */
  const withSubProjects = useCallback(
    (keys: readonly string[]) => keys.flatMap((key) => [key, ...(layout.children.get(key) ?? [])]),
    [layout],
  );

  // With projects from more than one host, Ungrouped is split by host and grouped projects carry a
  // small host tag. With a single host nothing changes, including the fold key of Ungrouped.
  const hostIds = useMemo(() => {
    const seen: string[] = [];
    for (const key of order) {
      const id = parseProjectKey(key)?.hostId;
      if (id && !seen.includes(id)) seen.push(id);
    }
    // The app's host order keeps the sections steady while hosts connect.
    const rank = (id: string) => {
      const index = hosts.findIndex((host) => host.serverId === id);
      return index < 0 ? hosts.length : index;
    };
    return seen.sort((left, right) => rank(left) - rank(right));
  }, [hosts, order]);
  const multiHost = hostIds.length > 1;
  const workspaceMultiHost = useMemo(() => {
    if (multiHost) return true;
    const seen = new Set<string>(hostIds);
    for (const workspace of pinned) {
      seen.add(workspace.hostId);
      if (seen.size > 1) return true;
    }
    for (const group of visibleWorkspaces) {
      for (const workspace of group.items) {
        seen.add(workspace.hostId);
        if (seen.size > 1) return true;
      }
    }
    return false;
  }, [hostIds, multiHost, pinned, visibleWorkspaces]);
  const hasMultipleHosts = multiHost || hosts.length > 1;
  const hostLabel = useCallback(
    (id: string) => hosts.find((host) => host.serverId === id)?.label || id,
    [hosts],
  );
  const workspaceHostLabel = useCallback(
    (hostId: string) => (workspaceMultiHost && look.showHostTags ? hostLabel(hostId) : null),
    [hostLabel, look.showHostTags, workspaceMultiHost],
  );
  /** The fold key of the Ungrouped section a project shows in. */
  const ungroupedKeyOf = useCallback(
    (projectKey: string) => {
      const id = parseProjectKey(projectKey)?.hostId;
      return multiHost && id ? `${UNGROUPED_KEY}:${id}` : UNGROUPED_KEY;
    },
    [multiHost],
  );
  const ungroupedSections = useMemo(() => {
    const all = [{ hostId: null as string | null, foldKey: UNGROUPED_KEY, keys: layout.ungrouped }];
    if (!multiHost) return all;
    const split = hostIds
      .map((id) => ({
        hostId: id as string | null,
        foldKey: `${UNGROUPED_KEY}:${id}`,
        keys: layout.ungrouped.filter((key) => parseProjectKey(key)?.hostId === id),
      }))
      .filter((section) => section.keys.length > 0);
    // Keep one header as a drop target even when every project is in a group.
    return split.length ? split : all;
  }, [hostIds, layout, multiHost]);

  /**
   * `quiet` is for the automatic cleanup of removed parents. Another device may run the same
   * cleanup first; its save then wins and this one conflicts, though the groups are already right.
   */
  const savePlacement = useCallback(
    async (transform: SettingsTransform<Placement>, { quiet = false }: { quiet?: boolean } = {}) => {
      const saved = await saveGroupsDocument(transform);
      if (!saved && !quiet) toast.error(t("toast.groupsSaveFailed"));
      return saved;
    },
    [saveGroupsDocument, t, toast],
  );
  const saveGroups = useCallback(
    (transform: SettingsTransform<ProjectGroup[]>) =>
      savePlacement((current) => {
        const next = transform(current.groups);
        return next ? { ...current, groups: next } : null;
      }),
    [savePlacement],
  );

  const saveDecorations = useCallback(
    async (transform: SettingsTransform<DecorationsValues>) => {
      if (latest.current.decorationsStatus !== "ready") {
        toast.error(t("toast.looksNotLoaded"));
        return;
      }
      if (!(await saveDecorationsDocument(transform))) toast.error(t("toast.looksSaveFailed"));
    },
    [saveDecorationsDocument, t, toast],
  );

  /** Returns the document with one entry replaced, or removed when it is back to defaults. */
  const withDecoration = useCallback(
    (kind: DecorationKind, key: string, decoration: Decoration) =>
      saveDecorations((current) => {
        const bucket = { ...current[kind] };
        if (isEmptyDecoration(decoration)) {
          if (!(key in bucket)) return null;
          delete bucket[key];
        } else {
          bucket[key] = decoration;
        }
        return { ...current, [kind]: bucket };
      }),
    [saveDecorations],
  );

  const withoutDecorations = useCallback(
    (removals: readonly [DecorationKind, readonly string[]][]) => {
      if (latest.current.decorationsStatus !== "ready") return;
      return saveDecorations((current) => {
        let changed = false;
        const next = { ...current };
        for (const [kind, keys] of removals) {
          const bucket = { ...next[kind] };
          for (const key of keys) {
            if (!(key in bucket)) continue;
            delete bucket[key];
            changed = true;
          }
          next[kind] = bucket;
        }
        return changed ? next : null;
      });
    },
    [saveDecorations],
  );

  const decorations = useMemo<Decorations>(
    () => ({
      values: decorationValues,
      get: (kind, key) => decorationValues[kind][key] ?? EMPTY_DECORATION,
      open: (target) => setDialog({ kind: "decorate", target }),
    }),
    [decorationValues],
  );

  const saveFolds = useCallback(
    async (transform: Parameters<typeof saveLayout>[0]) => {
      if (!(await saveLayout(transform))) toast.error(t("toast.foldsSaveFailed"));
    },
    [saveLayout, t, toast],
  );
  const toggle = useCallback(
    (key: string) => {
      void saveFolds(({ collapsed, ...rest }) => ({
        ...rest,
        collapsed: collapsed.includes(key) ? collapsed.filter((item) => item !== key) : [...collapsed, key],
      }));
    },
    [saveFolds],
  );
  const tabFoldKeys = useMemo(
    () => [...relationships.tabRows.keys()].map((key) => `w:${key}`),
    [relationships.tabRows],
  );
  const sectionFoldKeys = useMemo(
    () =>
      byStatus
        ? liveSections.map((section) => section.foldKey)
        : [...groups.map((group) => `g:${group.id}`), ...ungroupedSections.map((section) => section.foldKey)],
    [byStatus, groups, liveSections, ungroupedSections],
  );
  /**
   * Every level of this view, including pinned workspaces with local subagents. By status also has
   * the sections and headings that are empty right now.
   */
  const foldKeys = useMemo(
    () => [
      ...(byStatus ? STATUS_FOLD_KEYS : sectionFoldKeys),
      ...order.flatMap((key) =>
        (byStatus ? STATUS_FOLD_KEYS : [undefined]).map((section) => `p:${listKeyIn(section, key)}`)),
      ...tabFoldKeys,
    ],
    [byStatus, order, sectionFoldKeys, tabFoldKeys],
  );
  /** Rows that currently have a chevron and can be folded. */
  const foldableKeys = useMemo(
    () => [
      ...sectionFoldKeys,
      ...(byStatus
        ? liveSections.flatMap(({ foldKey, rows, lists }) =>
            // A parent without a workspace here still heads its sub-projects.
            [...new Set([...rows.flatMap((row) => row.project ?? []), ...lists.keys()])]
              .map((key) => `p:${listKeyIn(foldKey, key)}`))
        : order
            .filter((key) => hasListedRows(listedProjects.has(key) ? 1 : 0, layout.children.get(key)?.length ?? 0))
            .map((key) => `p:${key}`)),
      ...tabFoldKeys,
    ],
    [byStatus, layout, listedProjects, liveSections, order, sectionFoldKeys, tabFoldKeys],
  );
  const toggleGroup = useCallback((id: string) => toggle(`g:${id}`), [toggle]);
  const toggleProject = useCallback((listKey: string) => toggle(`p:${listKey}`), [toggle]);

  const foldsKnown = layoutValues !== null;
  /** Unfolds sections so a project the user just moved is visible where it landed. */
  const reveal = useCallback(
    (keys: readonly string[]) => {
      // While the folds cannot be read, every row is open and there is nothing to save.
      if (!foldsKnown) return;
      void saveFolds(({ collapsed, ...rest }) => {
        const next = collapsed.filter((item) => !keys.includes(item));
        return next.length < collapsed.length ? { ...rest, collapsed: next } : null;
      });
    },
    [foldsKnown, saveFolds],
  );
  /** The fold around a project in a group, or in Ungrouped. By status shows neither. */
  const groupFoldsOf = useCallback(
    (project: string, groupId: string | null) =>
      byStatus ? [] : [groupId === null ? ungroupedKeyOf(project) : `g:${groupId}`],
    [byStatus, ungroupedKeyOf],
  );
  const onDrop = useCallback(
    (subject: DragSubject, target: DropTarget) => {
      if (subject.kind === "workspace") {
        if (target.kind !== "workspace-before" && target.kind !== "workspace-end") return;
        if (target.projectKey !== subject.projectKey) return;
        const moved = moveWorkspace(
          subject.shown,
          subject.key,
          target.kind === "workspace-before" ? target.workspaceKey : null,
        );
        if (!moved) return;
        // A workspace that was archived or pinned during the drag has left the list.
        const all = (listed.get(subject.projectKey) ?? []).map((item) => item.key);
        if (!all.includes(subject.key)) return;
        const here = (keys: readonly string[]) => keys.filter((key) => all.includes(key));
        const ordered = savedWorkspaceOrder(all, here(subject.shown), here(moved), all);
        const known = [...workspaceProjectOf]
          .filter(([, project]) => project === subject.projectKey)
          .map(([key]) => key);
        void saveOrderDocument((current) => ({
          ...current,
          projects: {
            ...current.projects,
            [subject.projectKey]: savedWorkspaceOrder(
              current.projects[subject.projectKey],
              all,
              ordered,
              known,
            ),
          },
        })).then((saved) => {
          if (!saved) toast.error(t("toast.orderSaveFailed"));
        });
        // Dragging means the user wants this order, so another sort would hide the move.
        void appearanceSaver.save((current) =>
          current.workspaceSort === "manual" ? null : { ...current, workspaceSort: "manual" },
        );
        return;
      }
      if (subject.kind === "project") {
        if (
          target.kind === "group-before" ||
          target.kind === "group-after" ||
          target.kind === "workspace-before" ||
          target.kind === "workspace-end"
        ) {
          return;
        }
        void savePlacement(({ groups, parents }) =>
          target.kind === "ungroup" || groups.some((group) => group.id === target.groupId)
            ? placeProject(groups, parents, subject.key, target)
            : null,
        );
        return;
      }
      if (target.kind !== "group-before" && target.kind !== "group-after") return;
      void saveGroups((current) => moveGroup(current, subject.id, target));
    },
    [appearanceSaver, listed, saveGroups, saveOrderDocument, savePlacement, t, toast, workspaceProjectOf],
  );

  const viewportRef = useRef<View>(null);
  const contentRef = useRef<View>(null);
  const scrollRef = useRef<NativeScrollView>(null);
  const dropped = useRef<string | null>(null);
  const dropByHand = useCallback(
    (subject: DragSubject, target: DropTarget) => {
      dropped.current = subject.kind === "workspace" ? subject.key : null;
      onDrop(subject, target);
    },
    [onDrop],
  );
  const drag = useDragController(viewportRef, scrollRef, dropByHand);
  const still = useReducedMotion();
  // A status can change at any moment. It must not pull away the row being dragged or renamed, nor
  // the one whose menu is open: Rename there continues in the row.
  const sections = useHeld(
    liveSections,
    drag.subject !== null || dialog?.kind === "project" || renamingProject !== null,
  );
  // Without its name field on screen, nothing would end the rename and let go of the sections.
  const renameRow = useRef<View>(null);
  useEffect(() => {
    if (byStatus && renamingProject && !renameRow.current) setRenamingProject(null);
  });
  /**
   * The lists the headings show, by `listKeyIn`, and in By status the section of each workspace. While
   * the sections are held, workspaces that were archived or pinned still leave them.
   */
  const { lists, statusOf } = useMemo(() => {
    const statusOf = new Map<string, string>();
    if (!byStatus) return { lists: listed, statusOf };
    const lists = new Map<string, readonly WorkspaceRef[]>();
    const isHere = (item: WorkspaceRef) => workspaceProjects.has(item.key) && !pinnedKeys.has(item.key);
    for (const section of sections) {
      for (const { project, workspace } of section.rows) {
        if (project === null && isHere(workspace)) statusOf.set(workspace.key, section.foldKey);
      }
      for (const [project, all] of section.lists) {
        const rows = all.filter(isHere);
        if (rows.length) lists.set(listKeyIn(section.foldKey, project), rows);
        for (const row of rows) statusOf.set(row.key, section.foldKey);
      }
    }
    return { lists, statusOf };
  }, [byStatus, listed, pinnedKeys, sections, workspaceProjects]);
  /** The list a workspace is in. Undefined for one without a list, such as a loose row of By status. */
  const listOf = useCallback(
    (workspace: string) => {
      const project = workspaceProjects.get(workspace);
      const key = project === undefined ? undefined : listKeyIn(statusOf.get(workspace), project);
      return key !== undefined && lists.has(key) ? key : undefined;
    },
    [lists, statusOf, workspaceProjects],
  );
  const shortLists = useMemo(() => {
    const shortLists = new Map<string, readonly WorkspaceRef[]>();
    const limit = automatic ? PASEO_WORKSPACE_LIMIT : look.workspaceLimit === "all" ? Infinity : Number(look.workspaceLimit);
    for (const [key, rows] of lists) {
      if (rows.length <= limit) continue;
      const preview = automatic && unfinished.size
        ? rows.filter((row, index) => index < limit || unfinished.has(row.key))
        : rows.slice(0, limit);
      if (preview.length < rows.length) shortLists.set(key, preview);
    }
    return shortLists;
  }, [automatic, lists, look.workspaceLimit, unfinished]);
  const previews = useMemo(() => {
    const active = view.active.workspace;
    if (!active || pinnedKeys.has(active.key)) return shortLists;
    const list = listOf(active.key);
    if (!list) return shortLists;
    const preview = shortLists.get(list);
    if (!preview || preview.some((row) => row.key === active.key)) return shortLists;
    const result = new Map(shortLists);
    if (!automatic) result.set(list, [...preview.slice(0, -1), active]);
    else if (preview.length + 1 === lists.get(list)?.length) result.delete(list);
    else result.set(list, [active, ...preview]);
    return result;
  }, [automatic, listOf, lists, pinnedKeys, shortLists, view.active.workspace]);
  /** The list whose Show more hides this workspace. */
  const hiddenByPreview = useCallback((workspace: string) => {
    const list = listOf(workspace);
    const preview = list && !expandedProjects.has(list) && previews.get(list);
    return preview && !pinnedKeys.has(workspace) && !preview.some((row) => row.key === workspace) ? list : undefined;
  }, [expandedProjects, listOf, pinnedKeys, previews]);
  const workspaceOrders = useMemo(
    () => ({ projects: orders, projectOf: workspaceProjectOf, listed: lists, previews, expandedProjects }),
    [expandedProjects, lists, orders, previews, workspaceProjectOf],
  );
  const allFolded = foldableKeys.every((key) => collapsed.has(key)) &&
    !(previews.has(NO_PROJECT_KEY) && expandedProjects.has(NO_PROJECT_KEY));
  const foldAll = useCallback(() => {
    setExpandedProjects(new Set());
    if (allFolded) reveal(foldKeys);
    else void saveFolds(({ collapsed, ...rest }) =>
      foldableKeys.every((key) => collapsed.includes(key))
        ? null
        : { ...rest, collapsed: foldAllKeys(collapsed, foldableKeys) },
    );
  }, [allFolded, foldKeys, foldableKeys, reveal, saveFolds]);

  /** The fold keys around a workspace's row in By project or By status, outermost first. */
  const foldsAround = useCallback(
    (workspace: string): string[] => {
      const project = workspaceProjects.get(workspace);
      if (!project || pinnedKeys.has(workspace)) return [];
      const status = statusOf.get(workspace);
      if (byStatus && !status) return [];
      if (project === NO_PROJECT_KEY) return status ? [status] : [];
      const top = topProjectOf(project);
      const projectFolds = [...new Set([top, project])].map((key) => `p:${listKeyIn(status, key)}`);
      if (status) return [status, ...projectFolds];
      const section = sectionOf(layout, project);
      if (section === undefined) return projectFolds;
      return [section === null ? ungroupedKeyOf(top) : `g:${section}`, ...projectFolds];
    },
    [byStatus, layout, pinnedKeys, statusOf, topProjectOf, ungroupedKeyOf, workspaceProjects],
  );
  const { families: railFamilies, foldedAgents, foldedFamilies } = useMemo(
    () =>
      foldFamilies(byRelation || !look.showRelations ? [] : families, (agentKey) => {
        const workspace = relationships.workspaces.get(agentKey);
        const project = workspace && workspaceProjects.get(workspace);
        if (!project) return undefined;
        // A project that is still loading has no row yet for a line to end at.
        if (project !== NO_PROJECT_KEY && !byKey.has(project) && !pinnedKeys.has(workspace)) return undefined;
        const folded = foldsAround(workspace).find((key) => collapsed.has(key));
        if (folded) return folded;
        const hidden = hiddenByPreview(workspace);
        return hidden ? `more:${hidden}` : agentKey;
      }),
    [
      byKey, byRelation, collapsed, families, foldsAround, hiddenByPreview, look.showRelations, pinnedKeys, relationships.workspaces,
      workspaceProjects,
    ],
  );
  const foldedEnds = useMemo(() => new Set([...foldedAgents.values()].flat()), [foldedAgents]);
  const railLayoutKey = useMemo(() => {
    const ready = groupsState.status === "ready" && layoutState.status === "ready" ? 1 : 0;
    const collapsedPart = [...collapsedList].sort().join(",");
    const groupsPart = [...layout.groups.entries()].map(([id, keys]) => `${id}:${keys.join(",")}`).join(";");
    const childrenPart = [...layout.children.entries()].map(([parent, keys]) => `${parent}>${keys.join(",")}`).join(";");
    const ungroupedPart = layout.ungrouped.join(",");
    const pinnedPart = pinned.map((workspace) => workspace.key).join(",");
    const statusPart = sections
      .map(({ foldKey, rows, lists }) =>
        [foldKey, ...rows.map((row) => row.project ?? row.workspace.key), ...[...lists.values()].flat().map((row) => row.key)].join(","))
      .join(";");
    const lookPart = [
      look.row,
      look.line,
      look.smallLine,
      look.groupGap,
      look.showBranch ? 1 : 0,
      look.showLabels ? 1 : 0,
      look.showPinned ? 1 : 0,
      look.showHostTags ? 1 : 0,
      look.projectIndent,
      look.workspaceIndent,
      look.workspaceSort,
      look.workspaceLimit,
      look.workspaceTitle,
      look.showBackground ? 1 : 0,
    ].join(":");
    return `${ready}|${collapsedPart}|${groupsPart}|${childrenPart}|${ungroupedPart}|${pinnedPart}|${statusPart}|${lookPart}`;
  }, [
    collapsedList,
    groupsState.status,
    layout,
    layoutState.status,
    look.groupGap,
    look.line,
    look.projectIndent,
    look.row,
    look.showBackground,
    look.showBranch,
    look.showHostTags,
    look.showLabels,
    look.showPinned,
    look.smallLine,
    look.workspaceIndent,
    look.workspaceSort,
    look.workspaceLimit,
    look.workspaceTitle,
    pinned,
    sections,
  ]);
  const {
    register,
    refresh,
    refreshSync,
    revealAgent,
    onScroll: onRailScroll,
    onViewportHeight,
    onContentLayout,
    rails,
    laneCount,
    gutterExtra,
  } = useRelationshipRail(railFamilies, contentRef, scrollRef, {
    layoutKey: railLayoutKey,
    hasVisibleFamily: railFamilies.length > 0,
  });

  const { openSubagent, openHiredAgent } = useViewActions();
  const openAgent = useCallback((agent: AgentRef) => {
    const { providers, workspaces, tabParents, parents } = relationships;
    const { compact } = view.layout;
    const worker = providers.get(agent.key);
    const { key: ownerKey, hostId } = worker?.owner ?? agent;
    const key = workspaces.get(ownerKey);
    const workspace = visibleWorkspaces.flatMap((group) => group.items)
      .find((ref) => ref.key === key && ref.hostId === hostId);
    if (!worker) {
      // An agent that its parent hired in the same workspace is a subagent too: it opens next to the parent,
      // unless the settings open subagents as tabs.
      const parent = tabParents.get(agent.key) ?? parents.get(agent.key);
      if (look.openSubagentsInSidePanel && openHiredAgent && workspace && !compact && parent &&
        workspaces.get(parent.key) === key) {
        try {
          openHiredAgent(workspace.id, agent.id);
          view.navigation.openWorkspace(workspace);
          return;
        } catch {
          // An older Paseo, or a workspace on another host. The chat still opens as a tab.
        }
      }
    }
    if (!worker || !openSubagent || worker.otherHost) {
      view.navigation.openAgent(worker?.owner ?? agent);
      return;
    }
    try {
      if (!workspace) throw new Error("The workspace is not listed.");
      // Reveal the native panel first. Navigating to the parent agent here
      // would immediately focus its chat instead of the subagent.
      openSubagent(workspace.id, worker.owner.id, worker.id, compact, look.openSubagentsInSidePanel);
      view.navigation.openWorkspace(workspace);
    } catch {
      toast.error(t("relation.openFailed"));
    }
  }, [openSubagent, openHiredAgent, relationships, visibleWorkspaces, view.navigation, view.layout.compact,
    look.openSubagentsInSidePanel, toast, t]);

  /** Explicit keyboard jump unfolds collapsed sections and minimally scrolls only when off-screen. */
  const jumpToAgent = useCallback((agent: AgentRef) => {
    const workspace = relationships.workspaces.get(agent.key);
    const folds = byRelation || !workspace ? [] : foldsAround(workspace);
    if (workspace && relationships.tabParents.has(agent.key)) folds.push(`w:${workspace}`);
    const hidden = workspace && hiddenByPreview(workspace);
    if (hidden) showMore(hidden, true);
    const wasCollapsed = folds.some((foldKey) => collapsed.has(foldKey));
    if (wasCollapsed) reveal(folds);
    revealAgent(agent.key, { focus: true, wasCollapsed: wasCollapsed || !!hidden });
    openAgent(agent);
  }, [
    byRelation,
    openAgent,
    collapsed,
    foldsAround,
    hiddenByPreview,
    showMore,
    relationships,
    reveal,
    revealAgent,
  ]);

  useEffect(() => bindSidebarKeys(viewportRef.current, (key, direction) => {
    const localParent = relationships.tabParents.get(key);
    const parent = localParent ?? relationships.parents.get(key);
    if (direction === "parent") {
      if (!parent) return false;
      jumpToAgent(parent);
      return true;
    }
    if (parent) {
      const siblings = (localParent ? relationships.tabChildren : relationships.children).get(parent.key);
      if (!siblings || siblings.length < 2) return false;
      const index = siblings.findIndex((agent) => agent.key === key);
      const step = direction === "next" ? 1 : siblings.length - 1;
      jumpToAgent(siblings[(index + step) % siblings.length]);
      return true;
    }
    const children = relationships.children.get(key) ?? relationships.tabChildren.get(key);
    if (!children?.length) return false;
    jumpToAgent(direction === "next" ? children[0] : children[children.length - 1]);
    return true;
  }), [jumpToAgent, relationships, groupsState.status, layoutState.status]);

  const switchMode = (next: ViewMode) => {
    if (next === chosenMode) return;
    cancelProjectRename();
    setPickedMode(next);
    void saveLayout((current) => ({ ...current, mode: next }));
    hoverStore.clear();
    scrollRef.current?.scrollTo({ y: 0, animated: false });
  };

  const createGroup = useCallback(() => {
    // Allocate the ID once so the draft and a rebased write refer to the same group.
    const { id } = addGroup([], "");
    setRenamingId(id);
    void saveGroups((current) => [
      { id, name: nextGroupName(current, (number) => t("group.defaultName", { number })), projects: [] },
      ...current,
    ]);
  }, [saveGroups, t]);

  const rename = useCallback(
    (id: string, name: string) => {
      // Submit and blur both arrive; only the first one counts.
      if (renamingRef.current !== id) return;
      renamingRef.current = null;
      setRenamingId(null);
      void saveGroups((current) => renameGroup(current, id, name));
    },
    [saveGroups],
  );
  const cancelRename = useCallback(() => {
    renamingRef.current = null;
    setRenamingId(null);
  }, []);

  const currentSettings = { groupsState, decorationsStatus: decorationsState.status, order, savePlacement };
  const latest = useRef(currentSettings);
  latest.current = currentSettings;
  const deleteGroup = useCallback(
    async (id: string, confirmed: boolean) => {
      const saved = await saveGroups((current) => {
        const group = current.find((item) => item.id === id);
        return group && (confirmed || group.projects.length === 0) ? removeGroup(current, id) : null;
      });
      const state = latest.current.groupsState;
      if (!saved || state.status !== "ready") return;
      const remaining = state.values.groups.find((item) => item.id === id);
      if (!remaining) await withoutDecorations([["groups", [id]]]);
      else if (!confirmed && remaining.projects.length > 0) {
        // An empty group can gain members on another device while the delete is queued.
        setDialog((current) => current ?? { kind: "delete-group", group: remaining });
      }
    },
    [saveGroups, withoutDecorations],
  );

  const requestDelete = useCallback(
    (id: string) => {
      const group = groups.find((item) => item.id === id);
      if (!group) return;
      if (group.projects.length > 0) {
        setDialog({ kind: "delete-group", group });
        return;
      }
      void deleteGroup(id, false);
    },
    [deleteGroup, groups],
  );

  const openProjectMenu = useCallback(
    (reference: ProjectRef, listKey: string) => setDialog({ kind: "project", reference, listKey }),
    [],
  );
  const openGroupMenu = useCallback(
    (groupId: string) => {
      const group = groups.find((item) => item.id === groupId);
      if (group) setDialog({ kind: "group", group });
    },
    [groups],
  );
  /** The group's projects in sidebar order, each followed by its sub-projects. */
  const projectsInGroup = useCallback(
    (groupId: string) => refsOf(withSubProjects(layout.groups.get(groupId) ?? [])),
    [layout, refsOf, withSubProjects],
  );
  // Paseo opens the new workspace screen for one project, so the group asks which one, or for a
  // new folder. A group without projects can only take a new folder.
  const newWorkspaceInGroup = useCallback(
    (groupId: string) => {
      const group = groups.find((item) => item.id === groupId);
      if (!group) return;
      const kind = projectsInGroup(groupId).length ? "new-workspace" : "add-folder";
      setDialog({ kind, groupId, name: group.name });
    },
    [groups, projectsInGroup],
  );
  /** What was added from a group's + opens once the app lists it: a project, or a workspace on another host. */
  const [opening, setOpening] = useState<string | null>(null);
  useEffect(() => {
    if (opening === null) return;
    const reference = byKey.get(opening);
    if (reference) {
      setOpening(null);
      view.navigation.openProject(reference);
      return;
    }
    const workspace = allWorkspaces.flatMap((group) => group.items).find((item) => item.key === opening);
    if (workspace) {
      setOpening(null);
      view.navigation.openWorkspace(workspace);
      return;
    }
    // The project stays in its group; only the automatic opening gives up.
    const timer = setTimeout(() => setOpening(null), 15_000);
    return () => clearTimeout(timer);
  }, [allWorkspaces, byKey, opening, view.navigation]);
  const startInGroup = useCallback(
    (groupId: string, key: string, open: string) => {
      setDialog(null);
      void savePlacement(({ groups, parents }) => {
        if (!groups.some((group) => group.id === groupId)) return null;
        // A folder that already was a project in this group, or under one, keeps its place.
        if (groupOfProject(groups, parents[key] ?? key) === groupId) return null;
        return placeProject(groups, parents, key, { kind: "into-group", groupId });
      });
      reveal([`g:${groupId}`]);
      setOpening(open);
    },
    [reveal, savePlacement],
  );
  // Paseo has one project per folder, and a project is in one group. A folder that is a project of
  // another group already would leave that group, so ask first.
  const addedFolder = useCallback(
    (target: { groupId: string; name: string }, serverId: string, projectId: string, workspaceId?: string) => {
      const key = JSON.stringify([serverId, projectId]);
      const open = workspaceId ? JSON.stringify([serverId, workspaceId]) : key;
      const current = groupOfProject(groups, parents[key] ?? key);
      const from = current === target.groupId ? undefined : groups.find((group) => group.id === current);
      if (from) setDialog({ kind: "move-project", key, open, from: from.name, groupId: target.groupId, name: target.name });
      else startInGroup(target.groupId, key, open);
    },
    [groups, parents, startInGroup],
  );
  const openWorkspaceMenu = useCallback(
    (reference: WorkspaceRef) => setDialog({ kind: "workspace", reference }),
    [],
  );

  // A second click while the first archive is still on its way does nothing.
  const archiving = useRef(new Set<string>());
  const runArchive = useCallback(
    async (key: string, action: () => Promise<unknown>, done: string, failed: string) => {
      if (archiving.current.has(key)) return;
      archiving.current.add(key);
      try {
        await action();
        toast.show(done);
      } catch (error) {
        toast.error(`${failed} ${errorText(error)}`);
      } finally {
        archiving.current.delete(key);
      }
    },
    [toast],
  );
  const archiveWorkspace = useCallback(
    (reference: WorkspaceRef, confirm: boolean) => {
      if (confirm) return setDialog({ kind: "workspace", reference, step: "archive" });
      void runArchive(
        reference.key,
        async () => {
          await paseo.workspaces.ref(reference).archive();
          void withoutDecorations([["workspaces", [reference.key]]]);
        },
        t("workspace.archived"),
        t("workspace.archiveFailed"),
      );
    },
    [paseo, runArchive, t, withoutDecorations],
  );
  const archiveAgentNow = useCallback(
    (agent: AgentRef) =>
      runArchive(agent.key, () => paseo.agents.ref(agent).archive(), t("relation.archived"), t("relation.archiveFailed")),
    [paseo, runArchive, t],
  );
  const archiveAgent = useCallback(
    (agent: AgentRef, { name, running }: { name: string; running: boolean }) => {
      if (running) setDialog({ kind: "archive-agent", agent, name });
      else void archiveAgentNow(agent);
    },
    [archiveAgentNow],
  );
  // Ask once a project menu or a group's + list opens, or when an empty multi-host sidebar needs
  // to name where groups are saved, again on the next opening if it failed. In the desktop app ask
  // ahead for both hosts Browse depends on, so that it does not appear late.
  const projectMenuOpen =
    dialog?.kind === "project" || dialog?.kind === "new-workspace" || dialog?.kind === "add-folder";
  const pluginHostKnown = typeof pluginHost === "string";
  const askAhead = hasFolderWindow();
  const needsEmptyHostHint = groupsState.status === "ready" && hasMultipleHosts && groups.length === 0;
  useEffect(() => {
    if (askAhead) void localHost();
  }, [askAhead]);
  useEffect(() => {
    if (!(projectMenuOpen || askAhead || needsEmptyHostHint) || pluginHostKnown) return;
    // The first answer counts, also when a menu opened while it was on its way.
    projectIdsCall({}).then(
      (daemon) => {
        const serverId = typeof daemon?.serverId === "string" && daemon.serverId ? daemon.serverId : null;
        setPluginHost((known) => known ?? serverId);
      },
      () => setPluginHost((known) => known ?? null),
    );
  }, [askAhead, needsEmptyHostHint, pluginHostKnown, projectIdsCall, projectMenuOpen]);

  const startProjectRename = useCallback((reference: ProjectRef, listKey: string, name: string) => {
    setDialog(null);
    renamingProjectRef.current = reference.key;
    setRenamingProject({ key: reference.key, listKey, name });
  }, []);
  const cancelProjectRename = useCallback(() => {
    renamingProjectRef.current = null;
    setRenamingProject(null);
  }, []);
  const renameProject = useCallback(
    (reference: ProjectRef, typed: string) => {
      // Submit and blur both arrive; only the first one counts.
      if (renamingProjectRef.current !== reference.key) return;
      const shown = renamingProject?.key === reference.key ? renamingProject.name : null;
      renamingProjectRef.current = null;
      setRenamingProject(null);
      // An empty name goes back to the name Paseo picks. Saving the shown name unchanged would pin
      // an automatic name as a fixed one.
      const name = typed.trim() || null;
      if (name === shown) return;
      renameProjectCall({ projectId: reference.id, hostId: reference.hostId, name }).then(
        (result) => {
          if (result.done) toast.show(t("project.renamed"));
          else toast.error(t("project.renameOtherHost"));
        },
        (error: unknown) => toast.error(t("project.renameFailed", { reason: errorText(error) })),
      );
    },
    [renameProjectCall, renamingProject, t, toast],
  );

  const openProjectSettings = useCallback(
    (reference: ProjectRef) => {
      setDialog(null);
      navigateTo(projectSettingsPath(reference));
      view.dismiss();
    },
    [view],
  );

  const chooseGroup = useCallback(
    (reference: ProjectRef, groupId: string | null) => {
      setDialog(null);
      void savePlacement(({ groups, parents }) => {
        // Picking the same group keeps the project's place in it.
        if (!(reference.key in parents) && groupOfProject(groups, reference.key) === groupId) return null;
        if (groupId !== null && !groups.some((group) => group.id === groupId)) return null;
        return placeProject(
          groups, parents, reference.key, groupId === null ? { kind: "ungroup" } : { kind: "into-group", groupId },
        );
      });
      reveal(groupFoldsOf(reference.key, groupId));
    },
    [groupFoldsOf, reveal, savePlacement],
  );

  const chooseParent = useCallback(
    (reference: ProjectRef, parentKey: string) => {
      setDialog(null);
      void savePlacement(({ groups, parents }) => nestProject(groups, parents, reference.key, parentKey));
      reveal(byStatus
        // Only the headings it lands under. The parent can be folded in other sections.
        ? liveSections.filter(({ lists }) => lists.has(reference.key)).map(({ foldKey }) => `p:${listKeyIn(foldKey, parentKey)}`)
        : [`p:${parentKey}`, ...groupFoldsOf(parentKey, groupOfProject(groups, parentKey))]);
    },
    [byStatus, groupFoldsOf, groups, liveSections, reveal, savePlacement],
  );

  /** Back to the top level, right after its parent so it stays where the user was looking. */
  const unnest = useCallback(
    (reference: ProjectRef) => {
      setDialog(null);
      const parent = parents[reference.key];
      if (parent === undefined) return;
      const groupId = groupOfProject(groups, parent);
      void savePlacement(({ groups, parents }) => {
        const currentParent = parents[reference.key];
        if (currentParent === undefined) return null;
        const currentGroup = groupOfProject(groups, currentParent);
        return placeProject(
          groups, parents, reference.key,
          currentGroup === null ? { kind: "ungroup" } : { kind: "project-after", groupId: currentGroup, projectKey: currentParent },
        );
      });
      reveal(groupFoldsOf(reference.key, groupId));
    },
    [groupFoldsOf, groups, parents, reveal, savePlacement],
  );

  // A parent missing from the list may still be loading or on a reconnecting host. Only the
  // daemon's own answer that it has no such project counts as a removal; any failure keeps the
  // links and tries again later.
  const missingParents = layout.missingParents.join("\n");
  const [parentCheck, setParentCheck] = useState(0);
  useEffect(() => {
    if (!missingParents || groupsState.status !== "ready") return;
    let cancelled = false;
    let retry: ReturnType<typeof setTimeout> | undefined;
    const timer = setTimeout(() => {
      projectIdsCall({}).then(
        (daemon) => {
          if (cancelled) return;
          const listed = new Set(daemon.projectIds);
          const gone = missingParents.split("\n").filter((key) => {
            const parsed = parseProjectKey(key);
            return parsed !== null && parsed.hostId === daemon.serverId && !listed.has(parsed.projectId);
          });
          if (!gone.length) return;
          const { order, savePlacement } = latest.current;
          void savePlacement(
            ({ groups, parents }) => dropProjects(groups, parents, gone, order),
            { quiet: true },
          );
        },
        () => {
          if (!cancelled) retry = setTimeout(() => setParentCheck((count) => count + 1), PARENT_CHECK_RETRY_MS);
        },
      );
    }, PARENT_CHECK_DELAY_MS);
    return () => {
      cancelled = true;
      clearTimeout(timer);
      clearTimeout(retry);
    };
  }, [groupsState.status, missingParents, parentCheck, projectIdsCall]);

  const confirmRemoveProject = useCallback(
    async (reference: ProjectRef, workspaceKeys: readonly string[]) => {
      setRemoving(true);
      try {
        const result = await removeProjectCall({ projectId: reference.id, hostId: reference.hostId });
        setDialog((current) =>
          current?.kind === "remove-project" && current.reference.key === reference.key ? null : current,
        );
        toast.show(
          result.removedWorkspaceIds.length
            ? t("project.removedWithWorkspaces", { count: result.removedWorkspaceIds.length })
            : t("project.removed"),
        );
        // Drop the removed project and its look so no stale key stays behind. Its sub-projects
        // take its place.
        const removedKeys = result.removedWorkspaceIds.map((id) => JSON.stringify([reference.hostId, id]));
        const { order, savePlacement } = latest.current;
        void savePlacement(({ groups, parents }) => dropProjects(groups, parents, [reference.key], order));
        void withoutDecorations([
          ["projects", [reference.key]],
          ["workspaces", [...workspaceKeys, ...removedKeys]],
        ]);
      } catch (error) {
        toast.error(t("project.removeFailed", { reason: errorText(error) }));
      } finally {
        setRemoving(false);
      }
    },
    [removeProjectCall, t, toast, withoutDecorations],
  );

  const sidebar = useMemo<RelationshipActions>(
    () => ({
      view,
      model: relationships,
      activeAgentKey,
      hoverStore,
      foldedAgents,
      foldedFamilies,
      familyColors,
      open: openAgent,
      archive: archiveAgent,
      menu: openWorkspaceMenu,
      register,
      refresh,
      refreshSync,
    }),
    [
      activeAgentKey, archiveAgent, familyColors, foldedAgents, foldedFamilies, hoverStore, openAgent, openWorkspaceMenu,
      refresh, refreshSync, register, relationships, view,
    ],
  );
  const draggedWorkspace = drag.subject?.kind === "workspace" ? drag.subject.key : null;
  const renderWorkspace = useCallback(
    (
      reference: WorkspaceRef,
      indent: number,
      rowIndex?: number,
      order?: WorkspaceDrag,
      showProject = false,
      workspaceHost: string | null = null,
    ) => {
      const row = (
        <RelationshipWorkspace
          key={reference.key}
          reference={reference}
          indent={indent}
          rowIndex={rowIndex}
          sidebar={sidebar}
          folded={collapsed.has(`w:${reference.key}`)}
          onToggle={() => toggle(`w:${reference.key}`)}
          onMenu={openWorkspaceMenu}
          onArchive={archiveWorkspace}
          showProject={showProject}
          hostLabel={workspaceHost}
          drag={order}
          dragging={draggedWorkspace === reference.key}
        />
      );
      return <MovingRow key={reference.key} id={reference.key}>{row}</MovingRow>;
    },
    [archiveWorkspace, collapsed, draggedWorkspace, openWorkspaceMenu, sidebar, toggle],
  );
  const renderNoProjectWorkspace = useCallback(
    (reference: WorkspaceRef, indent: number, rowIndex?: number, order?: WorkspaceDrag) =>
      renderWorkspace(reference, indent, rowIndex, order, false, workspaceHostLabel(reference.hostId)),
    [renderWorkspace, workspaceHostLabel],
  );

  if (groupsState.status === "loading" || layoutState.status === "loading") {
    return <StatusMessage message={t("sidebar.loading")} view={view} />;
  }
  if (groupsState.status === "error") {
    return (
      <StatusMessage
        message={t("sidebar.loadFailed", { reason: groupsState.error })}
        view={view}
        actions={[{ label: t("common.reload"), icon: "RefreshCw", onPress: () => void groupsState.reload() }]}
      />
    );
  }
  if (groupsState.status === "invalid") {
    return (
      <StatusMessage
        message={t("sidebar.invalid", { reason: groupsState.error })}
        view={view}
        actions={[
          { label: t("common.reload"), icon: "RefreshCw", onPress: () => void groupsState.reload() },
          { label: t("sidebar.resetGroups"), icon: "RotateCcw", onPress: () => void groupsState.reset() },
        ]}
      />
    );
  }

  /**
   * Projects `reference` can go under: the other top-level projects of the section it shows in (its
   * parent's section for a sub-project), in sidebar order.
   */
  const parentChoices = (reference: ProjectRef): ProjectRef[] => {
    const parent = parents[reference.key];
    const section = sectionOf(layout, reference.key);
    if (section === undefined) return [];
    const keys = section === null ? layout.ungrouped : (layout.groups.get(section) ?? []);
    return refsOf(keys).filter(
      (item) => item.key === parent || canNest(parents, reference.key, item.key),
    );
  };

  /** Only groups keep an order of projects, and only By project shows them. */
  const projectOrder = (reference: ProjectRef): MenuOrder | undefined => {
    const groupId = mode === "project" ? sectionOf(layout, reference.key) : undefined;
    if (!groupId) return undefined;
    return menuOrder(layout.groups.get(groupId) ?? [], reference.key, (step, past) =>
      onDrop(
        { kind: "project", key: reference.key, label: "" },
        { kind: step < 0 ? "project-before" : "project-after", groupId, projectKey: past },
      ),
    );
  };

  const draggingKey =
    drag.subject?.kind === "project"
      ? drag.subject.key
      : drag.subject?.kind === "group"
        ? drag.subject.id
        : null;

  const renderOverflow: ComponentProps<typeof ProjectBlock>["renderOverflow"] = (listKey, indent, count, expanded, rows) => (
    <WorkspaceOverflow
      key={look.workspaceLimit}
      listKey={listKey}
      count={count}
      expanded={expanded}
      onChange={showMore}
      sidebar={sidebar}
      indent={indent}
    >
      {rows}
    </WorkspaceOverflow>
  );

  const projectBlock = (
    reference: ProjectRef,
    groupId: string | null,
    { nested = false, section }: { nested?: boolean; section?: StatusSection<WorkspaceRef> } = {},
  ): ReactNode => {
    const listKey = listKeyIn(section?.foldKey, reference.key);
    // A section of By status shows only the sub-projects with a workspace in it.
    const children = nested ? [] : refsOf(layout.children.get(reference.key) ?? EMPTY_KEYS)
      .filter((child) => !section || lists.has(listKeyIn(section.foldKey, child.key)));
    return (
      <FoldAnchor key={reference.key} foldKey={`p:${listKey}`} sidebar={sidebar}>
        {(relation) => (
          <ProjectBlock
            relation={relation}
            reference={reference}
            listKey={listKey}
            groupId={groupId}
            section={section?.status}
            nested={nested}
            subProjects={children.map((child) => child.key)}
            collapsed={collapsed.has(`p:${listKey}`)}
            dragging={draggingKey === reference.key}
            pinnedCount={pinnedCountByProject.get(reference.key) ?? 0}
            view={view}
            onToggle={toggleProject}
            onMenu={openProjectMenu}
            renameFrom={renamingProject?.listKey === listKey ? renamingProject.name : null}
            renameRow={renameRow}
            onRename={renameProject}
            onCancelRename={cancelProjectRename}
            renderWorkspace={renderWorkspace}
            renderOverflow={renderOverflow}
            // Inside a host's own Ungrouped section the header already names the host.
            hostLabel={multiHost && look.showHostTags && (byStatus || groupId !== null) ? hostLabel(reference.hostId) : null}
          >
            {children.map((child) => projectBlock(child, groupId, { nested: true, section }))}
          </ProjectBlock>
        )}
      </FoldAnchor>
    );
  };

  const pinnedSection = pinned.length ? (
    <View>
      <SectionHeading title={t("sidebar.pinned")} view={view} />
      {pinned.map((reference, index) =>
        renderWorkspace(reference, 18, index, undefined, true, workspaceHostLabel(reference.hostId)),
      )}
    </View>
  ) : null;

  return (
    <RowContexts decorations={decorations} orders={workspaceOrders}>
      <DragProvider value={drag.controller}>
        <View ref={addTooltips} style={{ flex: 1 }}>
          <ToolbarRow
            view={view}
            allFolded={allFolded}
            onFoldAll={foldAll}
            mode={mode}
            setMode={switchMode}
            onCreateGroup={() => { switchMode("project"); createGroup(); }}
          />
          <View
            ref={viewportRef}
            {...drag.surfaceHandlers}
            onLayout={(event) => onViewportHeight(event.nativeEvent.layout.height)}
            style={{ flex: 1 }}
          >
            <ScrollView
              ref={scrollRef}
              scrollEnabled={!drag.scrollLocked}
              scrollEventThrottle={16}
              // The native desktop app draws its bar over the rows, on top of their buttons.
              showsVerticalScrollIndicator={WEB || TOUCH_OS}
              onScroll={(event) => {
                const y = event.nativeEvent.contentOffset.y;
                drag.controller.onScroll(y);
                onRailScroll(y);
              }}
              onContentSizeChange={(width, height) => {
                drag.controller.onContentHeight(height);
                if (width > 0 && height > 0) refresh();
              }}
              contentContainerStyle={{ paddingBottom: 24 }}
            >
              <View
                ref={contentRef}
                collapsable={false}
                onLayout={(event) => {
                  const rect = event?.nativeEvent?.layout;
                  if (rect) onContentLayout(rect.width, rect.height);
                  else refresh();
                }}
                style={gutterExtra ? { paddingLeft: gutterExtra } : undefined}
              >
                {byRelation ? (
                  <RelationshipsList
                    sidebar={sidebar}
                    hostLabel={multiHost && look.showHostTags ? hostLabel : undefined}
                  />
                ) : (
                  // Its own list per view, so that a change of view moves no rows.
                  <SectionMoves
                    key={mode}
                    places={statusOf}
                    lists={lists}
                    dropped={dropped}
                    still={still}
                    ground={sidebarGround(view.theme)}
                  >
                  {byStatus ? <>
                  {pinnedSection}

                  {sections.length || pinned.length ? null : (
                    <View style={{ paddingHorizontal: 12, paddingTop: 10 }}>
                      <Text style={styles.detail}>{t("sidebar.noWorkspaces")}</Text>
                    </View>
                  )}

                  {sections.map((section, index) => (
                    <Fragment key={section.foldKey}>
                      {index > 0 || pinned.length ? <View style={{ height: look.groupGap }} /> : null}
                      <FoldAnchor foldKey={section.foldKey} sidebar={sidebar}>
                        {(relation) => (
                          <StatusHeader
                            relation={relation}
                            status={section.status}
                            members={[...statusOf].flatMap(([workspace, key]) => (key === section.foldKey ? [workspace] : []))}
                            collapsed={collapsed.has(section.foldKey)}
                            view={view}
                            onToggle={() => toggle(section.foldKey)}
                          />
                        )}
                      </FoldAnchor>
                      {collapsed.has(section.foldKey)
                        ? null
                        : section.rows.flatMap(({ project, workspace }, rowIndex) =>
                            project === null
                              ? statusOf.has(workspace.key)
                                ? renderWorkspace(workspace, 18, rowIndex, undefined, false, workspaceHostLabel(workspace.hostId))
                                : []
                              : refsOf([project]).map((reference) => projectBlock(reference, null, { section })),
                          )}
                    </Fragment>
                  ))}
                </> : <>
                  {pinnedSection}

                  {groups.length === 0 ? (
                    <View style={{ paddingHorizontal: 12, paddingTop: 10 }}>
                      <Text style={styles.detail}>{t("sidebar.emptyHint")}</Text>
                      {hasMultipleHosts && typeof pluginHost === "string" ? (
                        <Text style={[styles.detail, { marginTop: 6 }]}>
                          {t("sidebar.emptyHostHint", { host: hostLabel(pluginHost) })}
                        </Text>
                      ) : null}
                    </View>
                  ) : null}

                  {groups.map((group, index) => {
                    const members = refsOf(layout.groups.get(group.id) ?? []);
                    const folded = collapsed.has(`g:${group.id}`);
                    return (
                      <Fragment key={group.id}>
                        {index > 0 || pinned.length ? <View style={{ height: look.groupGap }} /> : null}
                        <FoldAnchor foldKey={`g:${group.id}`} sidebar={sidebar}>
                          {(relation) => (
                            <GroupHeader
                              relation={relation}
                              group={group}
                              statusKeys={withSubProjects(members.map((reference) => reference.key))}
                              count={members.length}
                              collapsed={folded}
                              renaming={renamingId === group.id}
                              dragging={draggingKey === group.id}
                              view={view}
                              onToggle={toggleGroup}
                              onRename={rename}
                              onCancelRename={cancelRename}
                              onNewWorkspace={newWorkspaceInGroup}
                              onMenu={openGroupMenu}
                            />
                          )}
                        </FoldAnchor>
                        {folded ? null : members.length ? (
                          members.map((reference) => projectBlock(reference, group.id))
                        ) : (
                          <EmptyGroupRow groupId={group.id} view={view} />
                        )}
                      </Fragment>
                    );
                  })}

                  {ungroupedSections.map((section, index) => (
                    <Fragment key={section.foldKey}>
                      {index > 0 || groups.length || pinned.length ? (
                        <View style={{ height: look.groupGap }} />
                      ) : null}
                      <FoldAnchor foldKey={section.foldKey} sidebar={sidebar}>
                        {(relation) => (
                          <UngroupedHeader
                            relation={relation}
                            projects={withSubProjects(section.keys)}
                            count={section.keys.length}
                            collapsed={collapsed.has(section.foldKey)}
                            view={view}
                            onToggle={() => toggle(section.foldKey)}
                            hostId={section.hostId}
                            hostLabel={section.hostId ? hostLabel(section.hostId) : null}
                          />
                        )}
                      </FoldAnchor>
                      {collapsed.has(section.foldKey)
                        ? null
                        : refsOf(section.keys).map((reference) => projectBlock(reference, null))}
                    </Fragment>
                  ))}

                  {listedProjects.has(NO_PROJECT_KEY) ? (
                    <>
                      <View style={{ height: look.groupGap }} />
                      <NoProjectSection view={view} renderWorkspace={renderNoProjectWorkspace} renderOverflow={renderOverflow} />
                    </>
                  ) : null}
                </>}
                </SectionMoves>
                )}
                <LiveRelationshipRail
                  rails={rails}
                  laneCount={laneCount}
                  sidebar={sidebar}
                  foldedEnds={foldedEnds}
                  theme={view.theme}
                />
              </View>
              <DropIndicator store={drag.hit} theme={view.theme} />
            </ScrollView>
            {drag.subject ? (
              <Ghost
                subject={drag.subject}
                reference={drag.subject.kind === "project" ? byKey.get(drag.subject.key) : undefined}
                y={drag.ghostY}
                theme={view.theme}
              />
            ) : null}
          </View>
        </View>

        {dialog?.kind === "project" ? (
          <ProjectMenuDialog
            reference={dialog.reference}
            groups={groups}
            parents={parents}
            parentChoices={parentChoices(dialog.reference)}
            order={projectOrder(dialog.reference)}
            theme={view.theme}
            onChooseGroup={(groupId) => chooseGroup(dialog.reference, groupId)}
            onChooseParent={(parentKey) => chooseParent(dialog.reference, parentKey)}
            onUnnest={() => unnest(dialog.reference)}
            onNewWorkspace={() => {
              setDialog(null);
              view.navigation.openProject(dialog.reference);
            }}
            onOpenSettings={WEB ? () => openProjectSettings(dialog.reference) : undefined}
            rename={
              pluginHost === undefined
                ? "checking"
                : pluginHost !== null && pluginHost !== dialog.reference.hostId
                  ? "otherHost"
                  : "available"
            }
            onRename={(name) => startProjectRename(dialog.reference, dialog.listKey, name)}
            onDecorate={(name) =>
              setDialog({ kind: "decorate", target: { kind: "projects", key: dialog.reference.key, name } })
            }
            onRemove={() => setDialog({ kind: "remove-project", reference: dialog.reference })}
            onClose={closeDialog}
          />
        ) : null}
        {dialog?.kind === "remove-project" ? (
          <RemoveProjectDialog
            reference={dialog.reference}
            theme={view.theme}
            busy={removing}
            onConfirm={(workspaceKeys) => void confirmRemoveProject(dialog.reference, workspaceKeys)}
            onClose={closeDialog}
          />
        ) : null}
        {dialog?.kind === "workspace" ? (
          <WorkspaceMenu
            reference={dialog.reference}
            projectKey={workspaceProjectOf.get(dialog.reference.key)}
            listKey={listOf(dialog.reference.key)}
            onMove={onDrop}
            theme={view.theme}
            initialStep={dialog.step}
            onDecorate={(name) =>
              setDialog({ kind: "decorate", target: { kind: "workspaces", key: dialog.reference.key, name } })
            }
            onArchived={() => {
              void withoutDecorations([["workspaces", [dialog.reference.key]]]);
            }}
            onClose={closeDialog}
          />
        ) : null}
        {dialog?.kind === "archive-agent" ? (
          <ArchiveAgentDialog
            name={dialog.name}
            theme={view.theme}
            onConfirm={() => archiveAgentNow(dialog.agent)}
            onClose={closeDialog}
          />
        ) : null}
        {dialog?.kind === "decorate" ? (
          <DecorateDialog
            target={dialog.target}
            initial={decorations.get(dialog.target.kind, dialog.target.key)}
            theme={view.theme}
            onSave={(decoration) => {
              const target = dialog.target;
              setDialog(null);
              void withDecoration(target.kind, target.key, decoration);
            }}
            onClose={closeDialog}
          />
        ) : null}
        {dialog?.kind === "group" ? (
          <GroupMenuDialog
            name={dialog.group.name}
            order={menuOrder(groups.map((group) => group.id), dialog.group.id, (step, past) =>
              onDrop(
                { kind: "group", id: dialog.group.id, label: dialog.group.name },
                { kind: step < 0 ? "group-before" : "group-after", groupId: past },
              ),
            )}
            theme={view.theme}
            onDecorate={() =>
              setDialog({ kind: "decorate", target: { kind: "groups", key: dialog.group.id, name: dialog.group.name } })
            }
            onRename={() => {
              setDialog(null);
              setRenamingId(dialog.group.id);
            }}
            onDelete={() => {
              setDialog(null);
              requestDelete(dialog.group.id);
            }}
            onClose={closeDialog}
          />
        ) : null}
        {dialog?.kind === "new-workspace" ? (
          <NewWorkspaceDialog
            title={t("project.newWorkspace", { name: dialog.name })}
            choices={projectsInGroup(dialog.groupId).map((reference) => ({
              reference,
              nested: reference.key in parents,
              host: multiHost && look.showHostTags ? hostLabel(reference.hostId) : null,
            }))}
            theme={view.theme}
            onChoose={(reference) => {
              setDialog(null);
              view.navigation.openProject(reference);
            }}
            onAddFolder={() => setDialog({ kind: "add-folder", groupId: dialog.groupId, name: dialog.name })}
            onClose={closeDialog}
          />
        ) : null}
        {dialog?.kind === "add-folder" ? (
          <AddFolderDialog
            title={t("folder.title", { name: dialog.name })}
            projects={projectsInGroup(dialog.groupId)}
            hosts={hosts.filter((host) => host.status === "online")}
            pluginHost={pluginHost ?? null}
            host={multiHost && typeof pluginHost === "string" ? hostLabel(pluginHost) : null}
            theme={view.theme}
            addFolder={addFolderCall}
            searchFolders={searchFoldersCall}
            onAdded={(...added) => addedFolder(dialog, ...added)}
            onClose={closeDialog}
          />
        ) : null}
        {dialog?.kind === "move-project" ? (
          <MoveProjectDialog
            from={dialog.from}
            to={dialog.name}
            theme={view.theme}
            onConfirm={() => startInGroup(dialog.groupId, dialog.key, dialog.open)}
            onClose={closeDialog}
          />
        ) : null}
        {dialog?.kind === "delete-group" ? (
          <DeleteGroupDialog
            group={dialog.group}
            theme={view.theme}
            onConfirm={() => {
              const id = dialog.group.id;
              setDialog(null);
              void deleteGroup(id, true);
            }}
            onClose={closeDialog}
          />
        ) : null}
      </DragProvider>
    </RowContexts>
  );
}
