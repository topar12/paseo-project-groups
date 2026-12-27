import { Platform, type ViewProps } from "react-native";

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
  matches(selector: string): boolean;
  closest(selector: string): unknown;
  contains(other: FocusTarget | null): boolean;
  ownerDocument: { activeElement: FocusTarget | null };
}

interface RowFocusEvent {
  target: FocusTarget;
  currentTarget: FocusTarget;
  relatedTarget: FocusTarget | null;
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
      onChange(target.matches(":focus-visible") ? "seen" : "held");
    },
    onBlur: (event) => {
      const { target, currentTarget, relatedTarget } = event as unknown as RowFocusEvent;
      // When the whole window loses focus nothing takes over, and the page returns to this element.
      const next = relatedTarget ?? target.ownerDocument.activeElement;
      if (currentTarget.contains(next)) return;
      onChange(next?.closest('[aria-modal="true"]') ? "held" : null);
    },
  };
}

interface MenuEvent {
  nativeEvent: { pointerType?: string };
  preventDefault(): void;
  stopPropagation(): void;
}

/**
 * Opens a row's menu with the right mouse button, or with the menu key while the row has focus.
 * Spread on the View around the row. A long press in a phone's browser asks for a menu as well, but
 * on a row that starts a drag.
 */
export function rowMenuProps(open: () => void): object {
  if (Platform.OS !== "web") return {};
  return {
    onContextMenu: (event: MenuEvent) => {
      if (event.nativeEvent.pointerType === "touch") return;
      event.preventDefault();
      event.stopPropagation();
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
      const items = Array.from(root.querySelectorAll("[data-pg-nav]")).filter((item) => item.getClientRects().length);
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
  const { window, document } = globalThis as { window?: SidebarElement; document?: PageDocument };
  const layer = document?.createElement("div");
  if (layer?.showPopover) {
    layer.style.display = "none";
    layer.setAttribute("popover", "manual");
    document?.body.appendChild(layer);
    layer.showPopover();
  }
  const onKey = (event: SidebarKeyEvent) => {
    if (event.key !== "Escape") return;
    event.preventDefault();
    event.stopPropagation();
    action();
  };
  window?.addEventListener("keydown", onKey, true);
  return () => {
    window?.removeEventListener("keydown", onKey, true);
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
