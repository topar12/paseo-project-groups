import type { AgentRef, PluginSidebarViewProps } from "@getpaseo/plugin/client";
import { useCallback, useLayoutEffect, useMemo, useRef, useState, type RefObject } from "react";
import { Platform, View, type ScrollView } from "react-native";
import { sidebarGround, withAlpha } from "./colors";
import { useLook } from "./look";
import type { RelationshipFamily } from "./relationship-model";
import { slideOffset } from "./web";

type Anchor = { center: number; top: number; bottom: number };

export interface RailChildPoint {
  readonly key: string;
  readonly y: number;
}

export interface RailSegment {
  readonly parentKey: string;
  readonly parent: number;
  readonly children: readonly RailChildPoint[];
  readonly lane: number;
  readonly top: number;
  readonly bottom: number;
}

export interface RailLayout {
  readonly rails: readonly RailSegment[];
  readonly laneCount: number;
}

interface MeasurableNode {
  measureLayout?: (
    relativeTo: unknown,
    onSuccess: (x: number, y: number, width: number, height: number) => void,
    onFail?: () => void,
  ) => void;
  measureInWindow?: (callback: (x: number, y: number, width: number, height: number) => void) => void;
  getBoundingClientRect?: () => { top: number; height: number; width?: number };
  querySelector?: (selector: string) => { focus?: (options?: { preventScroll?: boolean }) => void } | null;
  focus?: (options?: { preventScroll?: boolean }) => void;
}

/**
 * Refined metro-map rail geometry.
 * - `RAIL_BASE_X = 6`, `LANE_STEP = 8`, `RAIL_RADIUS = 4` (2x pitch-to-radius ratio leaves 4px
 *   of straight horizontal run between an outer curve and the adjacent lane).
 * - `gutterExtra = laneCount * LANE_STEP` puts every vertical lane and opaque crossing bridge
 *   strictly inside the empty left gutter before the row capsule (`gutterExtra + 4`).
 * - `elbowEndX = gutterExtra + RAIL_ELBOW_INSET` (`armEnd = gutterExtra + 16`) keeps the parent
 *   halo right edge (`gutterExtra + 20.75`) safely clear of both `pinned` (`gutterExtra + 22`)
 *   and `narrow` (`gutterExtra + 30`) workspace rows.
 */
export const RAIL_BASE_X = 6;
export const LANE_STEP = 8;
export const MAX_LANES = 3;
export const RAIL_RADIUS = 4;
export const RAIL_ELBOW_INSET = 17;
/** A folded heading's arrow starts further left than a workspace, so lines to folded rows stop before it. */
export const FOLDED_ELBOW_INSET = 8;
const ACTIVE_PARENT_HALO_SIZE = 9.5;
export const RAIL_CONTENT_INSET = Math.ceil(RAIL_ELBOW_INSET - 1 + ACTIVE_PARENT_HALO_SIZE / 2) + 1;

const LANE_GAP = 6;
const EPSILON = 0.5;
const SCROLL_MARGIN = 8;
const CROSSING_HALO_PAD = 2;
const MAX_LANE_CACHE_ENTRIES = 32;
const EMPTY_LAYOUT: RailLayout = { rails: [], laneCount: 0 };

/**
 * Bounded module-level cache remembering the last measured `laneCount` per layout/family key so
 * unmounting and remounting (e.g. returning from Settings on iOS native) preserves the gutter width
 * on frame 1 without flashing back to 0.
 */
const laneCountCache = new Map<string, number>();

function rememberLaneCount(key: string, laneCount: number) {
  if (laneCountCache.has(key)) laneCountCache.delete(key);
  laneCountCache.set(key, laneCount);
  if (laneCountCache.size > MAX_LANE_CACHE_ENTRIES) {
    const oldest = laneCountCache.keys().next().value;
    if (oldest !== undefined) laneCountCache.delete(oldest);
  }
}

/** Reset cached lane counts (intended for isolated unit tests). */
export function clearLaneCountCache() {
  laneCountCache.clear();
}

function buildCacheKey(families: readonly RelationshipFamily[], layoutKey?: string): string {
  const familySig = families
    .map((family) => `${family.parent.key}:${family.children.map((child) => child.key).join(",")}`)
    .join(";");
  return `${layoutKey ?? ""}|${familySig}`;
}

/**
 * Mid-tone family palette readable on both light and dark sidebars, intentionally avoiding
 * alert red (`#E5484D`) so relationship rails are never mistaken for error indicators. Any two hues
 * are far enough apart to tell on a thin line. Neighbors contrast strongly, because a family whose
 * color is taken gets the next one.
 */
export const FAMILY_PALETTE = [
  "#3E63DD", // blue
  "#D6A100", // amber
  "#8E4EC6", // purple
  "#46A758", // green
  "#D6409F", // rose
  "#00A2C7", // cyan
  "#F76B15", // orange
] as const;

