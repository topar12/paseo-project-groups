import { Platform, type ViewProps } from "react-native";

const TOUCH_OS = Platform.OS === "ios" || Platform.OS === "android";

/** A Web Animations keyframe: a CSS transform, with optional offset and easing to the next one. */
export interface TransformKeyframe {
  transform: string;
  offset?: number;
  easing?: string;
}

interface AnimatableView {
  animate(
    keyframes: TransformKeyframe[],
    options: { duration: number; iterations: number },
  ): { startTime: number | null; cancel(): void };
}

/**
 * Loops a transform on a web view with the browser's own animations, so no JS frame loop runs.
 * Every view is anchored to the document timeline, so views mounted later move in step.
 */
export function animateOnWeb(
  view: unknown,
  keyframes: TransformKeyframe[],
  duration: number,
): (() => void) | undefined {
  if (Platform.OS !== "web") return;
  const element = view as Partial<AnimatableView> | null;
  if (typeof element?.animate !== "function") return;

  const animation = element.animate(keyframes, { duration, iterations: Infinity });
  animation.startTime = 0;
  return () => animation.cancel();
}

interface SlidingElement {
  style: { zIndex: string; backgroundColor: string };
  parentElement: SlidingElement | null;
  contains(other: unknown): boolean;
  getBoundingClientRect(): { top: number; height: number };
  animate(
    keyframes: TransformKeyframe[],
    options: { duration: number; easing: string },
  ): { effect: { getComputedTiming(): { progress: number | null } } | null; onfinish: (() => void) | null; cancel(): void };
}

/** The views that `slideOnWeb` is moving: how far each still has to go, and how to stop it. */
const slides = new Map<SlidingElement, { raised: boolean; left(): number; end(): void }>();

/** Where a view is in the window, or null when it is not drawn or in the phone apps. */
export function topOnWeb(view: unknown): number | null {
  if (Platform.OS !== "web") return null;
  const rect = (view as Partial<SlidingElement> | null | undefined)?.getBoundingClientRect?.();
  return rect && rect.height > 0 ? rect.top : null;
}

/**
 * Slides a view from `from`, an earlier `topOnWeb`, to where it is now. With a `ground` it is above
 * everything else in `list` on its way, on that color. Does nothing when both places are out of sight.
 */
export function slideOnWeb(view: unknown, list: unknown, from: number, ground: string | null): void {
  const element = view as SlidingElement | null | undefined;
  // A view that is still sliding goes on from there, and its place is only measured right at rest.
  if (element) slides.get(element)?.end();
  const to = topOnWeb(element);
  if (!element || to === null || typeof element.animate !== "function") return;
  const { height } = element.getBoundingClientRect();
  const bottom = (globalThis as { innerHeight?: number }).innerHeight ?? Infinity;
  const inSight = (top: number) => top + height > 0 && top < bottom;
  if (!inSight(from) && !inSight(to)) return;
  // From far out of sight it would only flash by.
  const distance = Math.min(Math.max(from, -height), bottom) - to;
  if (Math.abs(distance) < 1) return;

  const animation = element.animate(
    [{ transform: `translateY(${distance}px)` }, { transform: "none" }],
    { duration: 300, easing: "cubic-bezier(0.4, 0, 0.2, 1)" },
  );
  // Every view is a layer of its own to react-native-web, so the ones around it have to rise too.
  const raised: SlidingElement[] = [];
  if (ground !== null) {
    for (let layer: SlidingElement | null = element; layer && layer !== list; layer = layer.parentElement) raised.push(layer);
    for (const layer of raised) layer.style.zIndex = "1";
    element.style.backgroundColor = ground;
  }
  const settle = () => {
    slides.delete(element);
    if (ground === null) return;
    // Rows of one project share the layers around them: those stay up for a row that is still on its way.
    const moving = [...slides].flatMap(([other, slide]) => (slide.raised ? [other] : []));
    for (const layer of raised) if (!moving.some((other) => layer.contains(other))) layer.style.zIndex = "";
    element.style.backgroundColor = "";
  };
  animation.onfinish = settle;
  slides.set(element, {
    raised: ground !== null,
    left: () => distance * (1 - (animation.effect?.getComputedTiming().progress ?? 1)),
    end() {
      animation.onfinish = null;
      animation.cancel();
      settle();
    },
  });
}

