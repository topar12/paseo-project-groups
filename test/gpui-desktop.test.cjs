const assert = require("node:assert/strict");
const { test } = require("node:test");
const React = require("react");
const { act, create } = require("react-test-renderer");
const { findSvgIconProblem } = require("@getpaseo/plugin");
const { createLoader, flattenStyle, makeHarness, plain, theme } = require("./helpers/loader.cjs");

const ref = (kind, hostId, id) => ({ kind, hostId, id, key: JSON.stringify([hostId, id]) });
const api = ref("project", "host-a", "api");
const home = ref("workspace", "host-a", "home");
const other = ref("workspace", "host-a", "other");
const at = "2026-01-01T10:00:00Z";

const DESKTOP_OS = ["macos", "linux", "windows"];
const MOBILE_OS = ["ios", "android"];
const NO_DOM = { window: undefined, document: undefined };

function makeWorkspace(reference, title, overrides = {}) {
  return {
    ref: reference,
    hostId: "host-a",
    id: reference.id,
    name: title,
    title,
    project: api,
    projectId: "api",
    projectDisplayName: "Api",
    status: "attention",
    indicator: "attention",
    indicatorLabel: null,
    statusEnteredAt: null,
    pinnedAt: null,
    labels: [],
    background: false,
    branch: null,
    createdAt: at,
    lastPromptAt: at,
    parentAgent: null,
    archivingAt: null,
    diffStat: null,
    kind: "local",
    directory: `/work/${reference.id}`,
    ...overrides,
  };
}

function makeAgent(id, title, place = home, parentAgent = null, status = "idle") {
  return {
    ref: ref("agent", "host-a", id),
    hostId: "host-a",
    id,
    workspace: place,
    workspaceId: place.id,
    parentAgent,
    status,
    background: false,
    createdAt: at,
    title,
    provider: "codex",
    model: "gpt-6.3-astra",
    requiresAttention: false,
    attentionReason: null,
  };
}