function familyColorIndex(parentKey: string): number {
  let hash = 2166136261;
  for (let index = 0; index < parentKey.length; index++) {
    hash ^= parentKey.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0) % FAMILY_PALETTE.length;
}

/** Deterministic family accent color derived from the parent agent key. */
export function familyColor(parentKey: string): string {
  return FAMILY_PALETTE[familyColorIndex(parentKey)];
}

/**
 * Colors for families shown together, by parent key. A family in `current` keeps its color for as long
 * as it is shown, whatever starts or ends around it. A new one gets its `familyColor`, or the next one
 * in the palette that is used least when another family has it. So families share a color only when
 * there were more of them than colors.
 */
export function assignFamilyColors(
  parentKeys: Iterable<string>,
  current: ReadonlyMap<string, string> = new Map(),
): Map<string, string> {
  const palette: readonly string[] = FAMILY_PALETTE;
  const assigned = new Map<string, string>();
  const counts = palette.map(() => 0);
  const assign = (key: string, index: number) => {
    counts[index]++;
    assigned.set(key, palette[index]);
  };
  const keys = new Set(parentKeys);
  for (const key of keys) {
    const color = current.get(key);
    if (color) assign(key, palette.indexOf(color));
  }
  for (const key of keys) {
    if (assigned.has(key)) continue;
    const least = Math.min(...counts);
    let index = familyColorIndex(key);
    while (counts[index] !== least) index = (index + 1) % palette.length;
    assign(key, index);
  }
  return assigned;
}

type FrameHandle = { kind: "raf"; id: number } | { kind: "timer"; id: ReturnType<typeof setTimeout> };

function scheduleFrame(callback: () => void): FrameHandle {
  if (typeof requestAnimationFrame === "function") {
    return { kind: "raf", id: requestAnimationFrame(callback) };
  }
  return { kind: "timer", id: setTimeout(callback, 0) };
}

function cancelFrame(handle: FrameHandle) {
  if (handle.kind === "raf" && typeof cancelAnimationFrame === "function") {
    cancelAnimationFrame(handle.id);
  } else if (handle.kind === "timer") {
    clearTimeout(handle.id);
  }
}

export function isRectHidden(rect: { width?: number; height: number } | null | undefined): boolean {
  return !rect || rect.height <= 0 || (typeof rect.width === "number" && rect.width <= 0);
}

function measureInWindowOf(node: MeasurableNode): Promise<{ y: number; width: number; height: number } | null> {
  if (typeof node.measureInWindow !== "function") return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      node.measureInWindow!((_x, y, width, height) => resolve({ y, width, height }));
    } catch {
      resolve(null);
    }
  });
}

function supportsSyncRect(
  node: MeasurableNode | null | undefined,
): node is MeasurableNode & { getBoundingClientRect: () => { top: number; height: number; width?: number } } {
  return typeof node?.getBoundingClientRect === "function";
}

type SyncRect = { top: number; height: number; width?: number };

function readSyncRect(
  node: MeasurableNode & { getBoundingClientRect: () => SyncRect },
): SyncRect | null {
  try {
    const rect = node.getBoundingClientRect();
    // A line goes straight to where a sliding row will be.
    const offset = slideOffset(node);
    return offset && rect ? { top: rect.top - offset, height: rect.height, width: rect.width } : rect ?? null;
  } catch {
    return null;
  }
}

function anchorFromRects(childRect: SyncRect | null, hostRect: SyncRect | null): Anchor | null {
  if (isRectHidden(childRect) || isRectHidden(hostRect) || !childRect || !hostRect) return null;
  const top = childRect.top - hostRect.top;
  return { center: top + childRect.height / 2, top, bottom: top + childRect.height };
}

function measureRelativeSync(node: MeasurableNode, container: MeasurableNode): Anchor | null {
  if (!supportsSyncRect(node) || !supportsSyncRect(container)) return null;
  return anchorFromRects(readSyncRect(node), readSyncRect(container));
}

/**
 * Measure a row anchor relative to the scroll content container. Prefers `measureLayout`, then
 * falls back to `measureInWindow` deltas (native & web) and DOM rects (web) so measurement stays
 * reliable across React Native Paper/Fabric and react-native-web.
 */
async function measureRelative(node: MeasurableNode, container: MeasurableNode): Promise<Anchor | null> {
  if (typeof node.measureLayout === "function") {
    const layout = await new Promise<Anchor | null>((resolve) => {
      try {
        node.measureLayout!(
          container,
          (_x, y, _width, height) => {
            resolve(height > 0 ? { center: y + height / 2, top: y, bottom: y + height } : null);
          },
          () => resolve(null),
        );
      } catch {
        resolve(null);
      }
    });
    if (layout) return layout;
  }

  if (typeof node.measureInWindow === "function" && typeof container.measureInWindow === "function") {
    const [childRect, hostRect] = await Promise.all([measureInWindowOf(node), measureInWindowOf(container)]);
    if (childRect && hostRect && !isRectHidden(childRect) && !isRectHidden(hostRect)) {
      const top = childRect.y - hostRect.y;
      return { center: top + childRect.height / 2, top, bottom: top + childRect.height };
    }
  }

  return measureRelativeSync(node, container);
}

