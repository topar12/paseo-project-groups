import {
  useAgent,
  useAgents,
  useWorkspaces,
  type AgentRef,
  type PluginSidebarViewProps,
  type WorkspaceRef,
} from "@getpaseo/plugin/client";
import { Icon } from "@getpaseo/plugin/client/ui";
import type { PluginAgentSnapshot } from "@getpaseo/plugin";
import {
  createContext,
  memo,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import { Pressable, Text, View } from "react-native";
import { ink, relatedFill, withAlpha } from "./colors";
import { useDecorations } from "./decor";
import { useOptionalDragSlot } from "./drag";
import { useT } from "./i18n";
import { LabelChip } from "./labels";
import { useLook, useViewActions, type Look } from "./look";
import { compareWorkspaceTimes, placeManually } from "./model";
import { lookupModel, useModelCatalog, type IndexedModel, type ModelCatalog } from "./models";
import { activeFamily, relationshipRows, type AgentRelationships, type RelationshipRow, type RelationshipFamily } from "./relationship-model";
import { RelationshipRail, familyColor, type RailSegment } from "./relationship-rail";
import { agentIndicator, type Indicator } from "./model";
import {
  ActionButton,
  HostTag,
  MetaLine,
  NameLine,
  StatusDot,
  WorkspaceOrders,
  WorkspaceRow,
  indicatorColor,
  isBusyIndicator,
  nameBox,
  statusSlotWidth,
  useHover,
  useLatest,
  useRowStyles,
  useRowWorkspace,
  useWorkspaceMeta,
  workspaceDetail,
  workspaceRowHeight,
  type FoldRelation,
  type Latest,
  type WorkspaceDrag,
  type WorkspaceTabs,
} from "./rows";
import { createStore } from "./store";
import { currentProps, rowMenuProps, sidebarNavProps } from "./web";

/** Narrow external store isolating hover highlight updates from the rest of the sidebar tree. */
export interface RelationshipHoverStore {
  getSnapshot(): string | null;
  hover(key: string): void;
  unhover(key: string): void;
  clear(): void;
  subscribe(listener: () => void): () => void;
}

export function createRelationshipHoverStore(): RelationshipHoverStore {
  const { get, set, subscribe } = createStore<string | null>(null);
  return {
    getSnapshot: get,
    hover: set,
    // Guard against adjacent-row ordering where B.onHoverIn fires before A.onHoverOut.
    unhover: (key) => {
      if (get() === key) set(null);
    },
    clear: () => set(null),
    subscribe,
  };
}

/**
 * The highlighted families: every one the hovered folded row hides part of, the hovered agent's, or
 * else the open agent's.
 */
function highlightedFamilies(sidebar: HighlightSource): readonly RelationshipFamily[] {
  const { model, activeAgentKey, foldedFamilies } = sidebar;
  const hovered = sidebar.hoverStore.getSnapshot();
  const folded = hovered === null ? undefined : foldedFamilies.get(hovered);
  if (folded) return folded;
  const family = activeFamily(model, hovered) ?? activeFamily(model, activeAgentKey);
  return family ? [family] : [];
}

/** Reads a value from the highlighted families. Rows re-render only when their own value changes. */
function useHighlight<T extends string | boolean | null>(
  sidebar: HighlightSource,
  read: (families: readonly RelationshipFamily[]) => T,
): T {
  const getSnapshot = () => read(highlightedFamilies(sidebar));
  return useSyncExternalStore(sidebar.hoverStore.subscribe, getSnapshot, getSnapshot);
}

function isInFamilies(families: readonly RelationshipFamily[], key: string): boolean {
  return families.some(({ parent, children }) => parent.key === key || children.some((child) => child.key === key));
}

function useHighlightedRelatedKey(
  sidebar: HighlightSource,
  related: readonly AgentRef[],
  activeRootKey: string | undefined,
): string | null {
  const clipped = useContext(ClippedRows);
  return useHighlight(sidebar, (families) => {
    if (clipped) return null;
    const matched = related.filter((item) => isInFamilies(families, item.key));
    return (matched.find((item) => item.key === activeRootKey) ?? matched[0])?.key ?? null;
  });
}

/** Subscribes solely to hover changes to drive RelationshipRail highlight without re-rendering GroupsList. */
export function LiveRelationshipRail({
  rails,
  laneCount,
  sidebar,
  foldedEnds,
  theme,
}: {
  rails: readonly RailSegment[];
  laneCount: number;
  sidebar: HighlightSource;
  foldedEnds: ReadonlySet<string>;
  theme: PluginSidebarViewProps["theme"];
}) {
  const parents = useHighlight(sidebar, (families) => families.map(({ parent }) => parent.key).join("\0"));
  const activeParentKeys = useMemo(() => new Set(parents ? parents.split("\0") : []), [parents]);
  return (
    <RelationshipRail
      rails={rails}
      laneCount={laneCount}
      activeParentKeys={activeParentKeys}
      foldedEnds={foldedEnds}
      familyColors={sidebar.familyColors}
      theme={theme}
    />
  );
}

/** What decides which rows and lines are highlighted. */
interface HighlightSource {
  model: AgentRelationships;
  activeAgentKey: string | null;
  /** Holds an agent's key, or the fold key of a row that can fold. */
  hoverStore: RelationshipHoverStore;
  /** The families whose lines end at a folded row, by its fold key. */
  foldedFamilies: ReadonlyMap<string, readonly RelationshipFamily[]>;
  /** The color of each family's line and badge, by its parent's key. */
  familyColors?: ReadonlyMap<string, string>;
}

export interface RelationshipActions extends HighlightSource {
  view: PluginSidebarViewProps;
  /** The agents whose lines end at a folded row, by its fold key. */
  foldedAgents: ReadonlyMap<string, readonly string[]>;
  open(agent: AgentRef): void;
  /** `running` asks before archiving, because archiving stops the run. */
  archive(agent: AgentRef, options: { name: string; running: boolean }): void;
  menu(workspace: WorkspaceRef): void;
  register(key: string, node: View | null): void;
  refresh(): void;
  refreshSync(): void;
}

function isAgentSelected(sidebar: RelationshipActions, agent: AgentRef, singleWorkspace?: WorkspaceRef): boolean {
  const activeAgent = sidebar.view.active.agent;
  if (activeAgent) {
    const resolved = sidebar.model.rootOf.get(activeAgent.key);
    if (resolved && sidebar.model.agents.has(resolved.key)) {
      return resolved.key === agent.key;
    }
  }
  return !!singleWorkspace && sidebar.view.active.workspace?.key === singleWorkspace.key;
}

/** Quiet, non-expanding badge on parent rows echoing the family rail color. */
function ChildBadge({
  count,
  familyHex,
  highlighted,
  theme,
}: {
  count: number;
  familyHex: string;
  highlighted: boolean;
  theme: PluginSidebarViewProps["theme"];
}) {
  const t = useT();
  const look = useLook();
  const styles = useRowStyles(theme);
  // The line's color, except for the number: that has to read on the pill.
  const iconColor = highlighted ? familyHex : withAlpha(familyHex, 0.85);
  const numberColor = highlighted ? { color: ink(theme, familyHex, { filled: true, tint: 0.12 }) } : null;
  return (
    <View
      accessible
      accessibilityRole="text"
      accessibilityLabel={t("relation.children", { count })}
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: 3,
        flexShrink: 0,
        paddingHorizontal: 5,
        paddingVertical: 1,
        borderRadius: 999,
        borderWidth: 1,
        borderColor: highlighted ? withAlpha(familyHex, 0.55) : withAlpha(familyHex, 0.3),
        backgroundColor: highlighted ? withAlpha(familyHex, 0.12) : undefined,
      }}
    >
      <Icon name="GitFork" size={Math.max(9, look.small - 1)} color={iconColor} />
      <Text selectable={false} numberOfLines={1} style={[styles.detail, numberColor]}>
        {t("relation.count", { count })}
      </Text>
    </View>
  );
}