function mountSidebar(t, options = {}) {
  const lead = makeAgent("lead", "Home task", home, null, "running");
  const helper = makeAgent("helper", "Helper", home, lead.ref, "running");
  const solo = makeAgent("solo", "Other task", other, null, "idle");
  const harness = makeHarness({
    locale: "en",
    projects: [{ ref: api, hostId: "host-a", displayName: "Api", rootPath: "/work/api", iconRevision: null }],
    groups: [{ id: "g1", name: "Work", projects: [api.key] }],
    workspaces: [
      makeWorkspace(home, "Home task", { labels: ["UI"], indicator: "running", status: "running" }),
      makeWorkspace(other, "Other task"),
    ],
    agents: [lead, helper, solo],
    globals: NO_DOM,
    ...options,
  });
  const renderer = harness.mount();
  t.after(() => harness.unmount());
  const { root } = renderer;
  const button = (label) => root.find((node) => node.type === "Pressable" && node.props.accessibilityLabel === label);
  const style = (node) => {
    const { style: given } = node.props;
    return flattenStyle(typeof given === "function" ? given({ pressed: false }) : given);
  };
  const rowHeight = (label) => {
    let node = button(label);
    while (style(node).minHeight === undefined) node = node.parent;
    return style(node).minHeight;
  };
  const press = async (label) => {
    await act(async () => {
      button(label).props.onPress();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  };
  const hover = (label, over = true) =>
    act(() => {
      const node = button(label);
      if (over) node.props.onHoverIn?.();
      else node.props.onHoverOut?.();
    });
  const rightClick = async (label, event) => {
    let stopped = false;
    const payload = event ?? {
      nativeEvent: {},
      preventDefault() {},
      stopPropagation() {
        stopped = true;
      },
    };
    await act(async () => {
      for (let node = button(label); node && !stopped; node = node.parent) {
        if (typeof node.type === "string" && node.props.onContextMenu) {
          node.props.onContextMenu(payload);
        }
      }
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  };
  const dialog = () => root.findAll((node) => node.props.title !== undefined && node.props.onOpenChange)[0]?.props.title;
  return { harness, renderer, root, button, style, rowHeight, press, hover, rightClick, dialog };
}

// 1. Desktop sizing, FINGER, DIALOG, canHover, and Settings preview on GPUI
test("GPUI desktop OSes report desktop FINGER/DIALOG/canHover under current and post-#15438 layout.platform", () => {
  for (const os of DESKTOP_OS) {
    const load = createLoader({ "react-native": { Platform: { OS: os } } }, NO_DOM);
    const { TOUCH_OS, FINGER, DIALOG } = load("client/look.tsx");
    const { canHover } = load("client/rows.tsx");
    assert.equal(TOUCH_OS, false, `${os}: TOUCH_OS`);
    assert.equal(FINGER, false, `${os}: FINGER`);
    assert.deepEqual(plain(DIALOG), { row: 36, buttonPadding: 8 }, `${os}: DIALOG`);
    for (const platform of ["web", os, "desktop"]) {
      assert.equal(canHover({ compact: false, platform }), true, `${os} + layout.platform=${platform}`);
      assert.equal(canHover({ compact: true, platform }), false, `${os} compact + layout.platform=${platform}`);
    }
    assert.equal(canHover({ compact: false, platform: "ios" }), false);
    assert.equal(canHover({ compact: false, platform: "android" }), false);
  }
});

test("mobile OSes and touch-only browsers keep touch FINGER, DIALOG, and canHover=false", () => {
  for (const os of MOBILE_OS) {
    const load = createLoader({ "react-native": { Platform: { OS: os } } }, NO_DOM);
    const { TOUCH_OS, FINGER, DIALOG } = load("client/look.tsx");
    const { canHover } = load("client/rows.tsx");
    assert.equal(TOUCH_OS, true, `${os}: TOUCH_OS`);
    assert.equal(FINGER, true, `${os}: FINGER`);
    assert.deepEqual(plain(DIALOG), { row: 44, buttonPadding: 14 }, `${os}: DIALOG`);
    assert.equal(canHover({ compact: false, platform: os }), false, `${os}: canHover`);
    assert.equal(canHover({ compact: false, platform: "web" }), false, `${os} w/ web platform: canHover`);
  }

  const touchWeb = createLoader(
    { "react-native": { Platform: { OS: "web" } } },
    { matchMedia: (query) => ({ matches: query === "(hover: none)" }) },
  );
  const { TOUCH_OS, FINGER, DIALOG } = touchWeb("client/look.tsx");
  const { canHover } = touchWeb("client/rows.tsx");
  assert.equal(TOUCH_OS, false);
  assert.equal(FINGER, true);
  assert.deepEqual(plain(DIALOG), { row: 44, buttonPadding: 14 });
  assert.equal(canHover({ compact: false, platform: "web" }), false);
});

for (const os of DESKTOP_OS) {
  for (const platform of ["web", os, "desktop"]) {
    test(`GPUI (${os}, layout.platform=${platform}): desktop row heights, toolbar padding, hover Archive, and dialog height`, async (t) => {
      const { root, button, style, rowHeight, hover, press } = mountSidebar(t, { os, platform });
      // Desktop pointer sizing: group 30, project 28, workspace (with meta) 28, subagent 28.
      assert.equal(rowHeight("Collapse Work"), 30);
      assert.equal(rowHeight("Collapse Api"), 28);
      assert.equal(rowHeight("Open Home task"), 28);
      assert.equal(rowHeight("Open Helper"), 28);

      // Toolbar icon padding is 6 (desktop), not 11 (touch).
      for (const label of ["New group", "Collapse all", "Display preferences"]) {
        assert.equal(style(button(label)).paddingHorizontal, 6, `${label} padding`);
      }

      // Hover-only Archive button appears on workspace hover and is hidden before hover.
      const archiveButtons = () =>
        root.findAll((node) => node.type?.name === "ActionButton" && node.props.icon === "Archive");
      assert.equal(archiveButtons().length, 0);
      hover("Open Home task", true);
      assert.ok(
        root.find((node) => node.type?.name === "ActionButton" && node.props.label === "Archive Home task"),
        "hover-only Archive button renders on GPUI desktop",
      );

      // Dialog rows use desktop 36px height.
      hover("Collapse Api", true);
      await press("Actions for Api");
      const menuRows = root.findAll((node) => node.type?.name === "MenuRow").map((node) => node.findByType("Pressable"));
      assert.ok(menuRows.length > 4);
      assert.deepEqual(
        menuRows.map((row) => style(row).minHeight),
        menuRows.map(() => 36),
      );
    });
  }
}

for (const os of MOBILE_OS) {
  test(`mobile (${os}): keeps 44px rows, 11px toolbar padding, no hover Archive, and 44px dialog rows`, async (t) => {
    const { root, button, style, rowHeight, press } = mountSidebar(t, { os, platform: os });
    assert.equal(rowHeight("Collapse Work"), 44);
    assert.equal(rowHeight("Collapse Api"), 44);
    assert.equal(rowHeight("Open Home task"), 44);
    assert.equal(rowHeight("Open Helper"), 36);
    for (const label of ["New group", "Collapse all", "Display preferences"]) {
      assert.equal(style(button(label)).paddingHorizontal, 11);
    }
    assert.equal(root.findAll((node) => node.type?.name === "ActionButton" && node.props.icon === "Archive").length, 0);

    await press("Actions for Api");
    const menuRows = root.findAll((node) => node.type?.name === "MenuRow").map((node) => node.findByType("Pressable"));
    assert.ok(menuRows.length > 4);
    assert.deepEqual(
      menuRows.map((row) => style(row).minHeight),
      menuRows.map(() => 44),
    );
  });
}

test("AppearanceSettings preview uses desktop 28px pointer rows on GPUI and 44px touch rows on mobile", (t) => {
  const previewHeights = (os, layout) => {
    const { AppearanceSettings } = createLoader(
      { "react-native": { Platform: { OS: os } } },
      NO_DOM,
    )("client/settings-screen.tsx");
    let renderer;
    act(() => {
      renderer = create(React.createElement(AppearanceSettings, { theme, layout }));
    });
    t.after(() => act(() => renderer.unmount()));
    const preview = renderer.root.findByProps({ title: "Preview" });
    return preview
      .findAll((node) => node.type === "View")
      .map((node) => flattenStyle(node.props.style))
      .filter((s) => s.paddingRight === 8)
      .map((s) => s.height ?? s.minHeight);
  };

  for (const os of DESKTOP_OS) {
    for (const platform of ["web", os, "desktop"]) {
      const heights = previewHeights(os, { compact: false, platform });
      // [group(30), project(28), firstWorkspace(28), subagent1(28), subagent2(28), secondWorkspace(28), ...]
      assert.deepEqual(heights.slice(2, 6), [28, 28, 28, 28], `${os} + ${platform}: ${heights}`);
    }
  }
  for (const os of MOBILE_OS) {
    const heights = previewHeights(os, { compact: false, platform: os });
    assert.deepEqual(heights.slice(2, 6), [44, 36, 36, 44], `${os}: ${heights}`);
  }
});

// 2. Mouse drag on GPUI without browser window
function mountDrag(t, os, globals = NO_DOM) {
  let surface;
  const load = createLoader(
    {
      "react-native": {
        Platform: { OS: os },
        PanResponder: {
          create: (config) => {
            surface = config;
            return { panHandlers: {} };
          },
        },
      },
    },
    globals,
  );
  const { useDragController } = load("client/drag.tsx");
  const at = (y, height = 30) => ({ measureInWindow: (report) => report(0, y, 200, height) });
  const viewport = { current: at(0, 600) };
  const scroll = { current: null };
  const drops = [];
  let view;
  function List() {
    view = useDragController(viewport, scroll, (subject, target) => drops.push({ subject, target }));
    return null;
  }
  let renderer;
  act(() => {
    renderer = create(React.createElement(List));
  });
  t.after(() => act(() => renderer.unmount()));
  ["a", "b"].forEach((groupId, index) =>
    view.controller.register(`g:${groupId}`, { kind: "group", groupId }, at(index * 30)),
  );
  return { getSurface: () => surface, getView: () => view, drops };
}

for (const os of DESKTOP_OS) {
  test(`GPUI (${os}) without window/document: moving >4px immediately starts mouse drag without armTouch()`, (t) => {
    const { getSurface, getView, drops } = mountDrag(t, os, NO_DOM);
    const surface = getSurface();
    const { controller } = getView();

    act(() => {
      surface.onStartShouldSetPanResponderCapture();
      controller.press({ kind: "project", key: api.key, label: "Api" });
    });
    assert.equal(surface.onMoveShouldSetPanResponderCapture(null, { dx: 2, dy: 2 }), false, "under 4px slop");
    assert.equal(surface.onMoveShouldSetPanResponderCapture(null, { dx: 6, dy: 0 }), true, "over 4px slop starts drag");
    assert.equal(controller.armTouch(), false, "mouse press ignores touch arming");

    // Full grant -> move -> release works with no browser window/document.
    act(() => {
      surface.onPanResponderGrant(null, { moveX: 100, moveY: 5 });
      surface.onPanResponderMove(null, { moveX: 100, moveY: 40 });
      surface.onPanResponderRelease();
    });
    assert.equal(drops.length, 1);
    assert.deepEqual(plain(drops[0].target), { kind: "into-group", groupId: "b" });
  });
}

for (const os of MOBILE_OS) {
  test(`mobile (${os}): drag still requires armTouch() before moving starts capture`, (t) => {
    const { getSurface, getView } = mountDrag(t, os, NO_DOM);
    const surface = getSurface();
    const { controller } = getView();

    act(() => {
      surface.onStartShouldSetPanResponderCapture();
      controller.press({ kind: "project", key: api.key, label: "Api" });
    });
    assert.equal(surface.onMoveShouldSetPanResponderCapture(null, { dx: 6, dy: 0 }), false);
    let armed;
    act(() => {
      armed = controller.armTouch();
    });
    assert.equal(armed, true);
    assert.equal(surface.onMoveShouldSetPanResponderCapture(null, { dx: 6, dy: 0 }), true);
  });
}

test("web drag respects pointerdown touch vs mouse and tolerates window without addEventListener", (t) => {
  const listeners = [];
  const win = {
    addEventListener: (type, fn) => {
      if (type === "pointerdown") listeners.push(fn);
    },
    removeEventListener: (type, fn) => {
      const idx = listeners.indexOf(fn);
      if (type === "pointerdown" && idx >= 0) listeners.splice(idx, 1);
    },
  };
  const { getSurface, getView } = mountDrag(t, "web", { window: win, document: undefined });
  const surface = getSurface();
  const { controller } = getView();

  // Touch pointerdown requires armTouch().
  listeners.forEach((fn) => fn({ pointerType: "touch" }));
  act(() => {
    surface.onStartShouldSetPanResponderCapture();
    controller.press({ kind: "project", key: api.key, label: "Api" });
  });
  assert.equal(surface.onMoveShouldSetPanResponderCapture(null, { dx: 6, dy: 0 }), false);

  // Mouse pointerdown drags immediately.
  listeners.forEach((fn) => fn({ pointerType: "mouse" }));
  act(() => {
    surface.onStartShouldSetPanResponderCapture();
    controller.press({ kind: "project", key: api.key, label: "Api" });
  });
  assert.equal(surface.onMoveShouldSetPanResponderCapture(null, { dx: 6, dy: 0 }), true);

  // Partial window without addEventListener / removeEventListener does not throw.
  assert.doesNotThrow(() => mountDrag(t, "web", { window: {}, document: undefined }));
});

// 3. Dialog blurOnSubmit (BLUR_ON_RETURN)
for (const [os, platform, expectedBlur] of [
  ["macos", "web", false],
  ["macos", "macos", false],
  ["linux", "web", false],
  ["windows", "web", false],
  ["web", "web", false],
  ["ios", "ios", true],
  ["android", "android", true],
]) {
  test(`dialogs set blurOnSubmit=${expectedBlur} on os=${os} (layout.platform=${platform})`, async (t) => {
    const { root, hover, press } = mountSidebar(t, { os, platform });
    if (!expectedBlur) hover("Collapse Work", true);
    await press("New workspace in Work");
    await press("Add folder…");
    const folderInput = root.findByProps({ accessibilityLabel: "Folder path" });
    assert.equal(folderInput.props.blurOnSubmit, expectedBlur, "AddFolderDialog blurOnSubmit");

    await press("Cancel");
    if (!expectedBlur) hover("Open Home task", true);
    await press("Actions for Home task");
    await press("Rename");
    const renameInput = root.findByProps({ accessibilityLabel: "Workspace name" });
    assert.equal(renameInput.props.blurOnSubmit, expectedBlur, "WorkspaceMenuDialog rename blurOnSubmit");
  });
}

// 4. Right-click context menu (rowMenuProps)
for (const os of DESKTOP_OS) {
  for (const platform of ["web", os]) {
    test(`GPUI (${os}, layout.platform=${platform}): right-click opens group, project, and workspace menus`, async (t) => {
      for (const [label, expectedTitle, event] of [
        ["Collapse Work", "Work", { nativeEvent: {}, preventDefault() {}, stopPropagation() {} }],
        ["Collapse Api", "Api", {}],
        ["Open Home task", "Home task", { nativeEvent: { pointerType: "mouse" }, preventDefault() {}, stopPropagation() {} }],
      ]) {
        const { rightClick, dialog } = mountSidebar(t, { os, platform });
        assert.equal(dialog(), undefined);
        await rightClick(label, event);
        assert.equal(dialog(), expectedTitle, `${os}/${platform} right-click on ${label}`);
      }

      // Touch pointerType still suppresses context menu.
      const { rightClick, dialog } = mountSidebar(t, { os, platform });
      await rightClick("Open Home task", { nativeEvent: { pointerType: "touch" }, preventDefault() {}, stopPropagation() {} });
      assert.equal(dialog(), undefined);
    });
  }
}

for (const os of MOBILE_OS) {
  test(`mobile (${os}): rowMenuProps returns {} and sidebar rows have no onContextMenu`, (t) => {
    const { rowMenuProps } = createLoader({ "react-native": { Platform: { OS: os } } }, NO_DOM)("client/web.ts");
    assert.deepEqual(plain(rowMenuProps(() => {})), {});
    const { root } = mountSidebar(t, { os, platform: os });
    assert.equal(root.findAll((node) => node.props.onContextMenu !== undefined).length, 0);
  });
}

// 5. DOM-free safety & native rendering paths on GPUI (Platform.OS === "macos", no window/document)
test("GPUI (macos, no window/document): full sidebar mount in all 3 modes, hover, right-click, SectionMoves, and unmount", async (t) => {
  for (const mode of ["project", "status", "relation"]) {
    const workspaces = [
      makeWorkspace(home, "Home task", { labels: ["UI"], indicator: "running", status: "running" }),
      makeWorkspace(other, "Other task", { indicator: "done", status: "done" }),
    ];
    const { harness, root, hover, rightClick, dialog } = mountSidebar(t, {
      os: "macos",
      platform: "web",
      mode,
      workspaces,
    });
    const targetLabel = mode === "relation" ? "Open Home task, Working" : "Open Home task";
    assert.ok(root.findByProps({ accessibilityLabel: targetLabel }));
    hover(targetLabel, true);
    hover(targetLabel, false);
    await rightClick("Open Other task", { nativeEvent: {} });
    assert.equal(dialog(), "Other task");

    if (mode === "status") {
      // Trigger SectionMoves section transition without DOM.
      act(() => {
        workspaces[0].indicator = "failed";
        workspaces[0].status = "failed";
        harness.rerender();
      });
    }
    if (mode === "project") {
      // Trigger SectionMoves in-project reorder without DOM.
      act(() => {
        workspaces.reverse();
        harness.rerender();
      });
    }
  }
});

test("GPUI (macos, no window/document): DisplayMenuButton opens desktop dropdown via measureInWindow", async (t) => {
  const load = createLoader({ "react-native": { Platform: { OS: "macos" } } }, NO_DOM);
  const { DisplayMenuButton } = load("client/display-menu.tsx");
  const { ViewActionsContext } = load("client/look.tsx");
  let measured = 0;
  let renderer;
  await act(async () => {
    renderer = create(
      React.createElement(
        ViewActionsContext.Provider,
        { value: { openAppearanceSettings() {} } },
        React.createElement(DisplayMenuButton, {
          view: { theme, layout: { compact: false, platform: "web" } },
        }),
      ),
      {
        createNodeMock: () => ({
          measureInWindow: (cb) => {
            measured += 1;
            cb(400, 100, 24, 24);
          },
        }),
      },
    );
  });
  t.after(() => act(() => renderer.unmount()));

  await act(async () => {
    renderer.root.findByProps({ accessibilityLabel: "Display preferences" }).props.onPress();
  });
  assert.equal(measured, 1);
  assert.equal(renderer.root.findAllByType("NativeModal").length, 1);
  const sortItem = renderer.root.findByProps({ accessibilityLabel: "Sort" });
  assert.equal(flattenStyle(sortItem.props.style).minHeight, 28);
});

test("GPUI (macos): browser-only Project settings and Browse folder window stay hidden; navigateTo guards missing DOM on web", async (t) => {
  const fakeDesktop = {
    paseoDesktop: {
      invoke: async () => ({ serverId: "host-a" }),
      dialog: { open: async () => "/work/picked" },
    },
  };
  const webMod = createLoader({ "react-native": { Platform: { OS: "macos" } } }, { ...NO_DOM, ...fakeDesktop })("client/web.ts");
  assert.equal(webMod.hasFolderWindow(), false, "hasFolderWindow() must be false on macos");

  const macosSidebar = mountSidebar(t, {
    os: "macos",
    platform: "web",
    globals: { ...NO_DOM, ...fakeDesktop },
  });
  await macosSidebar.rightClick("Collapse Api", { nativeEvent: {} });
  assert.equal(
    macosSidebar.root.findAll((node) => node.type === "Pressable" && node.props.accessibilityLabel === "Project settings").length,
    0,
    "Project settings is hidden on macos",
  );
  await macosSidebar.press("New workspace");
  macosSidebar.hover("Collapse Work", true);
  await macosSidebar.press("New workspace in Work");
  await macosSidebar.press("Add folder…");
  assert.equal(
    macosSidebar.root.findAll((node) => node.type === "Pressable" && node.props.accessibilityLabel === "Browse").length,
    0,
    "Browse button is hidden on macos",
  );

  // On web without browser history/PopStateEvent, clicking Project settings never throws.
  const webSidebar = mountSidebar(t, {
    os: "web",
    platform: "web",
    globals: { ...NO_DOM, history: undefined, dispatchEvent: undefined, PopStateEvent: undefined },
  });
  webSidebar.hover("Collapse Api", true);
  await webSidebar.press("Actions for Api");
  assert.ok(webSidebar.button("Project settings"), "Project settings shows on web");
  await assert.doesNotReject(() => webSidebar.press("Project settings"));
});

test("defensive DOM guards in client/web.ts never throw when DOM APIs are missing", () => {
  const macWeb = createLoader({ "react-native": { Platform: { OS: "macos" } } }, NO_DOM)("client/web.ts");
  assert.doesNotThrow(() => macWeb.focusRowOnWeb({}, 0));
  assert.deepEqual(plain(macWeb.rowFocusProps(() => {})), {});
  const releaseMac = macWeb.takeEscape(() => {});
  assert.doesNotThrow(() => releaseMac());

  const partialWeb = createLoader(
    { "react-native": { Platform: { OS: "web" } } },
    { window: {}, document: {} },
  )("client/web.ts");
  assert.doesNotThrow(() => partialWeb.focusRowOnWeb({}, 0));
  const releaseWeb = partialWeb.takeEscape(() => {});
  assert.doesNotThrow(() => releaseWeb());
  const changes = [];
  const focusProps = partialWeb.rowFocusProps((state) => changes.push(state));
  assert.doesNotThrow(() => focusProps.onFocus({ target: {} }));
  assert.doesNotThrow(() => focusProps.onBlur({ target: {}, currentTarget: {}, relatedTarget: null }));
  assert.deepEqual(changes, ["held", null]);
});

test("GPUI (macos): RelationshipRail falls back cleanly to async measureLayout/measureInWindow without DOM APIs", async (t) => {
  const load = createLoader({ "react-native": { Platform: { OS: "macos" } } }, NO_DOM);
  const { clearLaneCountCache, useRelationshipRail } = load("client/relationship-rail.tsx");
  clearLaneCountCache();

  const parent = ref("agent", "host-a", "a-parent");
  const child = ref("agent", "host-a", "a-child");
  const families = [{ parent, children: [child] }];

  let measureLayoutCalls = 0;
  let querySelectorCalls = 0;
  const makeNode = (y) => ({
    measureLayout: (_rel, onSuccess) => {
      measureLayoutCalls += 1;
      onSuccess(0, y, 240, 28);
    },
    measureInWindow: (cb) => cb(0, y, 240, 28),
    querySelector: () => {
      querySelectorCalls += 1;
      throw new Error("querySelector must not be called on macos");
    },
  });

  const content = { current: { measureInWindow: (cb) => cb(0, 0, 280, 600) } };
  const scroll = { current: { scrollTo() {} } };
  let latest;
  function Probe() {
    latest = useRelationshipRail(families, content, scroll, {
      layoutKey: "macos-test",
      hasVisibleFamily: true,
    });
    return null;
  }

  let renderer;
  await act(async () => {
    renderer = create(React.createElement(Probe));
  });
  t.after(() => act(() => renderer.unmount()));

  await act(async () => {
    latest.register(parent.key, makeNode(20));
    latest.register(child.key, makeNode(100));
    latest.revealAgent(child.key, { focus: true });
    await new Promise((resolve) => setTimeout(resolve, 20));
  });

  assert.ok(measureLayoutCalls >= 2, "async measureLayout should measure parent and child");
  assert.equal(querySelectorCalls, 0, "querySelector must never run on macos");
  assert.equal(latest.rails.length, 1);
  assert.equal(latest.rails[0].parent, 34);
  assert.equal(latest.rails[0].children[0].y, 114);
});

test("GPUI (macos): RunningSpinner uses NativeMover and custom SVG icons (ORBIT, PETS, checksIcon) render cleanly", (t) => {
  const started = [];
  const stopped = [];
  const load = createLoader(
    {
      "react-native": {
        Platform: { OS: "macos" },
        Animated: {
          View: "AnimatedView",
          Value: class {
            interpolate(config) {
              return { clock: this, config };
            }
            setValue() {}
          },
          timing: (value, config) => ({ value, config }),
          loop: (timing) => ({
            start: () => started.push(timing),
            stop: () => stopped.push(timing),
          }),
        },
      },
    },
    NO_DOM,
  );
  const { RunningSpinner } = load("client/running-spinner.tsx");
  const { PullRequestDetails } = load("client/rows.tsx");

  const createNodeMock = () => ({
    animate() {
      throw new Error("Web Animations must not run on macos");
    },
  });

  let renderer;
  act(() => {
    renderer = create(
      React.createElement(
        React.Fragment,
        null,
        ...["spinner", "cat", "dog", "rabbit", "rocket"].map((kind) =>
          React.createElement(RunningSpinner, { key: kind, kind, size: 12, color: theme.colors.accent }),
        ),
        ...[1, 2, 3].map((quarters) =>
          React.createElement(PullRequestDetails, {
            key: `pr-${quarters}`,
            theme,
            pr: { number: 10 + quarters, state: "open", checks: { state: "running", quarters } },
          }),
        ),
      ),
      { createNodeMock },
    );
  });
  t.after(() => act(() => renderer.unmount()));

  // NativeMover uses Animated.View and native Animated.loop (never Web Animations).
  const animatedViews = renderer.root.findAllByType("AnimatedView");
  assert.equal(animatedViews.length, 5);
  assert.equal(started.length, 5, "one native Animated loop per indicator period");
  assert.ok(started.every(({ config }) => config.useNativeDriver && !config.isInteraction));

  // Pet animations use held step keyframes (16 paired points + loop end = 17 entries).
  const catMove = Object.assign({}, ...animatedViews[1].props.style[1].transform);
  assert.equal(catMove.translateX.config.outputRange.length, 17);
  for (let i = 0; i < 16; i += 2) {
    assert.equal(catMove.translateX.config.outputRange[i], catMove.translateX.config.outputRange[i + 1]);
  }

  // Custom { svg } icons: ORBIT (1) + PETS (3) + PR checksIcon quarters 1/2/3 (3) = 7 valid SVGs.
  const svgIcons = renderer.root.findAll((node) => node.type === "Icon" && node.props.icon?.svg);
  assert.equal(svgIcons.length, 7);
  for (const node of svgIcons) {
    assert.equal(findSvgIconProblem(node.props.icon.svg), null);
  }
});

test("the list hides its scroll bar only in the native desktop app, where the bar covers the row buttons", (t) => {
  for (const [os, platform, shown] of [
    ...DESKTOP_OS.map((os) => [os, "web", false]), ["web", "web", true], ...MOBILE_OS.map((os) => [os, os, true]),
  ]) {
    const { root } = mountSidebar(t, { os, platform });
    const list = root.find((node) => node.props.scrollEventThrottle === 16 && typeof node.type === "string");
    assert.equal(list.props.showsVerticalScrollIndicator, shown, os);
  }
});