type Span = { top: number; bottom: number };

function overlapsSpan(a: Span, b: Span): boolean {
  return !(a.bottom + LANE_GAP < b.top || a.top > b.bottom + LANE_GAP);
}

function overlapAmount(a: Span, b: Span): number {
  const start = Math.max(a.top, b.top);
  const end = Math.min(a.bottom, b.bottom);
  return Math.max(0, end - start + LANE_GAP);
}

/**
 * Assign vertical lanes (capped at MAX_LANES to protect narrow mobile widths).
 * Places longer/enclosing spans on outer (smaller/left) lanes and shorter/nested spans on inner
 * (larger/right) lanes while reusing lanes whenever vertical intervals do not conflict, which
 * eliminates crossings for nested families and minimizes unavoidable bridge crossings.
 */
export function assignLanes(
  candidates: readonly {
    parentKey: string;
    parent: number;
    children: readonly RailChildPoint[];
    top: number;
    bottom: number;
  }[],
): RailLayout {
  if (!candidates.length) return EMPTY_LAYOUT;
  const sorted = [...candidates].sort(
    (a, b) =>
      (b.bottom - b.top) - (a.bottom - a.top) ||
      a.top - b.top ||
      a.parentKey.localeCompare(b.parentKey),
  );
  const laneSpans: Span[][] = [];
  const rails: RailSegment[] = [];
  for (const item of sorted) {
    const span: Span = { top: item.top, bottom: item.bottom };
    let lane = laneSpans.findIndex((existing) => existing.every((other) => !overlapsSpan(span, other)));
    if (lane === -1) {
      if (laneSpans.length < MAX_LANES) {
        lane = laneSpans.length;
        laneSpans.push([span]);
      } else {
        lane = 0;
        let bestOverlap = Infinity;
        for (let index = 0; index < laneSpans.length; index++) {
          const total = laneSpans[index].reduce((sum, other) => sum + overlapAmount(span, other), 0);
          if (total < bestOverlap) {
            bestOverlap = total;
            lane = index;
          }
        }
        laneSpans[lane].push(span);
      }
    } else {
      laneSpans[lane].push(span);
    }
    rails.push({
      parentKey: item.parentKey,
      parent: item.parent,
      children: item.children,
      lane,
      top: item.top,
      bottom: item.bottom,
    });
  }
  return { rails, laneCount: laneSpans.length };
}

function sameLayout(left: RailLayout, right: RailLayout): boolean {
  if (left === right) return true;
  if (left.laneCount !== right.laneCount || left.rails.length !== right.rails.length) return false;
  for (let i = 0; i < left.rails.length; i++) {
    const a = left.rails[i];
    const b = right.rails[i];
    if (
      a.parentKey !== b.parentKey ||
      a.lane !== b.lane ||
      Math.abs(a.parent - b.parent) >= EPSILON ||
      a.children.length !== b.children.length
    ) {
      return false;
    }
    for (let j = 0; j < a.children.length; j++) {
      if (a.children[j].key !== b.children[j].key || Math.abs(a.children[j].y - b.children[j].y) >= EPSILON) {
        return false;
      }
    }
  }
  return true;
}

function focusAnchorOnWeb(node: MeasurableNode) {
  if (Platform.OS !== "web") return;
  const focusable = node.querySelector?.("[data-pg-nav]") ?? node;
  focusable.focus?.({ preventScroll: true });
}

/**
 * Compute the minimal scroll offset to bring `point` into `[scrollY, scrollY + viewportHeight]`,
 * or `null` when it is already visible inside the viewport.
 */
function minimalScrollTarget(point: Anchor, scrollY: number, viewportHeight: number, wasCollapsed: boolean): number | null {
  if (viewportHeight > 0) {
    if (point.top >= scrollY && point.bottom <= scrollY + viewportHeight) return null;
    if (point.top < scrollY) return Math.max(0, point.top - SCROLL_MARGIN);
    return Math.max(0, point.bottom - viewportHeight + SCROLL_MARGIN);
  }
  return wasCollapsed ? Math.max(0, point.top - SCROLL_MARGIN) : null;
}

/**
 * Build the complete rail layout from active families and their measured anchors. Shared by both
 * synchronous DOM measurement and asynchronous native measurement so both produce identical output.
 */