/** How far a view is from its place while it slides there, so it can be measured as if it had arrived. */
export function slideOffset(view: unknown): number {
  for (const [element, slide] of slides) if (element.contains(view)) return slide.left();
  return 0;
}

interface WorkspaceRows {
  ownerDocument: { activeElement: unknown; body: unknown };
  contains(other: unknown): boolean;
  querySelectorAll(selector: string): Iterable<{
    contains(other: unknown): boolean;
    focus(options: { preventScroll: boolean }): void;
  }>;
}

const rowsOnWeb = (view: WorkspaceRows) => [...view.querySelectorAll("[data-pg-nav]")];

/** Which row of a workspace has the focus: 0 is its own, its open tabs follow. Null for none, and in the phone apps. */
export function focusedRowOnWeb(view: unknown): number | null {
  if (Platform.OS !== "web" || !view) return null;
  const element = view as WorkspaceRows;
  const focused = element.ownerDocument?.activeElement;
  if (!focused || !element.contains(focused)) return null;
  // A button on a row counts as that row.
  return Math.max(0, rowsOnWeb(element).findIndex((row) => row.contains(focused)));
}

/** Gives the focus back to a workspace's row that was drawn anew, unless something else has it by now. */
export function focusRowOnWeb(view: unknown, row: number): void {
  const element = view as WorkspaceRows | null | undefined;
  if (Platform.OS !== "web" || !element?.ownerDocument) return;
  if (element.ownerDocument.activeElement !== element.ownerDocument.body) return;
  const rows = rowsOnWeb(element);
  (rows[row] ?? rows[0])?.focus({ preventScroll: true });
}

/** Native pressables retain their normal focus and accessibility behavior. */
export function sidebarNavProps(dataSet: Record<string, string>) {
  return Platform.OS === "web" ? { dataSet } : {};
}

/**
 * Marks the open row, or the chosen one of several buttons, for screen readers in a browser.
 * react-native-web drops `accessibilityState`, and there "selected" means nothing on a button.
 */
export function currentProps(current: boolean): object {
  return Platform.OS === "web" ? { "aria-current": current ? "true" : undefined } : {};
}

/**
 * Focus on a row or on something in it. `"seen"`: the keyboard put it there. `"held"`: a mouse click
 * did, or a dialog has taken it over and the app will give it back to the button that opened it.
 */
export type RowFocus = "seen" | "held" | null;

interface FocusTarget {
  matches?(selector: string): boolean;
  closest?(selector: string): unknown;
  contains?(other: FocusTarget | null): boolean;
  ownerDocument?: { activeElement: FocusTarget | null };
}

interface RowFocusEvent {
  target?: FocusTarget;
  currentTarget?: FocusTarget;
  relatedTarget?: FocusTarget | null;
}

/**
 * Follows focus in a row. Spread on the View around it, because a Pressable reports only its own
 * focus and not that of the buttons inside.
 */
export function rowFocusProps(onChange: (focus: RowFocus) => void): Pick<ViewProps, "onFocus" | "onBlur"> {
  if (Platform.OS !== "web") return {};
  return {
    onFocus: (event) => {
      const { target } = event as unknown as RowFocusEvent;
      onChange(target?.matches?.(":focus-visible") ? "seen" : "held");
    },
    onBlur: (event) => {
      const { target, currentTarget, relatedTarget } = event as unknown as RowFocusEvent;
      // When the whole window loses focus nothing takes over, and the page returns to this element.
      const next = relatedTarget ?? target?.ownerDocument?.activeElement ?? null;
      if (typeof currentTarget?.contains === "function" && currentTarget.contains(next)) return;
      onChange(next?.closest?.('[aria-modal="true"]') ? "held" : null);
    },
  };
}

interface MenuEvent {
  nativeEvent?: { pointerType?: string };
  preventDefault?(): void;
  stopPropagation?(): void;
}