export const ClippedRows = createContext(false);

/** The row where connection lines to `agentKeys` end: a workspace's own, or a folded one that hides them. */
function RelationAnchor({
  agentKeys,
  rowIndex,
  sidebar,
  children,
}: {
  agentKeys: readonly string[];
  rowIndex?: number;
  sidebar: RelationshipActions;
  children: ReactNode;
}) {
  const { register, refresh, refreshSync } = sidebar;
  const clipped = useContext(ClippedRows);
  // New keys make a new ref. React clears every old ref before it sets any new one, so an agent that
  // moves between rows, as when its project unfolds, always ends up registered to the row it is on.
  const ref = useCallback(
    (node: View | null) => {
      for (const key of agentKeys) register(key, node);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [agentKeys.join("\0"), register],
  );

  // Reordering workspaces inside a project preserves container height (so ResizeObserver does not
  // fire); trigger a synchronous re-measure when this row's index changes.
  const prevRowIndexRef = useRef<number | undefined>(rowIndex);
  useLayoutEffect(() => {
    if (prevRowIndexRef.current === rowIndex) return;
    prevRowIndexRef.current = rowIndex;
    refreshSync();
  }, [rowIndex, refreshSync]);

  return (
    <View
      ref={clipped ? null : ref}
      collapsable={false}
      onLayout={!clipped && agentKeys.length ? (event) => {
        const rect = event?.nativeEvent?.layout;
        if (rect && (rect.width <= 0 || rect.height <= 0)) return;
        refresh();
      } : undefined}
    >
      {children}
    </View>
  );
}

const RELATION_ROW_GAP = 2;

/**
 * Where tree lines meet a row. `anchor` is the center of the title line, measured from the row's
 * top, so the corner stays on the title when a row wraps or carries a project line. `dotCenter`
 * is the dot's center from a row's indent: lines line up with the dots. `armEnd` is where the
 * corner's arm stops, at the row's dot or, when the row shows none, just before its name. `stemTop`
 * is where the line down to the row's children starts, below its dot.
 */
interface TreeAnchor {
  anchor: number;
  /** By relation only. Subagent lines in By project keep their offset under the workspace's dot. */
  dotCenter?: number;
  armEnd?: number;
  stemTop?: number;
}

/**
 * The anchor for a tree row whose title line starts `padTop` below its top. A row without a
 * visible dot (a finished one, or dots turned off) gets the arm up to its name instead.
 */
function treeAnchor(look: Look, { indent, padTop, gap, indicator }: {
  indent: number;
  padTop: number;
  gap: number;
  indicator: Indicator;
}): TreeAnchor {
  const slot = look.showStatusDots ? statusSlotWidth(look.runningIndicator) : 0;
  // With dots turned off the lines run beside the names, not over them.
  const dotCenter = look.showStatusDots ? slot / 2 : -5;
  const dotShown = look.showStatusDots && indicator !== "done";
  // A running mark fills the slot, a plain dot is 6 points wide. Leave a point of air before either.
  const radius = indicator === "running" ? slot / 2 : 3;
  const armEnd = dotShown ? indent + dotCenter - radius - 1 : indent + (slot ? slot + gap : 0) - 3;
  const anchor = padTop + look.line / 2;
  // Every running mark is about as high as the spinner. A line through a mark hides its lower half.
  const stemTop = dotShown ? anchor + (indicator === "running" ? 6 : 3) + 1 : anchor;
  return { anchor, dotCenter, armEnd, stemTop };
}

function TreeGuides({
  depth,
  last,
  guides,
  step,
  baseIndent,
  theme,
  emphasized,
  rowGap = 0,
  at,
  stem = false,
}: {
  depth: number;
  last: boolean;
  guides: readonly boolean[];
  step: number;
  baseIndent: number;
  theme: PluginSidebarViewProps["theme"];
  emphasized: boolean;
  rowGap?: number;
  at: TreeAnchor;
  /** The row has children right below it: draw its line from its dot down to the row's end. */
  stem?: boolean;
}) {
  const { relationWidth: width, relationColor } = useLook();
  if (depth <= 0 && !stem) return null;
  // Sidebar borders can be nearly identical to the background. Use the text
  // palette on both themes, including over the selected row's border-color fill.
  const color = relationColor ?? (emphasized ? theme.colors.foreground : withAlpha(theme.colors.foregroundMuted, 0.82));
  const offset = at.dotCenter !== undefined ? at.dotCenter - width / 2 : 3;
  const x = (level: number) => baseIndent + level * step + offset;
  const elbowX = x(Math.min(4, depth) - 1);
  const arm = Math.max(6, at.armEnd !== undefined ? at.armEnd - elbowX : step - 5);
  const top = rowGap ? -rowGap : 0;
  const vertical = (level: number) => (
    <View
      key={level}
      pointerEvents="none"
      style={{ position: "absolute", left: x(level), top, bottom: 0, width, backgroundColor: color }}
    />
  );
  return (
    <>
      {depth > 0 ? guides.slice(0, 3).map((active, level) => active ? vertical(level) : null) : null}
      {depth <= 0 ? null : last ? (
        <View
          pointerEvents="none"
          style={{
            position: "absolute", left: elbowX, top,
            height: at.anchor - top + width / 2, width: arm,
            borderLeftWidth: width, borderBottomWidth: width,
            borderBottomLeftRadius: 5, borderColor: color,
          }}
        />
      ) : (
        <>
          {vertical(Math.min(4, depth) - 1)}
          <View
            pointerEvents="none"
            style={{
              position: "absolute", left: elbowX + width, top: at.anchor - width / 2,
              width: arm - width, height: width,
              backgroundColor: color,
            }}
          />
        </>
      )}
      {stem ? (
        // Children hang from the level after this row's. A depth-4 row's children stay at level 3,
        // which its own corner is on, and not its dot.
        <View
          pointerEvents="none"
          style={{
            position: "absolute", left: x(Math.min(3, depth)), bottom: 0,
            top: depth > 3 ? at.anchor : at.stemTop ?? at.anchor,
            width, backgroundColor: color,
          }}
        />
      ) : null}
    </>
  );
}

const capitalized = (word: string) => word[0]!.toUpperCase() + word.slice(1);

/** A model id as Paseo's own model list names it: "GPT-6.3 Astra", "Opus 5.6", "Opus 4.8 1M". */
const modelName = (id: string) =>
  id
    .replace(/^gpt-(\d+(?:\.\d+)*)(?:-([a-z]+))?$/i, (_, version: string, variant?: string) =>
      `GPT-${version}${variant ? " " + capitalized(variant) : ""}`)
    // A date after the version, as in claude-haiku-4-5-20251001, names one release of the same model.
    .replace(/^claude-([a-z]+)-(\d+)(?:-(\d{1,2}))?(?:-\d{8})?(\[1m\])?$/i,
      (_, family: string, major: string, minor?: string, long?: string) =>
        `${capitalized(family)} ${major}${minor ? "." + minor : ""}${long ? " 1M" : ""}`);
const EFFORT_NAMES: Record<string, string> = { xhigh: "Extra High", ultracode: "Ultra Code" };

/** Codex's label for gpt-6.3-astra is "GPT-6.3-Astra": the id again, so our own format is used. */
const repeatsId = (label: string, id: string) => label.toLowerCase() === id.toLowerCase();

function nameOf(model: string, entry: IndexedModel | undefined): string {
  if (!entry) return modelName(model);
  const own = modelName(entry.id);
  return own !== entry.id && repeatsId(entry.label, entry.id) ? own : entry.label;
}

function effortOf(effort: string, entry: IndexedModel | undefined): string {
  const label = entry?.thinking.get(effort);
  return label && !repeatsId(label, effort) ? label : EFFORT_NAMES[effort] ?? capitalized(effort);
}

/** Never infer a worker's settings from its parent. Keep provider subtitles intact. */
function modelLabel(
  item: {
    provider?: string | null;
    model?: string | null;
    thinkingOptionId?: string | null;
    subtitle?: string | null;
  },
  catalog?: ModelCatalog,
): string | undefined {
  const model = item.model?.trim();
  const effort = item.thinkingOptionId?.trim();
  const entry = model ? lookupModel(catalog, model, item.provider) : undefined;
  const parts = [model && nameOf(model, entry), effort && effortOf(effort, entry)];
  return parts.filter(Boolean).join(" · ") || item.subtitle?.trim() || undefined;
}

function AgentName({ title, detail, theme, selected, hovered, color, small = false }: {
  title: string;
  detail?: string;
  theme: PluginSidebarViewProps["theme"];
  selected: boolean;
  hovered: boolean;
  color?: string | null;
  small?: boolean;
}) {
  const look = useLook();
  const styles = useRowStyles(theme);
  const { flex: _fill, ...nameStyle } = styles.workspaceName;
  const name = (
    <Text
      selectable={false}
      numberOfLines={1}
      style={[
        nameStyle,
        detail ? { maxWidth: "100%" } : nameBox(look),
        small && { fontSize: look.small },
        color ? { color, opacity: 1 } : null,
        selected ? { opacity: 1, fontWeight: "600" } : hovered ? { opacity: 1 } : null,
      ]}
    >
      {title}
    </Text>
  );
  if (!detail) return name;
  return (
    <View style={{ ...nameBox(look), flexDirection: "row", alignItems: "center", flexWrap: "wrap", columnGap: 7 }}>
      {name}
      <Text
        selectable={false}
        numberOfLines={1}
        style={[styles.detail, { fontSize: Math.max(10, look.small - 2), maxWidth: "100%" }]}
      >
        {detail}
      </Text>
    </View>
  );
}

/** What an agent row does when it is pressed. */
interface AgentRowActions {
  open(): void;
  archive(options: { name: string; running: boolean }): void;
  /** Opens the workspace's menu. */
  menu(): void;
}

/** The part of an agent row that draws. Like `WorkspaceRowContent`, it takes only what it shows. */
const AgentRowContent = memo(function AgentRowContent({
  agent,
  workspaceRef,
  onlyAgent,
  title: agentTitle,
  detail,
  indicator: agentStatus,
  active,
  highlighted,
  indent,
  theme,
  layout,
  hoverStore,
  last,
  branchDepth,
  guides,
  treeStep,
  treeBase,
  stem,
  hostLabel,
  actions,
}: {
  agent: AgentRef;
  workspaceRef: WorkspaceRef;
  /** The agent is the only one in its workspace, so the row stands for both. */
  onlyAgent: boolean;
  title: string | null;
  detail?: string;
  indicator: Indicator;
  active: boolean;
  highlighted: boolean;
  indent: number;
  theme: PluginSidebarViewProps["theme"];
  layout: PluginSidebarViewProps["layout"];
  hoverStore: RelationshipHoverStore;
  last: boolean;
  branchDepth: number;
  guides: readonly boolean[];
  treeStep: number;
  treeBase: number;
  stem: boolean;
  hostLabel: string | null;
  actions: Latest<AgentRowActions>;
}) {
  const look = useLook();
  const workspace = useRowWorkspace(workspaceRef, true);
  const onHover = useCallback(
    (hovering: boolean) => (hovering ? hoverStore.hover(agent.key) : hoverStore.unhover(agent.key)),
    [agent.key, hoverStore],
  );
  const hover = useHover(layout, onHover);
  const t = useT();
  const styles = useRowStyles(theme);
  const workspaceColor = useDecorations().get("workspaces", workspaceRef.key).color;

  // Single-agent workspaces follow the Branch title setting and custom workspace color like By project.
  const title =
    (look.workspaceTitle === "branch" && onlyAgent && workspace?.branch ? workspace.branch : null) ??
    agentTitle ??
    workspace?.title ??
    agent.id;
  const nameColor = onlyAgent && workspaceColor ? ink(theme, workspaceColor, { filled: active || highlighted }) : undefined;
  // A workspace's only agent shows the workspace status, as By project does, which also counts
  // subagents working in that workspace's tabs.
  const status = onlyAgent && workspace ? workspace.indicator : agentStatus;
  const statusLabel = onlyAgent
    ? workspace?.indicatorLabel
    : agentStatus === "done" ? null : t(`status.${agentStatus}`);
  const running = status === "running";
  const indicator = indicatorColor(status, theme, look.statusColors);
  const meta = useWorkspaceMeta(workspaceRef, workspace, { project: null, title });
  useEffect(() => () => hoverStore.unhover(agent.key), [agent.key, hoverStore]);
  const openLabel = statusLabel
    ? t("workspace.openWithStatus", { name: title, status: statusLabel })
    : t("workspace.open", { name: title });
  // The title line keeps its place when the name wraps or a project line follows, so the dot and
  // the tree lines stay on it.
  const hasDetails = !!(workspace?.project || meta);
  const height = workspace ? workspaceRowHeight(look, hasDetails) : look.row;
  const padTop = hasDetails
    ? Math.max(3, Math.floor((height - look.line - 1 - look.smallLine) / 2))
    : (height - look.line) / 2;
  const at = treeAnchor(look, { indent, padTop, gap: 5, indicator: status });

  return (
    <View
      {...hover.focusProps}
      {...(onlyAgent ? rowMenuProps(() => actions.current.menu()) : null)}
      style={[
        styles.rounded,
        active
          ? styles.selected
          : highlighted
            ? { backgroundColor: relatedFill(theme) }
            : null,
        {
          flexDirection: "row",
          alignItems: "center",
          paddingLeft: indent,
          paddingRight: 8,
          gap: 5,
        },
      ]}
    >
      <TreeGuides
        depth={branchDepth}
        last={last}
        guides={guides}
        step={treeStep}
        baseIndent={treeBase}
        theme={theme}
        emphasized={active || hover.hovered || highlighted}
        rowGap={RELATION_ROW_GAP}
        at={at}
        stem={stem}
      />
      <Pressable
        {...sidebarNavProps({ pgNav: "", pgAgent: agent.key })}
        accessibilityRole="button"
        accessibilityState={{ selected: active }}
        {...currentProps(active)}
        accessibilityLabel={openLabel}
        accessibilityHint={detail}
        onPress={() => actions.current.open()}
        onHoverIn={hover.onHoverIn}
        onHoverOut={hover.onHoverOut}
        style={{
          flex: 1,
          flexDirection: "row",
          minWidth: 0,
          alignItems: "flex-start",
          minHeight: height,
          paddingTop: padTop,
          paddingBottom: padTop,
          gap: 5,
        }}
      >
        {look.showStatusDots ? (
          <View style={{ height: look.line, justifyContent: "center" }}>
            <StatusDot inTree theme={theme} color={indicator} running={running} />
          </View>
        ) : null}
        <View style={{ flex: 1, minWidth: 0, gap: hasDetails ? 1 : 0 }}>
          <NameLine
            {...hover.actions}
            slots={hover.canHover ? 1 : 0}
            iconSize={look.icon}
            line={look.line}
            detail={workspace ? workspaceDetail(workspace, look, theme, [styles.detail, { lineHeight: look.line }]) : null}
            // Hovering must not push the model name to a line of its own.
            reserve={detail ? "always" : undefined}
            buttons={
              hover.canHover ? (
                <ActionButton
                  icon="Archive"
                  label={t("relation.archive", { name: title })}
                  color={theme.colors.foregroundMuted}
                  size={look.icon}
                  theme={theme}
                  onPress={() => actions.current.archive({ name: title, running: isBusyIndicator(agentStatus) })}
                  onHoverIn={hover.onHoverIn}
                />
              ) : null
            }
          >
            <AgentName title={title} detail={detail} theme={theme} selected={active} hovered={hover.hovered} color={nameColor} />
          </NameLine>
          {workspace?.project ? (
            <View style={{ flexDirection: "row", alignItems: "center", gap: 4, minWidth: 0 }}>
              <Icon name="Folder" size={Math.max(9, look.small - 1)} color={theme.colors.foregroundMuted} />
              <Text selectable={false} numberOfLines={2} style={[styles.detail, { flexShrink: 1, minWidth: 0 }]}>
                {workspace.project}
              </Text>
              {hostLabel ? <HostTag label={hostLabel} theme={theme} /> : null}
            </View>
          ) : null}
          {meta && <MetaLine {...meta} theme={theme} />}
        </View>
      </Pressable>
    </View>
  );
});

function AgentRow({
  agent,
  indent,
  sidebar,
  last,
  branchDepth,
  guides,
  treeStep,
  treeBase,
  stem,
  hostLabel,
}: {
  agent: AgentRef;
  indent: number;
  sidebar: RelationshipActions;
  last: boolean;
  branchDepth: number;
  guides: readonly boolean[];
  treeStep: number;
  treeBase: number;
  stem: boolean;
  hostLabel?: (hostId: string) => string;
}) {
  const info = useAgent(agent, (item) => ({
    title: item.title,
    hasParent: Boolean(item.parentAgent),
    provider: item.provider,
    model: item.model,
    thinkingOptionId: item.thinkingOptionId,
    workspace: item.workspace,
    indicator: agentIndicator(item),
  }));
  const catalog = useModelCatalog(info?.hasParent && info.model ? agent.hostId : undefined);
  const highlighted = useHighlight(sidebar, (families) => isInFamilies(families, agent.key));
  const agentKeys = useMemo(() => [agent.key], [agent.key]);
  const actions = useLatest<AgentRowActions>({
    open: () => sidebar.open(agent),
    archive: (options) => sidebar.archive(agent, options),
    menu: () => (info ? sidebar.menu(info.workspace) : undefined),
  });
  if (!info) return null;
  const detail = info.hasParent ? modelLabel(info, catalog) : undefined;
  const onlyAgent = (sidebar.model.byWorkspace.get(info.workspace.key)?.length ?? 0) === 1;
  return (
    <RelationAnchor agentKeys={agentKeys} sidebar={sidebar}>
      <AgentRowContent
        agent={agent}
        workspaceRef={info.workspace}
        onlyAgent={onlyAgent}
        title={info.title}
        detail={detail}
        indicator={info.indicator}
        active={isAgentSelected(sidebar, agent, onlyAgent ? info.workspace : undefined)}
        highlighted={highlighted}
        indent={indent}
        theme={sidebar.view.theme}
        layout={sidebar.view.layout}
        hoverStore={sidebar.hoverStore}
        last={last}
        branchDepth={branchDepth}
        guides={guides}
        treeStep={treeStep}
        treeBase={treeBase}
        stem={stem}
        hostLabel={hostLabel ? hostLabel(info.workspace.hostId) : null}
        actions={actions}
      />
    </RelationAnchor>
  );
}

/** Provider sessions have rows but no independently navigable Paseo tab. */
function ProviderRow({ row, indent, sidebar, tree = false, stem = false }: {
  row: RelationshipRow;
  indent: number;
  sidebar: RelationshipActions;
  tree?: boolean;
  stem?: boolean;
}) {
  const { agent } = row;
  const { theme, layout } = sidebar.view;
  const t = useT();
  const { openSubagent } = useViewActions();
  const item = sidebar.model.providers.get(agent.key)!;
  const catalog = useModelCatalog(item.model ? item.hostId : undefined);
  const kind = item.title?.trim();
  const task = item.description?.trim();
  // Some providers start the subtitle with the title. Do not show it twice.
  const detail = modelLabel(item, catalog)?.split(" · ").filter((part, index) => index > 0 || part !== kind).join(" · ");
  return (
    <RelationAnchor agentKeys={[agent.key]} sidebar={sidebar}>
      <SubagentLine
        row={row}
        indent={indent}
        compact={layout.compact}
        theme={theme}
        title={task || kind || t("relation.subagent")}
        kind={task && task !== kind ? kind : undefined}
        detail={detail || undefined}
        tree={tree}
        stem={stem}
        indicator="running"
        action={{ key: agent.key, open: () => sidebar.open(agent), parent: !openSubagent || item.otherHost }}
      />
    </RelationAnchor>
  );
}

/**
 * Local agent tabs have their own status. Project metadata belongs to the workspace above.
 * A listed root keeps its rail anchor on the workspace row, so its line is not lost when the
 * list folds: see `listedRoots`.
 */
function WorkspaceTabRow({ row, indent, sidebar, anchored = true }: {
  row: RelationshipRow;
  indent: number;
  sidebar: RelationshipActions;
  anchored?: boolean;
}) {
  const { agent } = row;
  const { theme, active, layout } = sidebar.view;
  const t = useT();
  const item = useAgent(agent, (snapshot) => ({
    title: snapshot.title,
    provider: snapshot.provider,
    model: snapshot.model,
    thinkingOptionId: snapshot.thinkingOptionId,
    indicator: agentIndicator(snapshot),
  }));
  const catalog = useModelCatalog(item?.model ? agent.hostId : undefined);
  if (!item) return null;
  const detail = modelLabel(item, catalog);
  const line = (
    <SubagentLine
      row={row}
      indent={indent}
      compact={layout.compact}
      theme={theme}
      title={item.title?.trim() || t("relation.subagent")}
      indicator={item.indicator}
      detail={detail}
      selected={active.agent?.key === agent.key}
      action={{ key: agent.key, open: () => sidebar.open(agent) }}
    />
  );
  return anchored ? <RelationAnchor agentKeys={[agent.key]} sidebar={sidebar}>{line}</RelationAnchor> : line;
}

/** The settings preview uses the same layout without registering real agent actions. */
export function SubagentLine({
  row, indent, compact, theme, title, kind, detail, indicator, selected = false, action, tree = false, stem = false,
}: {
  row: Omit<RelationshipRow, "agent">;
  indent: number;
  compact: boolean;
  theme: PluginSidebarViewProps["theme"];
  title: string;
  /** The kind of worker, as a pill before a title that says what it does. */
  kind?: string;
  detail?: string;
  indicator: Indicator;
  selected?: boolean;
  /** By relation: lines run through the dots, as on agent rows. */
  tree?: boolean;
  /** The row has children right below it. */
  stem?: boolean;
  action?: { key: string; open(): void; parent?: boolean };
}) {
  const { depth, last, guides } = row;
  const look = useLook();
  const styles = useRowStyles(theme);
  const t = useT();
  const [hovered, setHovered] = useState(false);
  const step = compact ? 12 : tree ? 14 : 15;
  const base = indent + (!tree && look.showStatusDots ? 6 : 0);
  const left = base + Math.min(depth, 4) * step;
  // Keep the title line where a one-line row has it; a wrapped model name grows the row downward.
  const padTop = (look.tabRow - look.line) / 2;
  const anchor = treeAnchor(look, { indent: left, padTop, gap: styles.row.gap, indicator });
  const at = tree ? anchor : { anchor: anchor.anchor };
  const style = [
    styles.row, styles.rounded,
    { paddingLeft: left, minHeight: look.tabRow, alignItems: "flex-start" as const, paddingTop: padTop, paddingBottom: padTop },
    selected ? styles.selected : hovered && { backgroundColor: relatedFill(theme) },
  ];
  const contents = (
    <>
      <TreeGuides
        depth={depth}
        last={last}
        guides={guides}
        step={step}
        baseIndent={base}
        theme={theme}
        emphasized={selected || hovered}
        rowGap={tree ? RELATION_ROW_GAP : 0}
        at={at}
        stem={stem}
      />
      {look.showStatusDots && (
        <View style={{ height: look.line, justifyContent: "center" }}>
          <StatusDot inTree theme={theme} color={indicatorColor(indicator, theme, look.statusColors)} running={indicator === "running"} />
        </View>
      )}
      {kind ? (
        <View style={{ height: look.line, justifyContent: "center", flexShrink: 0, maxWidth: "40%" }}>
          <LabelChip
            name={kind}
            color={undefined}
            theme={theme}
            fontSize={Math.max(10, look.small - 2)}
            lineHeight={look.smallLine}
          />
        </View>
      ) : null}
      <AgentName title={title} detail={detail} theme={theme} selected={selected} hovered={hovered} small />
    </>
  );
  if (!action) return <View style={style}>{contents}</View>;
  return (
    <Pressable
      {...sidebarNavProps({ pgNav: "", pgAgent: action.key })}
      accessibilityRole="button"
      accessibilityLabel={t(action.parent ? "relation.openParent" : "workspace.open", { name: title })}
      accessibilityHint={[indicator === "done" ? null : t(`status.${indicator}`), kind, detail].filter(Boolean).join(", ") || undefined}
      accessibilityState={{ selected }}
      {...currentProps(selected)}
      onPress={action.open}
      onHoverIn={() => setHovered(true)}
      onHoverOut={() => setHovered(false)}
      style={style}
    >
      {contents}
    </Pressable>
  );
}

const NO_AGENTS: readonly string[] = [];

/**
 * A heading that can fold. While it is folded, the lines to the agents it hides end here, and it is
 * highlighted with their families. It reports hovers when open too, so that folding it under the
 * pointer highlights them at once.
 */
export function FoldAnchor({
  foldKey,
  sidebar,
  children,
}: {
  foldKey: string;
  sidebar: RelationshipActions;
  children: (relation: FoldRelation) => ReactNode;
}) {
  const { foldedAgents, foldedFamilies, hoverStore } = sidebar;
  const own = foldedFamilies.get(foldKey);
  const highlighted = useHighlight(sidebar, (families) =>
    !!own?.some((family) => families.some((item) => item.parent.key === family.parent.key)));
  const onHover = useCallback(
    (hovering: boolean) => (hovering ? hoverStore.hover(foldKey) : hoverStore.unhover(foldKey)),
    [foldKey, hoverStore],
  );
  useEffect(() => () => hoverStore.unhover(foldKey), [foldKey, hoverStore]);
  return (
    <RelationAnchor agentKeys={foldedAgents.get(foldKey) ?? NO_AGENTS} sidebar={sidebar}>
      {children({ highlighted, onHover })}
    </RelationAnchor>
  );
}

function RelatedWorkspaceRow({
  tabs,
  reference,
  indent,
  rowIndex,
  related,
  singleRoot,
  activeRootKey,
  sidebar,
  onMenu,
  onArchive,
  onOpen,
  showProject = false,
  drag,
}: {
  reference: WorkspaceRef;
  indent: number;
  rowIndex?: number;
  tabs?: WorkspaceTabs;
  drag?: WorkspaceDrag;
  related: readonly AgentRef[];
  singleRoot: boolean;
  activeRootKey: string | undefined;
  sidebar: RelationshipActions;
  onMenu: (ref: WorkspaceRef) => void;
  onArchive?: (ref: WorkspaceRef, confirm: boolean) => void;
  onOpen?: (openDefault: () => void) => void;
  showProject?: boolean;
}) {
  const { model, view } = sidebar;
  const highlightedKey = useHighlightedRelatedKey(sidebar, related, activeRootKey);
  const relatedKeys = useMemo(() => related.map((item) => item.key), [related]);
  const relatedKeysRef = useRef<readonly string[]>(relatedKeys);
  useEffect(() => {
    const prev = relatedKeysRef.current;
    relatedKeysRef.current = relatedKeys;
    const nextSet = new Set(relatedKeys);
    for (const key of prev) {
      if (!nextSet.has(key)) sidebar.hoverStore.unhover(key);
    }
  }, [relatedKeys, sidebar.hoverStore]);
  useEffect(
    () => () => {
      for (const key of relatedKeysRef.current) sidebar.hoverStore.unhover(key);
    },
    [sidebar.hoverStore],
  );

  const { showRelations, relationColor } = useLook();
  // A local-only root needs a keyboard anchor, but cannot represent a rail.
  const railRoots = showRelations
    ? related.filter((item) => model.parents.has(item.key) || model.children.has(item.key))
    : [];
  const candidates = railRoots.length ? railRoots : related;
  const primary =
    candidates.find((item) => item.key === highlightedKey) ??
    candidates.find((item) => item.key === activeRootKey) ??
    candidates[0]!;
  const count = showRelations ? model.children.get(primary.key)?.length ?? 0 : 0;
  const highlighted = showRelations && highlightedKey !== null;
  const familyHex = relationColor ?? sidebar.familyColors?.get(primary.key) ?? familyColor(primary.key);
  const badge = useMemo(
    () => count > 0
      ? <ChildBadge count={count} familyHex={familyHex} highlighted={highlighted} theme={view.theme} />
      : null,
    [count, familyHex, highlighted, view.theme],
  );

  return (
    <RelationAnchor agentKeys={relatedKeys} rowIndex={rowIndex} sidebar={sidebar}>
      <WorkspaceRow
        reference={reference}
        indent={indent}
        view={view}
        onMenu={onMenu}
        onArchive={onArchive}
        onOpen={onOpen}
        showProject={showProject}
        tabs={tabs}
        drag={drag}
        relation={{
          key: primary.key,
          highlighted,
          open: singleRoot ? () => sidebar.open(primary) : () => view.navigation.openWorkspace(reference),
          onHover: (hover) => (hover ? sidebar.hoverStore.hover(primary.key) : sidebar.hoverStore.unhover(primary.key)),
          trailing: badge,
        }}
      />
    </RelationAnchor>
  );
}

export function RelationshipWorkspace({
  folded,
  onToggle,
  reference,
  indent,
  rowIndex,
  sidebar,
  onMenu,
  onArchive,
  showProject = false,
  drag,
  dragging = false,
}: {
  folded: boolean;
  onToggle: () => void;
  reference: WorkspaceRef;
  indent: number;
  rowIndex?: number;
  sidebar: RelationshipActions;
  onMenu: (ref: WorkspaceRef) => void;
  onArchive?: (ref: WorkspaceRef, confirm: boolean) => void;
  showProject?: boolean;
  /** Set in a project's list, where the row moves within the project. */
  drag?: WorkspaceDrag;
  /** This workspace is the one being dragged. */
  dragging?: boolean;
}) {
  const { model, view } = sidebar;
  const look = useLook();
  const roots = model.byWorkspace.get(reference.key) ?? [];
  const rows = model.tabRows.get(reference.key);
  const activeKey = view.active.agent?.key;
  const activeRoot = activeKey ? model.rootOf.get(activeKey) : undefined;
  const activeRootKey = activeKey ? activeRoot?.key ?? activeKey : undefined;
  const { focusedSubagentParent } = useViewActions();
  // The active agent can be null or the owner on a provider panel. Read the
  // focused tab on click, even if its finished worker has already left the list.
  const onOpen = view.active.workspace?.key === reference.key
    ? (openDefault: () => void) => {
        const parentId = focusedSubagentParent?.(reference.id);
        const panelRoot = parentId ? roots.find((root) => root.id === parentId) : undefined;
        const activeTabRoot = activeRoot && activeRoot.key !== activeKey
          ? roots.find((root) => root.key === activeRoot.key)
          : undefined;
        const target = panelRoot ?? activeTabRoot;
        if (target) sidebar.open(target);
        else openDefault();
      }
    : undefined;
  const tabs = rows ? {
    count: rows.length,
    expanded: !folded,
    selected: !!activeKey && (model.tabParents.has(activeKey) || model.listedRoots.has(activeKey)) &&
      model.workspaces.get(activeKey) === reference.key,
    toggle: onToggle,
  } : undefined;
  // Register only the workspace row as the endpoint for cross-workspace rails.
  // Local rows get their own anchors for keyboard focus and scrolling.
  const related = roots.filter((agent) =>
    model.tabChildren.has(agent.key) ||
    (look.showRelations && (model.parents.has(agent.key) || model.children.has(agent.key))),
  );
  const shared = { reference, indent, tabs, onMenu, onArchive, onOpen, showProject, drag };
  // The drop slot spans the row and its open tabs, which move with it.
  const slotRef = useOptionalDragSlot(
    `w:${reference.key}`,
    drag ? { kind: "workspace", workspaceKey: reference.key, projectKey: drag.projectKey } : null,
  );
  return (
    <View ref={slotRef} style={dragging ? { opacity: 0.4 } : undefined}>
      {related.length ? (
        <RelatedWorkspaceRow
          {...shared}
          rowIndex={rowIndex}
          related={related}
          singleRoot={roots.length === 1}
          activeRootKey={activeRootKey}
          sidebar={sidebar}
        />
      ) : (
        <WorkspaceRow {...shared} view={view} />
      )}
      {!folded && rows?.map((row) => model.providers.has(row.agent.key)
        ? <ProviderRow key={row.agent.key} row={row} indent={indent} sidebar={sidebar} />
        : <WorkspaceTabRow key={row.agent.key} row={row} indent={indent} sidebar={sidebar} anchored={!model.listedRoots.has(row.agent.key)} />
      )}
    </View>
  );
}

/**
 * Row order for By relation, from the Sort setting. Name: by the agent's title, untitled agents
 * last. Created, Last prompt and Manual: by the agent's workspace in By project order, newest agent
 * first.
 */
function useRelationOrder(model: AgentRelationships): (left: AgentRef, right: AgentRef) => number {
  const look = useLook();
  const sort = look.workspaceSort;
  const manual = sort === "manual";
  const workspaces = useWorkspaces({ orderBy: compareWorkspaceTimes(sort === "lastPrompt" ? "lastPrompt" : "created") });
  // Manual: each project's workspaces take their saved order.
  const { projects: orders, projectOf } = useContext(WorkspaceOrders);
  const agents = useAgents({
    orderBy: sort === "name" ? compareAgentTitles : ["createdAt", "desc"],
  });
  return useMemo(() => {
    const keys = workspaces.map((ref) => ref.key);
    const ordered = manual ? placeManually(keys, projectOf, orders) : keys;
    const workspaceRank = new Map(ordered.map((key, index) => [key, index]));
    const agentRank = new Map(agents.map((ref, index) => [ref.key, index]));
    const rank = (ranks: ReadonlyMap<string, number>, key: string | undefined) =>
      (key === undefined ? undefined : ranks.get(key)) ?? Number.MAX_SAFE_INTEGER;
    const byWorkspace = (left: AgentRef, right: AgentRef) =>
      sort === "name" ? 0 : rank(workspaceRank, model.workspaces.get(left.key)) - rank(workspaceRank, model.workspaces.get(right.key));
    return (left, right) => byWorkspace(left, right) || rank(agentRank, left.key) - rank(agentRank, right.key);
  }, [agents, manual, model, orders, projectOf, sort, workspaces]);
}

function compareAgentTitles(left: PluginAgentSnapshot, right: PluginAgentSnapshot): number {
  if (!left.title || !right.title) return Number(!left.title) - Number(!right.title);
  return left.title.localeCompare(right.title);
}

export function RelationshipsList({
  sidebar,
  hostLabel,
}: {
  sidebar: RelationshipActions;
  hostLabel?: (hostId: string) => string;
}) {
  const { theme, layout } = sidebar.view;
  const styles = useRowStyles(theme);
  const t = useT();
  const order = useRelationOrder(sidebar.model);
  const nodes = useMemo(() => relationshipRows(sidebar.model, order), [order, sidebar.model]);
  if (!nodes.length) return <Text style={[styles.detail, { padding: 12 }]}>{t("relation.empty")}</Text>;
  const base = layout.compact ? 10 : 12;
  const step = layout.compact ? 12 : 14;
  return (
    <View style={{ paddingTop: 4, gap: RELATION_ROW_GAP }}>
      {nodes.map(({ agent, depth, last, guides }, index) => {
        // Rows come parent first, so a deeper next row is this row's first child.
        const stem = (nodes[index + 1]?.depth ?? 0) > depth;
        return sidebar.model.providers.has(agent.key) ? (
          <ProviderRow
            key={agent.key}
            row={{ agent, depth, last, guides }}
            indent={base}
            tree
            stem={stem}
            sidebar={sidebar}
          />
        ) : (
          <AgentRow
            key={agent.key}
            agent={agent}
            sidebar={sidebar}
            indent={base + Math.min(4, depth) * step}
            last={last}
            branchDepth={depth}
            guides={guides}
            treeStep={step}
            treeBase={base}
            stem={stem}
            hostLabel={hostLabel}
          />
        );
      })}
    </View>
  );
}