export function buildRailLayout(
  activeFamilies: readonly RelationshipFamily[],
  byKey: ReadonlyMap<string, Anchor>,
): RailLayout {
  const candidates: {
    parentKey: string;
    parent: number;
    children: readonly RailChildPoint[];
    top: number;
    bottom: number;
  }[] = [];
  for (const family of activeFamilies) {
    const parentAnchor = byKey.get(family.parent.key);
    if (!parentAnchor) continue;
    const children = family.children.flatMap((child) => {
      const point = byKey.get(child.key);
      return point ? [{ key: child.key, y: point.center }] : [];
    });
    if (!children.length) continue;
    const ys = children.map((child) => child.y);
    candidates.push({
      parentKey: family.parent.key,
      parent: parentAnchor.center,
      children,
      top: Math.min(parentAnchor.center, ...ys),
      bottom: Math.max(parentAnchor.center, ...ys),
    });
  }
  return assignLanes(candidates);
}

export interface RelationshipRailOptions {
  /** Key capturing fold state, layout order, and row-height appearance settings for sync re-measure and cache isolation. */
  layoutKey?: string;
  /** Synchronous check for whether at least one cross-workspace family has its parent and a child currently visible. */
  hasVisibleFamily?: boolean;
}

type RailState = { layout: RailLayout; measured: boolean };
const INITIAL_RAIL_STATE: RailState = { layout: EMPTY_LAYOUT, measured: false };