/**
 * Opens a row's menu with the right mouse button, or with the menu key while the row has focus.
 * Spread on the View around the row. A long press in a phone's browser asks for a menu as well, but
 * on a row that starts a drag.
 */
export function rowMenuProps(open: () => void): object {
  if (TOUCH_OS) return {};
  return {
    onContextMenu: (event: MenuEvent) => {
      if (event.nativeEvent?.pointerType === "touch") return;
      event.preventDefault?.();
      event.stopPropagation?.();
      open();
    },
  };
}

interface TextElement {
  textContent: string | null;
  scrollWidth: number;
  clientWidth: number;
  scrollHeight: number;
  clientHeight: number;
  closest(selector: string): TextElement | null;
  getAttribute(name: string): string | null;
  setAttribute(name: string, value: string): void;
  removeAttribute(name: string): void;
}

/**
 * A ref that gives a view the browser's own tooltips, for what it shows only in part: the label of
 * a button that is an icon or a number, and text that is cut short. react-native-web drops the
 * `title` prop, so this sets it when the pointer gets there. One listener does it for every row.
 */
export function addTooltips(view: unknown): void {
  if (Platform.OS !== "web") return;
  const root = view as { addEventListener?(type: "pointerover", listener: (event: { target: TextElement }) => void): void } | null;
  root?.addEventListener?.("pointerover", ({ target }) => {
    const labelled = target.closest("[aria-label]");
    if (labelled && !/\p{L}/u.test(labelled.textContent ?? "")) {
      labelled.setAttribute("title", labelled.getAttribute("aria-label") ?? "");
      return;
    }
    const text = target.closest('[dir="auto"]');
    if (!text) return;
    // A font can stand a little out of its line without a line being hidden.
    const cut = text.scrollWidth > text.clientWidth + 1 || text.scrollHeight > text.clientHeight + 6;
    if (cut) text.setAttribute("title", text.textContent ?? "");
    else text.removeAttribute("title");
  });
}

interface SidebarElement {
  addEventListener(type: string, listener: (event: SidebarKeyEvent) => void, capture?: boolean): void;
  removeEventListener(type: string, listener: (event: SidebarKeyEvent) => void, capture?: boolean): void;
  closest(selector: string): SidebarElement | null;
  querySelector(selector: string): SidebarElement | null;
  querySelectorAll(selector: string): ArrayLike<SidebarElement>;
  getAttribute(name: string): string | null;
  getClientRects(): ArrayLike<unknown>;
  focus(): void;
  click(): void;
}

interface SidebarKeyEvent {
  target: { closest?: SidebarElement["closest"] } | null;
  key: string;
  keyCode?: number;
  isComposing: boolean;
  defaultPrevented: boolean;
  altKey: boolean;
  ctrlKey: boolean;
  metaKey: boolean;
  shiftKey: boolean;
  preventDefault(): void;
  stopPropagation(): void;
}

export function bindSidebarKeys(
  view: unknown,
  jump: (agent: string, direction: "parent" | "previous" | "next") => boolean,
) {
  if (Platform.OS !== "web" || !view) return;
  const root = view as SidebarElement;
  if (typeof root.addEventListener !== "function") return;
  const onKey = (event: SidebarKeyEvent) => {
    if (
      event.defaultPrevented ||
      event.isComposing ||
      event.key === "Process" ||
      event.keyCode === 229 ||
      event.altKey ||
      event.ctrlKey ||
      event.metaKey ||
      event.shiftKey
    ) {
      return;
    }
    const target = event.target;
    if (target?.closest?.('input, textarea, select, [contenteditable="true"]')) return;
    const row = target?.closest?.("[data-pg-nav]");
    if (!row) return;
    const key = event.key;
    const agent = row.getAttribute("data-pg-agent");
    let action: (() => void) | undefined;
    if (key === "ArrowUp" || key === "ArrowDown") {
      const items = Array.from(root.querySelectorAll("[data-pg-nav]"))
        .filter((item) => item.getClientRects().length && !item.closest("[inert]"));
      const next = items[items.indexOf(row) + (key === "ArrowUp" ? -1 : 1)];
      if (next) action = () => next.focus();
    } else if (key === "ArrowLeft" || key === "ArrowRight") {
      if (row.getAttribute("aria-expanded") === (key === "ArrowLeft" ? "true" : "false")) {
        action = () => row.click();
      }
    } else if (agent) {
      const direction = key.toLowerCase() === "p" ? "parent" : key === "[" ? "previous" : key === "]" ? "next" : null;
      if (direction && jump(agent, direction)) action = () => {};
    }
    if (!action) return;
    event.preventDefault();
    event.stopPropagation();
    action();
  };
  root.addEventListener("keydown", onKey);
  return () => root.removeEventListener("keydown", onKey);
}