export function useRelationshipRail(
  families: readonly RelationshipFamily[],
  content: RefObject<View | null>,
  scroll: RefObject<ScrollView | null>,
  options?: RelationshipRailOptions,
) {
  const layoutKey = options?.layoutKey;
  const hasVisibleFamily = options?.hasVisibleFamily;
  const cacheKey = buildCacheKey(families, layoutKey);
  const nodes = useRef(new Map<string, View>());
  const focusTarget = useRef<{ key: string; focus: boolean; wasCollapsed: boolean; id: number } | null>(null);
  const frame = useRef<FrameHandle | null>(null);
  const request = useRef(0);
  const revealId = useRef(0);
  const mounted = useRef(true);
  const scrollYRef = useRef(0);
  const viewportHeightRef = useRef(0);
  const contentHiddenRef = useRef(false);
  const familiesRef = useRef<readonly RelationshipFamily[]>(families);
  familiesRef.current = families;
  const cacheKeyRef = useRef(cacheKey);
  cacheKeyRef.current = cacheKey;
  const hasVisibleFamilyRef = useRef<boolean | undefined>(hasVisibleFamily);
  hasVisibleFamilyRef.current = hasVisibleFamily;
  const trackedKeysRef = useRef<Set<string>>(new Set());
  const stateRef = useRef<RailState>(INITIAL_RAIL_STATE);
  const [state, setState] = useState<RailState>(INITIAL_RAIL_STATE);

  const tracked = new Set<string>();
  for (const family of families) {
    tracked.add(family.parent.key);
    for (const child of family.children) tracked.add(child.key);
  }
  trackedKeysRef.current = tracked;

  const cachedLaneCount = families.length ? laneCountCache.get(cacheKey) : undefined;
  const effectiveLaneCount = !families.length
    ? 0
    : state.measured
      ? state.layout.laneCount
      : cachedLaneCount !== undefined
        ? cachedLaneCount
        : options?.hasVisibleFamily
          ? 1
          : 0;
  const effectiveLaneCountRef = useRef(effectiveLaneCount);
  effectiveLaneCountRef.current = effectiveLaneCount;

  const commitLayout = useCallback((next: RailLayout, measuredCacheKey: string, hasFamilies: boolean) => {
    if (hasFamilies) {
      rememberLaneCount(measuredCacheKey, next.laneCount);
    }
    const prev = stateRef.current;
    if (sameLayout(prev.layout, next)) {
      if (prev.measured || effectiveLaneCountRef.current === next.laneCount) return;
    }
    const updated: RailState = { layout: next, measured: true };
    stateRef.current = updated;
    setState(updated);
  }, []);

  const measure = useCallback((agent: AgentRef | string): Promise<Anchor | null> => {
    const key = typeof agent === "string" ? agent : agent.key;
    const node = nodes.current.get(key) as MeasurableNode | undefined;
    const container = content.current as MeasurableNode | null;
    if (!node || !container) return Promise.resolve(null);
    return measureRelative(node, container);
  }, [content]);

  const measureSyncNow = useCallback((): boolean => {
    if (Platform.OS !== "web") return false;
    const container = content.current as MeasurableNode | null;
    if (!supportsSyncRect(container)) return false;

    const activeFamilies = familiesRef.current;
    const activeCacheKey = cacheKeyRef.current;

    if (!activeFamilies.length) {
      if (!focusTarget.current) {
        if (frame.current !== null) {
          cancelFrame(frame.current);
          frame.current = null;
        }
        request.current++;
      }
      commitLayout(EMPTY_LAYOUT, activeCacheKey, false);
      return !focusTarget.current;
    }

    const hostRect = readSyncRect(container);
    if (isRectHidden(hostRect)) {
      contentHiddenRef.current = true;
      if (!focusTarget.current) {
        if (frame.current !== null) {
          cancelFrame(frame.current);
          frame.current = null;
        }
        request.current++;
      }
      return true;
    }
    contentHiddenRef.current = false;

    const keys = new Set<string>();
    for (const family of activeFamilies) {
      keys.add(family.parent.key);
      for (const child of family.children) keys.add(child.key);
    }

    const registered: [string, MeasurableNode & { getBoundingClientRect: () => SyncRect }][] = [];
    for (const key of keys) {
      const node = nodes.current.get(key) as MeasurableNode | undefined;
      if (!node) continue;
      if (!supportsSyncRect(node)) return false;
      registered.push([key, node]);
    }
    if (!registered.length && hasVisibleFamilyRef.current !== false) return false;

    // Reuse the single `hostRect` read above and deduplicate shared multi-root DOM nodes so
    // a batch of N anchors reads `container.getBoundingClientRect()` exactly once.
    const byNode = new Map<MeasurableNode, Anchor | null>();
    const byKey = new Map<string, Anchor>();
    for (const [key, node] of registered) {
      let anchor = byNode.get(node);
      if (anchor === undefined) {
        anchor = anchorFromRects(readSyncRect(node), hostRect);
        byNode.set(node, anchor);
      }
      if (anchor) byKey.set(key, anchor);
    }

    const next = buildRailLayout(activeFamilies, byKey);
    if (!focusTarget.current) {
      if (frame.current !== null) {
        cancelFrame(frame.current);
        frame.current = null;
      }
      request.current++;
    }
    commitLayout(next, activeCacheKey, true);
    return !focusTarget.current;
  }, [commitLayout, content]);

  const refresh = useCallback(() => {
    if (frame.current !== null) cancelFrame(frame.current);
    const revision = ++request.current;
    frame.current = scheduleFrame(() => {
      frame.current = null;
      if (!mounted.current) return;
      const target = focusTarget.current;
      if (target) {
        void measure(target.key).then((point) => {
          if (!mounted.current || !point || focusTarget.current?.id !== target.id) return;
          focusTarget.current = null;
          const nextY = minimalScrollTarget(point, scrollYRef.current, viewportHeightRef.current, target.wasCollapsed);
          if (nextY !== null) {
            scroll.current?.scrollTo({ y: nextY, animated: false });
          }
          if (target.focus) {
            const node = nodes.current.get(target.key) as MeasurableNode | undefined;
            if (node) focusAnchorOnWeb(node);
          }
        });
      }
      const activeFamilies = familiesRef.current;
      const activeCacheKey = cacheKeyRef.current;
      if (!activeFamilies.length) {
        commitLayout(EMPTY_LAYOUT, activeCacheKey, false);
        return;
      }
      const container = content.current as MeasurableNode | null;
      if (!container) return;
      if (supportsSyncRect(container)) {
        if (isRectHidden(readSyncRect(container))) {
          contentHiddenRef.current = true;
          return;
        }
        contentHiddenRef.current = false;
      } else if (contentHiddenRef.current) {
        return;
      }
      // Measure every distinct referenced row node once per batched frame (deduplicating
      // multi-root workspaces where several agent keys share the same View node).
      const keys = new Set<string>();
      for (const family of activeFamilies) {
        keys.add(family.parent.key);
        for (const child of family.children) keys.add(child.key);
      }
      const uniqueNodes: MeasurableNode[] = [];
      const nodeToIndex = new Map<MeasurableNode, number>();
      const keyToIndex: [string, number][] = [];
      for (const key of keys) {
        const node = nodes.current.get(key) as MeasurableNode | undefined;
        if (!node) continue;
        let idx = nodeToIndex.get(node);
        if (idx === undefined) {
          idx = uniqueNodes.length;
          nodeToIndex.set(node, idx);
          uniqueNodes.push(node);
        }
        keyToIndex.push([key, idx]);
      }
      const hostWindowPromise =
        typeof container.measureInWindow === "function" ? measureInWindowOf(container) : Promise.resolve(null);
      void Promise.all([
        hostWindowPromise,
        ...uniqueNodes.map((node) => measureRelative(node, container)),
      ]).then(([hostWindowRect, ...anchors]) => {
        if (!mounted.current || request.current !== revision || contentHiddenRef.current) return;
        const currentContainer = content.current as MeasurableNode | null;
        if (!currentContainer) return;
        if (supportsSyncRect(currentContainer) && isRectHidden(readSyncRect(currentContainer))) {
          contentHiddenRef.current = true;
          return;
        }
        if (hostWindowRect && isRectHidden(hostWindowRect)) return;
        const byKey = new Map<string, Anchor>();
        for (const [key, idx] of keyToIndex) {
          const anchor = anchors[idx];
          if (anchor) byKey.set(key, anchor);
        }
        commitLayout(buildRailLayout(activeFamilies, byKey), activeCacheKey, true);
      });
    });
  }, [commitLayout, content, measure, scroll]);

  useLayoutEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      request.current++;
      if (frame.current !== null) cancelFrame(frame.current);
      frame.current = null;
    };
  }, []);

  useLayoutEffect(() => {
    if (!measureSyncNow()) refresh();
  }, [families, hasVisibleFamily, layoutKey, measureSyncNow, refresh]);

  const register = useCallback((key: string, node: View | null) => {
    const prev = nodes.current.get(key);
    if (prev === (node ?? undefined)) return;
    if (node) nodes.current.set(key, node);
    else nodes.current.delete(key);
    const relevant = focusTarget.current?.key === key || trackedKeysRef.current.has(key);
    if (relevant && (node !== null || prev !== undefined)) refresh();
  }, [refresh]);

  const revealAgent = useCallback((key: string, options?: { focus?: boolean; wasCollapsed?: boolean }) => {
    focusTarget.current = {
      key,
      focus: options?.focus ?? false,
      wasCollapsed: options?.wasCollapsed ?? false,
      id: ++revealId.current,
    };
    refresh();
  }, [refresh]);

  const onScroll = useCallback((y: number) => {
    scrollYRef.current = y;
  }, []);

  const onViewportHeight = useCallback((height: number) => {
    viewportHeightRef.current = height;
  }, []);

  const refreshSync = useCallback(() => {
    if (!measureSyncNow()) refresh();
  }, [measureSyncNow, refresh]);

  const onContentLayout = useCallback((width: number, height: number) => {
    if (width <= 0 || height <= 0) {
      contentHiddenRef.current = true;
      if (!focusTarget.current) {
        if (frame.current !== null) {
          cancelFrame(frame.current);
          frame.current = null;
        }
        request.current++;
      }
      return;
    }
    contentHiddenRef.current = false;
    refreshSync();
  }, [refreshSync]);

  const gutterExtra = effectiveLaneCount > 0 ? effectiveLaneCount * LANE_STEP : 0;

  return {
    register,
    refresh,
    refreshSync,
    revealAgent,
    onScroll,
    onViewportHeight,
    onContentLayout,
    rails: families.length ? state.layout.rails : EMPTY_LAYOUT.rails,
    laneCount: effectiveLaneCount,
    gutterExtra,
  };
}

type RailTone = "default" | "active" | "dimmed";

function railStyleTokens(baseHex: string, tone: RailTone) {
  if (tone === "active") {
    return {
      lineColor: baseHex,
      parentDotColor: baseHex,
      parentHaloColor: withAlpha(baseHex, 0.22),
      parentDotSize: 6.5,
      parentHaloSize: ACTIVE_PARENT_HALO_SIZE,
      childDotColor: baseHex,
      childDotSize: 4.5,
    };
  }
  if (tone === "dimmed") {
    return {
      lineColor: withAlpha(baseHex, 0.68),
      parentDotColor: withAlpha(baseHex, 0.76),
      parentHaloColor: withAlpha(baseHex, 0.1),
      parentDotSize: 5.5,
      parentHaloSize: 8.5,
      childDotColor: withAlpha(baseHex, 0.72),
      childDotSize: 3.5,
    };
  }
  return {
    lineColor: withAlpha(baseHex, 0.9),
    parentDotColor: withAlpha(baseHex, 0.96),
    parentHaloColor: withAlpha(baseHex, 0.16),
    parentDotSize: 6,
    parentHaloSize: 9,
    childDotColor: withAlpha(baseHex, 0.92),
    childDotSize: 4,
  };
}

type CrossingBox = { key: string; x: number; y: number; width: number; height: number };

interface RailRenderPlan {
  readonly rail: RailSegment;
  readonly tone: RailTone;
  readonly stroke: number;
  readonly horizontalCrossings: readonly CrossingBox[];
  readonly verticalCrossings: readonly CrossingBox[];
}