interface PageDocument {
  body: { appendChild(element: unknown): void };
  createElement(tag: "div"): {
    style: { display: string };
    setAttribute(name: string, value: string): void;
    showPopover?(): void;
    remove(): void;
  };
}

/**
 * Runs `action` when Escape is pressed, until the returned function is called. Web only.
 *
 * In the app Escape also stops the open agent, and its listener runs before this one. It leaves the
 * key to a plugin that has an element of the Popover API open, so an empty one stays open as long.
 */
export function takeEscape(action: () => void): () => void {
  if (Platform.OS !== "web") return () => {};
  const { window, document } = globalThis as { window?: Partial<SidebarElement>; document?: Partial<PageDocument> };
  const layer = typeof document?.createElement === "function" ? document.createElement("div") : undefined;
  if (layer?.showPopover) {
    layer.style.display = "none";
    layer.setAttribute("popover", "manual");
    document?.body?.appendChild?.(layer);
    layer.showPopover();
  }
  const onKey = (event: SidebarKeyEvent) => {
    if (event.key !== "Escape") return;
    event.preventDefault();
    event.stopPropagation();
    action();
  };
  if (typeof window?.addEventListener === "function") {
    window.addEventListener("keydown", onKey, true);
  }
  return () => {
    if (typeof window?.removeEventListener === "function") {
      window.removeEventListener("keydown", onKey, true);
    }
    layer?.remove();
  };
}

/** Opens the system's folder window at `start`. Resolves to the chosen folder, or null when closed. */
export type FolderWindow = (start?: string) => Promise<string | null>;

interface DesktopApp {
  invoke?(command: "desktop_daemon_status"): Promise<{ serverId?: string | null }>;
  dialog?: {
    open?(options: { directory: true; createDirectory: true; defaultPath?: string }): Promise<unknown>;
  };
}

function desktopApp(): DesktopApp | undefined {
  return Platform.OS === "web" ? (globalThis as { paseoDesktop?: DesktopApp }).paseoDesktop : undefined;
}

/** Whether the app around the plugin can open the system's folder window. */
export const hasFolderWindow = () => typeof desktopApp()?.dialog?.open === "function";

let askedHost: Promise<string | null> | null = null;

/**
 * The host on the computer the desktop app runs on, or null when the app does not say. The app
 * starts a program for every answer, which can take seconds on a busy computer. So the answer is
 * kept, and only a missing one is asked for again.
 */
export function localHost(): Promise<string | null> {
  askedHost ??= askLocalHost()
    .catch(() => null)
    .then((host) => {
      if (!host) askedHost = null;
      return host;
    });
  return askedHost;
}

async function askLocalHost(): Promise<string | null> {
  return (await desktopApp()?.invoke?.("desktop_daemon_status"))?.serverId?.trim() || null;
}

/**
 * The folder window behind Paseo's own Browse button. It shows the folders of the computer the
 * desktop app runs on, so there is one only when `hostId` is that computer. Paseo does not offer it
 * to plugins: whenever something is not as expected, there is none.
 */
export async function findFolderWindow(hostId: string): Promise<FolderWindow | null> {
  if (!hasFolderWindow() || (await localHost()) !== hostId) return null;
  return async (start) => {
    const options = { directory: true, createDirectory: true, ...(start ? { defaultPath: start } : {}) } as const;
    const path = await desktopApp()?.dialog?.open?.(options);
    return typeof path === "string" && path ? path : null;
  };
}