function RailItem({
  stroke,
  rail,
  tone,
  horizontalCrossings,
  verticalCrossings,
  gutter,
  foldedEnds,
  baseHex,
  theme,
}: {
  rail: RailSegment;
  stroke: number;
  tone: RailTone;
  horizontalCrossings: readonly CrossingBox[];
  verticalCrossings: readonly CrossingBox[];
  gutter: number;
  foldedEnds?: ReadonlySet<string>;
  baseHex: string;
  theme: PluginSidebarViewProps["theme"];
}) {
  const x = RAIL_BASE_X + rail.lane * LANE_STEP;
  const armEndOf = (agentKey: string) =>
    gutter + (foldedEnds?.has(agentKey) ? FOLDED_ELBOW_INSET : RAIL_ELBOW_INSET) - 1;
  const parentEnd = armEndOf(rail.parentKey);
  const {
    lineColor,
    parentDotColor,
    parentHaloColor,
    parentDotSize,
    parentHaloSize,
    childDotColor,
    childDotSize,
  } = railStyleTokens(baseHex, tone);
  const surface = sidebarGround(theme);
  const { parent, children, top, bottom } = rail;
  const span = bottom - top;
  const radius = Math.min(RAIL_RADIUS, Math.max(0, span / 2));

  // All arms (parent guide arm + child branch arms) share identical seam-free geometry.
  const arms = [
    { key: `parent:${rail.parentKey}`, y: parent, stopX: parentEnd - parentDotSize / 2 },
    ...children.map((child) => ({
      key: `child:${child.key}`, y: child.y, stopX: armEndOf(child.key) - childDotSize / 2,
    })),
  ];

  // Vertical trunk strictly spans between the top and bottom corner curves with 0px overlap.
  const trunkTop = top + radius;
  const trunkBottom = bottom - radius;
  const trunkHeight = Math.max(0, trunkBottom - trunkTop);

  return (
    <>
      {verticalCrossings.map((bridge) => (
        <View
          key={bridge.key}
          testID="rail-bridge-halo"
          style={{
            position: "absolute",
            left: bridge.x,
            top: bridge.y,
            width: bridge.width,
            height: bridge.height,
            backgroundColor: surface,
          }}
        />
      ))}

      {trunkHeight > 0 ? (
        <View
          style={{
            position: "absolute",
            left: x,
            top: trunkTop,
            height: trunkHeight,
            width: stroke,
            backgroundColor: lineColor,
          }}
        />
      ) : null}

      {horizontalCrossings.map((bridge) => (
        <View
          key={bridge.key}
          testID="rail-bridge-halo"
          style={{
            position: "absolute",
            left: bridge.x,
            top: bridge.y,
            width: bridge.width,
            height: bridge.height,
            backgroundColor: surface,
          }}
        />
      ))}

      {arms.map((arm) => {
        // Both parent and child arms stop flush at the left rim of their solid dots so translucent
        // colors never double-stack and soft halos stay clean on selected/highlighted rows.
        const { stopX } = arm;
        const isTop = span > EPSILON && Math.abs(arm.y - top) < EPSILON;
        const isBottom = span > EPSILON && Math.abs(arm.y - bottom) < EPSILON;

        if (isTop) {
          return (
            <View
              key={arm.key}
              style={{
                position: "absolute",
                left: x,
                top: arm.y - stroke / 2,
                width: Math.max(radius + stroke, stopX - x),
                height: radius + stroke / 2,
                borderLeftWidth: stroke,
                borderTopWidth: stroke,
                borderRightWidth: 0,
                borderBottomWidth: 0,
                borderTopLeftRadius: radius,
                borderColor: lineColor,
              }}
            />
          );
        }

        if (isBottom) {
          return (
            <View
              key={arm.key}
              style={{
                position: "absolute",
                left: x,
                top: arm.y - radius,
                width: Math.max(radius + stroke, stopX - x),
                height: radius + stroke / 2,
                borderLeftWidth: stroke,
                borderBottomWidth: stroke,
                borderRightWidth: 0,
                borderTopWidth: 0,
                borderBottomLeftRadius: radius,
                borderColor: lineColor,
              }}
            />
          );
        }

        const startX = span > EPSILON ? x + stroke : x;
        return (
          <View
            key={arm.key}
            style={{
              position: "absolute",
              left: startX,
              top: arm.y - stroke / 2,
              width: Math.max(0, stopX - startX),
              height: stroke,
              backgroundColor: lineColor,
            }}
          />
        );
      })}

      {/* Parent origin node: soft translucent family-color glow ring around a solid core dot. */}
      <View
        testID="rail-parent-halo"
        style={{
          position: "absolute",
          left: parentEnd - parentHaloSize / 2,
          top: parent - parentHaloSize / 2,
          width: parentHaloSize,
          height: parentHaloSize,
          borderRadius: parentHaloSize / 2,
          backgroundColor: parentHaloColor,
        }}
      />
      <View
        testID="rail-parent-node"
        style={{
          position: "absolute",
          left: parentEnd - parentDotSize / 2,
          top: parent - parentDotSize / 2,
          width: parentDotSize,
          height: parentDotSize,
          borderRadius: parentDotSize / 2,
          backgroundColor: parentDotColor,
        }}
      />

      {/* Child terminal dots: smaller solid dots finishing each child arm cleanly. */}
      {children.map((child) => (
        <View
          key={`dot:${child.key}`}
          testID="rail-child-node"
          style={{
            position: "absolute",
            left: armEndOf(child.key) - childDotSize / 2,
            top: child.y - childDotSize / 2,
            width: childDotSize,
            height: childDotSize,
            borderRadius: childDotSize / 2,
            backgroundColor: childDotColor,
          }}
        />
      ))}
    </>
  );
}

const NO_PARENTS: ReadonlySet<string> = new Set();

export function RelationshipRail({
  rails,
  laneCount = 1,
  activeParentKeys = NO_PARENTS,
  foldedEnds,
  familyColors,
  theme,
}: {
  rails: readonly RailSegment[];
  laneCount?: number;
  /** Parents of the highlighted families. */
  activeParentKeys?: ReadonlySet<string>;
  /** Agents whose line ends at a folded row. */
  foldedEnds?: ReadonlySet<string>;
  /** Colors by parent key, shared with the badges. Without them the rails here get their own. */
  familyColors?: ReadonlyMap<string, string>;
  theme: PluginSidebarViewProps["theme"];
}) {
  const { relationWidth, relationColor } = useLook();
  const resolvedColors = useMemo(
    () => familyColors ?? assignFamilyColors(rails.map((rail) => rail.parentKey)),
    [familyColors, rails],
  );
  // Share the widths between strokes and bridge cutouts, even for thin lines.
  const dimmedWidth = Math.max(1, relationWidth - 0.5);
  // Memoize ordering and crossing bridge topology so theme/parent re-renders avoid O(R^2) scans.
  const plan = useMemo<readonly RailRenderPlan[]>(() => {
    if (!rails.length) return [];
    // Draw inner (larger lane) rails first so outer arms bridge cleanly over inner trunks, and
    // always draw the active/hovered families last on top.
    const isActive = (item: RailSegment) => activeParentKeys.has(item.parentKey);
    const ordered = [...rails].sort(
      (a, b) =>
        Number(isActive(a)) - Number(isActive(b)) || b.lane - a.lane || a.parentKey.localeCompare(b.parentKey),
    );
    // A highlighted family can be without a line, when one folded row hides all of it. Then no line dims.
    const anyActive = rails.some(isActive);

    return ordered.map((rail) => {
      const tone: RailTone =
        !anyActive ? "default" : isActive(rail) ? "active" : "dimmed";
      const stroke = tone === "dimmed" ? dimmedWidth : relationWidth;
      const x = RAIL_BASE_X + rail.lane * LANE_STEP;
      const arms = [
        { key: `parent:${rail.parentKey}`, y: rail.parent },
        ...rail.children.map((child) => ({ key: `child:${child.key}`, y: child.y })),
      ];

      // Horizontal bridge halos: only for strict interior crossings so 3-level chains (A -> B -> C)
      // sharing a relay row never erase the other family's endpoint corner on B.
      const horizontalCrossings: CrossingBox[] = [];
      for (const arm of arms) {
        for (const other of rails) {
          if (other.parentKey === rail.parentKey || other.lane <= rail.lane) continue;
          // A highlighted inner rail rides on top of an arm that is not highlighted.
          if (tone === "dimmed" && isActive(other)) continue;
          if (arm.y > other.top + EPSILON && arm.y < other.bottom - EPSILON) {
            const otherX = RAIL_BASE_X + other.lane * LANE_STEP;
            const otherStroke = anyActive && !isActive(other) ? dimmedWidth : relationWidth;
            horizontalCrossings.push({
              key: `hbridge:${arm.key}:${other.parentKey}`,
              x: otherX - CROSSING_HALO_PAD,
              y: arm.y - stroke / 2 - CROSSING_HALO_PAD,
              width: otherStroke + CROSSING_HALO_PAD * 2,
              height: stroke + CROSSING_HALO_PAD * 2,
            });
          }
        }
      }

      // Vertical bridge halos: when THIS rail is active on an inner lane and its vertical trunk
      // strictly crosses a dimmed outer rail's horizontal arm, paint a crisp vertical gap.
      const verticalCrossings: CrossingBox[] = [];
      if (tone === "active") {
        for (const other of rails) {
          if (isActive(other) || other.lane >= rail.lane) continue;
          const otherArmYs = [other.parent, ...other.children.map((child) => child.y)];
          for (const armY of otherArmYs) {
            if (armY > rail.top + EPSILON && armY < rail.bottom - EPSILON) {
              verticalCrossings.push({
                key: `vbridge:${other.parentKey}:${armY}`,
                x: x - CROSSING_HALO_PAD,
                y: armY - dimmedWidth / 2 - CROSSING_HALO_PAD,
                width: stroke + CROSSING_HALO_PAD * 2,
                height: dimmedWidth + CROSSING_HALO_PAD * 2,
              });
            }
          }
        }
      }

      return { rail, tone, stroke, horizontalCrossings, verticalCrossings };
    });
  }, [rails, activeParentKeys, relationWidth, dimmedWidth]);

  if (!plan.length) return null;
  const extra = laneCount * LANE_STEP;
  const elbowEndX = extra + RAIL_ELBOW_INSET;

  return (
    <View
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={{ position: "absolute", top: 0, left: 0, bottom: 0, width: elbowEndX + 5 }}
    >
      {plan.map(({ rail, tone, stroke, horizontalCrossings, verticalCrossings }) => (
        <RailItem
          key={rail.parentKey}
          rail={rail}
          tone={tone}
          stroke={stroke}
          horizontalCrossings={horizontalCrossings}
          verticalCrossings={verticalCrossings}
          gutter={extra}
          foldedEnds={foldedEnds}
          baseHex={relationColor ?? resolvedColors.get(rail.parentKey) ?? familyColor(rail.parentKey)}
          theme={theme}
        />
      ))}
    </View>
  );
}
