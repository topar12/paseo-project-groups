const assert = require("node:assert/strict");
const { test } = require("node:test");
const React = require("react");
const { act, create } = require("react-test-renderer");
const { createLoader, flattenStyle, hoverRows, makeHarness, noopDrag, plain, ref, textOf, theme } = require("./helpers/loader.cjs");

function makeWorkspace({
  id,
  project,
  projectDisplayName,
  title = id,
  pinnedAt = null,
  background = false,
  archivingAt = null,
}) {
  return {
    ref: ref("workspace", project.hostId, id),
    hostId: project.hostId,
    project,
    pinnedAt,
    labels: [],
    background,
    branch: null,
    createdAt: "2026-01-01T10:00:00Z",
    lastPromptAt: null,
    parentAgent: null,
    indicator: "done",
    indicatorLabel: null,
    id,
    projectId: project.id,
    projectDisplayName,
    name: title,
    title,
    status: "done",
    statusEnteredAt: null,
    archivingAt,
    diffStat: null,
  };
}

function makeProject(id, displayName, hostId = "host-a", tupleKey = false) {
  const projectRef = ref("project", hostId, id);
  if (tupleKey) projectRef.key = JSON.stringify([hostId, id]);
  return {
    ref: projectRef,
    hostId,
    displayName,
    rootPath: `/${id}`,
    iconRevision: null,
  };
}

function findProjectRow(renderer, projectName) {
  return renderer.root.find(
    (node) =>
      node.type === "Pressable" &&
      node.props.accessibilityRole === "button" &&
      (node.props.accessibilityLabel === projectName ||
        node.props.accessibilityLabel === `Collapse ${projectName}` ||
        node.props.accessibilityLabel === `Expand ${projectName}`),
  );
}

function chevronsIn(node) {
  return node.findAll(
    (child) => child.type === "Icon" && (child.props.name === "ChevronRight" || child.props.name === "ChevronDown"),
  );
}

function pinBadgesIn(node) {
  return node.findAll(
    (child) =>
      child.type === "View" &&
      child.props.accessible === true &&
      child.props.accessibilityRole === "text" &&
      child.findAll((sub) => sub.type === "Icon" && sub.props.name === "Pin").length > 0,
  );
}

function makeDynamicSidebar({
  locale = "en",
  compact = false,
  platform = "web",
  hosts = [{ serverId: "host-a", label: "MacBook", status: "online" }],
  projects = [],
  workspaces = [],
  groups = [],
  parents = {},
  collapsed = [],
  appearance = {},
} = {}) {
  let currentProjects = [...projects];
  let currentWorkspaces = [...workspaces];
  let currentGroups = [...groups];
  let currentParents = { ...parents };
  let currentCollapsed = [...collapsed];
  let currentAppearance = { ...appearance };
  let groupsRevision = 1;
  let layoutRevision = 1;
  let appearanceRevision = 1;
  const savedLayouts = [];
  const openedProjects = [];
  const workspaceQueries = [];

  function queryItems(list, query = {}) {
    let filtered = query.where ? list.filter(query.where) : [...list];
    if (query.orderBy) {
      if (typeof query.orderBy === "function") {
        filtered.sort(query.orderBy);
      } else if (Array.isArray(query.orderBy)) {
        const [field, dir] = query.orderBy;
        filtered.sort((a, b) => {
          const cmp = String(a[field] ?? "").localeCompare(String(b[field] ?? ""));
          return dir === "desc" ? -cmp : cmp;
        });
      } else {
        const field = query.orderBy;
        filtered.sort((a, b) => String(a[field] ?? "").localeCompare(String(b[field] ?? "")));
      }
    }
    if (!query.groupBy) return filtered.map((item) => item.ref);
    const grouped = new Map();
    for (const item of filtered) {
      const raw = query.groupBy(item);
      const keys = Array.isArray(raw) ? raw : [raw];
      for (const entry of keys) {
        const key = typeof entry === "string" ? entry : entry.key;
        if (!grouped.has(key)) grouped.set(key, []);
        grouped.get(key).push(item.ref);
      }
    }
    return [...grouped.entries()].map(([key, items]) => ({ key, title: null, color: null, items }));
  }

  let renderer;
  let SidebarComponent = null;
  const viewProps = {
    theme,
    layout: { compact, platform },
    active: { workspace: null, agent: null },
    navigation: {
      openWorkspace() {},
      openAgent() {},
      openTerminal() {},
      openProject: (r) => openedProjects.push(r),
    },
    dismiss() {},
  };

  const rerender = () => {
    if (renderer) renderer.update(React.createElement(SidebarComponent, viewProps));
  };

  const ready = (revision, values, save = async () => true) => ({
    status: "ready",
    revision,
    values,
    saving: false,
    saveError: null,
    save,
    reset: async () => true,
    reload: async () => {},
  });

  const overrides = {
    "react-native": { Platform: { OS: platform } },
    "@getpaseo/plugin/client": {
      useTranslation: () => ({ locale }),
      useSettings: (doc) => {
        if (doc.id === "groups") {
          return ready(`g${groupsRevision}`, { groups: currentGroups, parents: currentParents }, async (next) => {
            currentGroups = [...next.groups];
            currentParents = { ...next.parents };
            groupsRevision += 1;
            rerender();
            return true;
          });
        }
        if (doc.id === "layout") {
          return ready(`l${layoutRevision}`, { collapsed: currentCollapsed }, async (next) => {
            savedLayouts.push([...next.collapsed]);
            currentCollapsed = [...next.collapsed];
            layoutRevision += 1;
            rerender();
            return true;
          });
        }
        if (doc.id === "decorations") {
          return ready("d1", { groups: {}, projects: {}, workspaces: {} });
        }
        return ready(`a${appearanceRevision}`, doc.schema.parse(currentAppearance));
      },
      useHosts: () => hosts,
      useProjects: (query) => queryItems(currentProjects, query),
      useWorkspaces: (query) => {
        workspaceQueries.push(query);
        return queryItems(currentWorkspaces, query);
      },
      useAgents: () => [],
      useProject: (pRef, selector) => {
        const snap = currentProjects.find((p) => p.ref.key === pRef.key) ?? null;
        return snap && selector ? selector(snap) : snap;
      },
      useWorkspace: (wRef, selector) => {
        const snap = currentWorkspaces.find((w) => w.ref.key === wRef.key) ?? null;
        return snap && selector ? selector(snap) : snap;
      },
      useAgent: () => null,
      useRpc: () => async () => ({ serverId: "host-a", projectIds: [] }),
      usePaseo: () => ({}),
    },
  };

  const load = createLoader(overrides);
  const entry = load("index.client.tsx").default;
  entry({
    openSettings() {},
    addSettingsScreen: () => () => {},
    addSidebarView(contribution) {
      SidebarComponent = contribution.Component;
      return () => {};
    },
  });

  const createNodeMock = (element) => {
    if (element.type === "ScrollView") return { scrollTo() {} };
    if (element.type === "View") {
      return {
        measureLayout: (_rel, cb) => cb(0, 0, 280, 28),
        measureInWindow: (cb) => cb(0, 0, 280, 28),
        addEventListener() {},
        removeEventListener() {},
        querySelectorAll: () => [],
      };
    }
    return {};
  };

  return {
    load,
    savedLayouts,
    openedProjects,
    workspaceQueries,
    get collapsed() {
      return [...currentCollapsed];
    },
    mount() {
      act(() => {
        renderer = create(React.createElement(SidebarComponent, viewProps), { createNodeMock });
      });
      return renderer;
    },
    setWorkspaces(next) {
      currentWorkspaces = [...next];
      act(() => rerender());
    },
    setAppearance(patch) {
      currentAppearance = { ...currentAppearance, ...patch };
      appearanceRevision += 1;
      act(() => rerender());
    },
    unmount() {
      act(() => renderer.unmount());
    },
  };
}

test("exported isListed and hasListedRows share exact listing semantics", () => {
  const rows = createLoader()("client/rows.tsx");
  assert.equal(typeof rows.isListed, "function", "rows.tsx must export isListed");
  assert.equal(typeof rows.hasListedRows, "function", "rows.tsx must export hasListedRows");

  const base = { pinnedAt: null, background: false, archivingAt: null };
  assert.equal(rows.isListed(base, { showPinned: true, showBackground: false }), true);
  assert.equal(rows.isListed({ ...base, pinnedAt: "2026-01-01T00:00:00Z" }, { showPinned: true, showBackground: false }), false);
  assert.equal(rows.isListed({ ...base, pinnedAt: "2026-01-01T00:00:00Z" }, { showPinned: false, showBackground: false }), true);
  assert.equal(rows.isListed({ ...base, background: true }, { showPinned: true, showBackground: false }), false);
  assert.equal(rows.isListed({ ...base, background: true }, { showPinned: true, showBackground: true }), true);
  assert.equal(rows.isListed({ ...base, archivingAt: "2026-01-01T00:00:00Z" }, { showPinned: false, showBackground: true }), false);

  assert.equal(rows.hasListedRows(0, 0), false);
  assert.equal(rows.hasListedRows(1, 0), true);
  assert.equal(rows.hasListedRows(0, 1), true);
  assert.equal(rows.hasListedRows(2, 3), true);
});

test("all-pinned project row places Pin icon in chevron slot, keeps title container clean, ignores click, keeps actions", async (t) => {
  const pOpenWeb = makeProject("prj-openweb", "pd-openweb", "host-a", true);
  const pOtherHost = makeProject("prj-other", "OtherApp", "host-b", true);
  const wPinned = makeWorkspace({
    id: "w-pinned",
    project: pOpenWeb.ref,
    projectDisplayName: "pd-openweb",
    title: "Main branch",
    pinnedAt: "2026-01-01T10:00:00Z",
  });

  for (const layoutMode of [
    { label: "wide web", compact: false, platform: "web" },
    { label: "compact touch ios", compact: true, platform: "ios" },
  ]) {
    const sidebar = makeDynamicSidebar({
      locale: "en",
      compact: layoutMode.compact,
      platform: layoutMode.platform,
      hosts: [
        { serverId: "host-a", label: "MacBook", status: "online" },
        { serverId: "host-b", label: "Linux", status: "online" },
      ],
      projects: [pOpenWeb, pOtherHost],
      workspaces: [wPinned],
      groups: [{ id: "g1", name: "Work", projects: [pOpenWeb.ref.key] }],
    });
    const renderer = sidebar.mount();
    t.after(() => sidebar.unmount());

    const row = findProjectRow(renderer, "pd-openweb");
    assert.equal(chevronsIn(row).length, 0, `${layoutMode.label}: leaf project row must not render a chevron`);
    assert.equal(row.props.accessibilityState, undefined, `${layoutMode.label}: leaf row must not set aria-expanded`);
    assert.equal(row.props.accessibilityLabel, "pd-openweb", `${layoutMode.label}: leaf row label is the project name`);
    assert.equal(row.props.accessibilityHint, "Drag to move to another group");
    assert.equal(row.props.onPress, undefined, `${layoutMode.label}: clicking leaf row must be a no-op`);

    const { DEFAULT_APPEARANCE, lookFrom } = sidebar.load("client/look.tsx");
    const look = lookFrom(DEFAULT_APPEARANCE);
    const chevronSize = look.icon - 1;
    const expectedPinSize = Math.max(9, look.icon - 3);

    // Pin indicator sits directly in the chevron slot before project icon and project name.
    const badges = pinBadgesIn(row);
    assert.equal(badges.length, 1, `${layoutMode.label}: renders one Pin indicator in chevron slot`);
    const pinSlot = badges[0];
    assert.equal(pinSlot.props.accessibilityLabel, "1 pinned workspace");
    assert.equal(textOf(pinSlot), "", `${layoutMode.label}: Pin slot renders icon only without numeric count`);

    const slotStyle = flattenStyle(pinSlot.props.style);
    assert.equal(slotStyle.width, chevronSize, `${layoutMode.label}: Pin slot matches chevron width (look.icon - 1)`);
    assert.equal(slotStyle.alignItems, "center", `${layoutMode.label}: Pin slot centers icon horizontally`);
    assert.equal(slotStyle.justifyContent, "center", `${layoutMode.label}: Pin slot centers icon vertically`);

    const pinIcon = pinSlot.find((node) => node.type === "Icon" && node.props.name === "Pin");
    assert.equal(pinIcon.props.size, expectedPinSize, `${layoutMode.label}: Pin icon size is Math.max(9, look.icon - 3)`);

    // Verify slot ordering inside row: Pin slot -> project icon -> title container (name + HostTag).
    const directChildren = row.children.filter((child) => child && typeof child === "object");
    const pinSlotIndex = directChildren.indexOf(pinSlot);
    assert.notEqual(pinSlotIndex, -1, `${layoutMode.label}: Pin slot must be a direct child of the project row`);

    const iconIndex = directChildren.findIndex(
      (child) =>
        child.findAll(
          (sub) => sub.type === "Pressable" && sub.props.accessibilityLabel === "Change icon and color of pd-openweb",
        ).length > 0,
    );
    assert.notEqual(iconIndex, -1, `${layoutMode.label}: project icon button is present`);
    assert.ok(pinSlotIndex < iconIndex, `${layoutMode.label}: Pin slot appears before project icon`);

    const titleContainer = row.findAll(
      (node) =>
        node.type === "View" &&
        node.children.some((sub) => sub && typeof sub === "object" && sub.type === "Text" && textOf(sub) === "pd-openweb"),
    )[0];
    assert.ok(titleContainer, `${layoutMode.label}: title container is present`);
    let titleSlot = titleContainer;
    while (titleSlot.parent !== row) titleSlot = titleSlot.parent;
    assert.ok(iconIndex < directChildren.indexOf(titleSlot), `${layoutMode.label}: project icon appears before title container`);

    assert.equal(
      titleContainer.findAll((node) => node.type === "Icon" && node.props.name === "Pin").length,
      0,
      `${layoutMode.label}: title container must not render a Pin icon`,
    );
    const titleTexts = titleContainer
      .findAll((node) => node.type === "Text")
      .map((node) => textOf(node));
    assert.deepEqual(
      titleTexts,
      ["pd-openweb", "MacBook"],
      `${layoutMode.label}: title container holds only project name and HostTag without extra count`,
    );

    // Ensure Pin slot stays visible on both wide web and compact/touch (not inside a detail that hides with opacity: 0).
    let parent = pinSlot.parent;
    while (parent && parent !== row) {
      assert.notEqual(flattenStyle(parent.props.style).opacity, 0, `${layoutMode.label}: Pin slot must stay visible`);
      parent = parent.parent;
    }

    // Pressing + and ⋯ still works.
    hoverRows(renderer.root);
    const plusBtn = row.findByProps({ accessibilityLabel: "New workspace in pd-openweb" });
    act(() => plusBtn.props.onPress());
    assert.equal(sidebar.openedProjects.length, 1);
    assert.equal(sidebar.openedProjects[0].key, pOpenWeb.ref.key);

    const actionsBtn = row.findByProps({ accessibilityLabel: "Actions for pd-openweb" });
    act(() => actionsBtn.props.onPress());
    const menuModals = renderer.root.findAllByType("Modal");
    assert.equal(menuModals.length, 1, `${layoutMode.label}: ⋯ button opens project menu`);
    assert.equal(sidebar.savedLayouts.length, 0, `${layoutMode.label}: no layout collapse writes happened`);
  }
});

test("Pin icon in chevron slot renders localized accessibilityLabel in all 4 locales for singular and plural", (t) => {
  const cases = [
    { locale: "en", one: "1 pinned workspace", two: "2 pinned workspaces" },
    { locale: "es", one: "1 espacio de trabajo fijado", two: "2 espacios de trabajo fijados" },
    { locale: "ko", one: "고정된 워크스페이스 1개", two: "고정된 워크스페이스 2개" },
    { locale: "zh-CN", one: "1 个已置顶工作区", two: "2 个已置顶工作区" },
  ];

  for (const { locale, one, two } of cases) {
    const pOne = makeProject("prj-one", "One");
    const pTwo = makeProject("prj-two", "Two");
    const workspaces = [
      makeWorkspace({ id: "w1", project: pOne.ref, projectDisplayName: "One", pinnedAt: "2026-01-01T10:00:00Z" }),
      makeWorkspace({ id: "w2", project: pTwo.ref, projectDisplayName: "Two", pinnedAt: "2026-01-02T10:00:00Z" }),
      makeWorkspace({ id: "w3", project: pTwo.ref, projectDisplayName: "Two", pinnedAt: "2026-01-03T10:00:00Z" }),
    ];
    const harness = makeHarness({
      locale,
      projects: [pOne, pTwo],
      workspaces,
      groups: [{ id: "g1", name: "Work", projects: [pOne.ref.key, pTwo.ref.key] }],
    });
    const renderer = harness.mount();
    t.after(() => harness.unmount());

    const rowOne = renderer.root.findByProps({ accessibilityLabel: "One", accessibilityRole: "button" });
    const rowTwo = renderer.root.findByProps({ accessibilityLabel: "Two", accessibilityRole: "button" });
    const badgeOne = pinBadgesIn(rowOne)[0];
    const badgeTwo = pinBadgesIn(rowTwo)[0];
    assert.ok(badgeOne, `${locale}: Pin slot for 1 pinned workspace`);
    assert.ok(badgeTwo, `${locale}: Pin slot for 2 pinned workspaces`);
    assert.equal(badgeOne.props.accessibilityLabel, one);
    assert.equal(textOf(badgeOne), "");
    assert.equal(badgeTwo.props.accessibilityLabel, two);
    assert.equal(textOf(badgeTwo), "");
  }
});

test("leaf project row keeps drag handle active while still mouse long-press release does not toggle", async (t) => {
  const pressedSubjects = [];
  const toggled = [];
  const controller = {
    ...noopDrag,
    press: (subject) => pressedSubjects.push(subject),
    armTouch: () => false, // simulate mouse press
    isDragging: () => false,
  };
  const pLeaf = makeProject("prj-leaf", "pd-openweb");

  const load = createLoader({
    "@getpaseo/plugin/client": {
      useTranslation: () => ({ locale: "en" }),
      useProject: (_r, sel) => sel({ displayName: "pd-openweb", iconRevision: null }),
      useWorkspaces: () => [],
    },
  });
  const { ProjectBlock } = load("client/rows.tsx");
  const { DEFAULT_APPEARANCE, LookContext, lookFrom } = load("client/look.tsx");
  const { DragProvider } = load("client/drag.tsx");
  const { DecorationsContext, EMPTY_DECORATION } = load("client/decor.tsx");

  const view = {
    theme,
    layout: { compact: false, platform: "web" },
    active: { workspace: null, agent: null },
    navigation: { openProject() {}, openWorkspace() {}, openAgent() {}, openTerminal() {} },
    dismiss() {},
  };

  let renderer;
  act(() => {
    renderer = create(
      React.createElement(
        LookContext.Provider,
        { value: lookFrom(DEFAULT_APPEARANCE) },
        React.createElement(
          DecorationsContext.Provider,
          { value: { values: { groups: {}, projects: {}, workspaces: {} }, get: () => EMPTY_DECORATION, open() {} } },
          React.createElement(
            DragProvider,
            { value: controller },
            React.createElement(ProjectBlock, {
              reference: pLeaf.ref,
              groupId: "g1",
              nested: false,
              subProjects: [],
              collapsed: false,
              dragging: false,
              pinnedCount: 1,
              view,
              onToggle: (key) => toggled.push(key),
              onMenu() {},
              renderWorkspace: () => null,
            }),
          ),
        ),
      ),
    );
  });
  t.after(() => act(() => renderer.unmount()));

  const row = renderer.root.findByProps({ accessibilityLabel: "pd-openweb", accessibilityRole: "button" });
  const captureView = row.parent;
  assert.equal(typeof captureView.props.onStartShouldSetResponderCapture, "function");
  assert.equal(captureView.props.onStartShouldSetResponderCapture(), false);
  assert.deepEqual(plain(pressedSubjects), [{ kind: "project", key: pLeaf.ref.key, label: "pd-openweb" }]);

  // Mouse long press + release without dragging must NOT toggle the leaf project.
  row.props.onLongPress();
  row.props.onPressOut();
  await new Promise((resolve) => setTimeout(resolve, 10));
  assert.deepEqual(toggled, []);
});

test("empty project and background-only project are leaf rows without Pin badge; showBackground restores chevron", (t) => {
  const pEmpty = makeProject("prj-empty", "EmptyRepo");
  const pBg = makeProject("prj-bg", "BgOnly");
  const wBg = makeWorkspace({
    id: "w-bg",
    project: pBg.ref,
    projectDisplayName: "BgOnly",
    title: "Helper task",
    background: true,
  });

  const sidebar = makeDynamicSidebar({
    locale: "en",
    projects: [pEmpty, pBg],
    workspaces: [wBg],
    groups: [{ id: "g1", name: "Work", projects: [pEmpty.ref.key, pBg.ref.key] }],
    appearance: { showBackground: false },
  });
  const renderer = sidebar.mount();
  t.after(() => sidebar.unmount());

  const { DEFAULT_APPEARANCE, lookFrom } = sidebar.load("client/look.tsx");
  const chevronSize = lookFrom(DEFAULT_APPEARANCE).icon - 1;

  for (const name of ["EmptyRepo", "BgOnly"]) {
    const row = findProjectRow(renderer, name);
    assert.equal(chevronsIn(row).length, 0, `${name} has no chevron when no listed workspaces`);
    assert.equal(row.props.accessibilityState, undefined, `${name} has no aria-expanded`);
    assert.equal(pinBadgesIn(row).length, 0, `${name} must not show Pin icon`);
    const spacer = row.children.find(
      (child) =>
        child &&
        typeof child === "object" &&
        child.type === "View" &&
        flattenStyle(child.props.style).width === chevronSize,
    );
    assert.ok(spacer, `${name} keeps empty chevron-width spacer View`);
    assert.equal(spacer.findAll((node) => node.type === "Icon").length, 0, `${name} spacer contains no icon`);
    assert.equal(spacer.props.accessible, undefined, `${name} spacer is purely layout without accessibility metadata`);
  }

  // Enabling showBackground reveals the background workspace under BgOnly and restores its chevron.
  sidebar.setAppearance({ showBackground: true });
  const bgRowAfter = findProjectRow(renderer, "BgOnly");
  assert.equal(chevronsIn(bgRowAfter).length, 1);
  assert.equal(chevronsIn(bgRowAfter)[0].props.name, "ChevronDown");
  assert.deepEqual(plain(bgRowAfter.props.accessibilityState), { expanded: true });
  assert.equal(bgRowAfter.props.accessibilityLabel, "Collapse BgOnly");

  // EmptyRepo stays a leaf row.
  const emptyRowAfter = findProjectRow(renderer, "EmptyRepo");
  assert.equal(chevronsIn(emptyRowAfter).length, 0);
  assert.equal(emptyRowAfter.props.accessibilityState, undefined);
});

test("all-pinned parent project with sub-projects stays expandable without leaf Pin badge", async (t) => {
  const pParent = makeProject("prj-parent", "ParentApp");
  const pChild = makeProject("prj-child", "ChildLib");
  const wParentPinned = makeWorkspace({
    id: "w-parent",
    project: pParent.ref,
    projectDisplayName: "ParentApp",
    pinnedAt: "2026-01-01T10:00:00Z",
  });

  const sidebar = makeDynamicSidebar({
    locale: "en",
    projects: [pParent, pChild],
    workspaces: [wParentPinned],
    groups: [{ id: "g1", name: "Work", projects: [pParent.ref.key] }],
    parents: { [pChild.ref.key]: pParent.ref.key },
  });
  const renderer = sidebar.mount();
  t.after(() => sidebar.unmount());

  const parentRow = findProjectRow(renderer, "ParentApp");
  assert.equal(chevronsIn(parentRow).length, 1, "parent with sub-project keeps chevron");
  assert.equal(chevronsIn(parentRow)[0].props.name, "ChevronDown");
  assert.deepEqual(plain(parentRow.props.accessibilityState), { expanded: true });
  assert.equal(pinBadgesIn(parentRow).length, 0, "expandable parent does not render leaf Pin hint");
  assert.equal(typeof parentRow.props.onPress, "function");

  // Child itself has 0 workspaces -> leaf row.
  const childRow = findProjectRow(renderer, "ChildLib");
  assert.equal(chevronsIn(childRow).length, 0);
  assert.equal(childRow.props.accessibilityState, undefined);

  // Clicking parent collapses and hides ChildLib.
  await act(async () => parentRow.props.onPress());
  assert.ok(sidebar.collapsed.includes(`p:${pParent.ref.key}`));
  assert.equal(
    renderer.root.findAll((node) => node.type === "Pressable" && node.props.accessibilityLabel === "ChildLib").length,
    0,
  );
});

test("bindSidebarKeys: ArrowLeft/ArrowRight do nothing on rendered leaf project row while ArrowUp/ArrowDown navigate across it", (t) => {
  const pLeaf = makeProject("prj-leaf", "PinnedOnly");
  const pNormal = makeProject("prj-normal", "NormalApp");
  const wPinned = makeWorkspace({
    id: "w-pinned",
    project: pLeaf.ref,
    projectDisplayName: "PinnedOnly",
    pinnedAt: "2026-01-01T10:00:00Z",
  });
  const wNormal = makeWorkspace({
    id: "w-normal",
    project: pNormal.ref,
    projectDisplayName: "NormalApp",
  });

  const sidebar = makeDynamicSidebar({
    locale: "en",
    platform: "web",
    projects: [pLeaf, pNormal],
    workspaces: [wPinned, wNormal],
    groups: [{ id: "g1", name: "Work", projects: [pLeaf.ref.key, pNormal.ref.key] }],
  });
  const renderer = sidebar.mount();
  t.after(() => sidebar.unmount());

  const groupRow = renderer.root.findByProps({ accessibilityLabel: "Collapse Work", accessibilityRole: "button" });
  const leafRow = findProjectRow(renderer, "PinnedOnly");
  const normalRow = findProjectRow(renderer, "NormalApp");

  // Leaf row still participates in vertical keyboard nav via data-pg-nav.
  assert.deepEqual(plain(leafRow.props.dataSet), { pgNav: "" });

  const { bindSidebarKeys } = sidebar.load("client/web.ts");
  let keyListener = null;
  const toDomRow = (pressable) => {
    // The browser gets ARIA props only: react-native-web drops `accessibilityState`.
    const expanded = pressable.props["aria-expanded"];
    const ariaExpanded = typeof expanded === "boolean" ? String(expanded) : null;
    const el = {
      clicks: 0,
      focuses: 0,
      getAttribute: (name) => (name === "aria-expanded" ? ariaExpanded : null),
      closest: (sel) => (sel === "[data-pg-nav]" ? el : null),
      getClientRects: () => [{}],
      click() {
        el.clicks += 1;
      },
      focus() {
        el.focuses += 1;
      },
    };
    return el;
  };

  const groupEl = toDomRow(groupRow);
  const leafEl = toDomRow(leafRow);
  const nextEl = toDomRow(normalRow);

  const root = {
    addEventListener: (_type, fn) => {
      keyListener = fn;
    },
    removeEventListener: () => {
      keyListener = null;
    },
    querySelectorAll: (sel) => (sel === "[data-pg-nav]" ? [groupEl, leafEl, nextEl] : []),
  };

  const unbind = bindSidebarKeys(root, () => false);
  const dispatch = (target, key) => {
    let prevented = false;
    let stopped = false;
    keyListener({
      target,
      key,
      isComposing: false,
      defaultPrevented: false,
      altKey: false,
      ctrlKey: false,
      metaKey: false,
      shiftKey: false,
      preventDefault: () => {
        prevented = true;
      },
      stopPropagation: () => {
        stopped = true;
      },
    });
    return { prevented, stopped };
  };

  // ArrowLeft and ArrowRight on leaf row do nothing and do not preventDefault.
  assert.deepEqual(dispatch(leafEl, "ArrowLeft"), { prevented: false, stopped: false });
  assert.deepEqual(dispatch(leafEl, "ArrowRight"), { prevented: false, stopped: false });
  assert.equal(leafEl.clicks, 0);

  // ArrowDown / ArrowUp still move focus across the leaf row.
  assert.deepEqual(dispatch(groupEl, "ArrowDown"), { prevented: true, stopped: true });
  assert.equal(leafEl.focuses, 1);
  assert.deepEqual(dispatch(leafEl, "ArrowDown"), { prevented: true, stopped: true });
  assert.equal(nextEl.focuses, 1);
  assert.deepEqual(dispatch(nextEl, "ArrowUp"), { prevented: true, stopped: true });
  assert.equal(leafEl.focuses, 2);

  // Control: ArrowLeft on expandable row still triggers click().
  assert.deepEqual(dispatch(nextEl, "ArrowLeft"), { prevented: true, stopped: true });
  assert.equal(nextEl.clicks, 1);

  unbind();
});

test("allFolded ignores leaf projects, Collapse all skips leaf keys, unpinning restores prior fold, and Expand all clears stale fold", async (t) => {
  const pNormal = makeProject("prj-normal", "NormalApp");
  const pLeaf = makeProject("prj-leaf", "PinnedOnly");
  const wNormal = makeWorkspace({
    id: "w-normal",
    project: pNormal.ref,
    projectDisplayName: "NormalApp",
  });
  const wPinned = makeWorkspace({
    id: "w-pinned",
    project: pLeaf.ref,
    projectDisplayName: "PinnedOnly",
    pinnedAt: "2026-01-01T10:00:00Z",
  });

  // 1) Collapse all folds g:g1, u, and pNormal, without writing pLeaf; toolbar immediately switches to Expand all.
  const s1 = makeDynamicSidebar({
    locale: "en",
    projects: [pNormal, pLeaf],
    workspaces: [wNormal, wPinned],
    groups: [{ id: "g1", name: "Work", projects: [pNormal.ref.key, pLeaf.ref.key] }],
    collapsed: [],
  });
  const r1 = s1.mount();
  t.after(() => s1.unmount());

  const collapseBtn = r1.root.findByProps({ accessibilityLabel: "Collapse all", accessibilityRole: "button" });
  await act(async () => collapseBtn.props.onPress());

  assert.ok(s1.collapsed.includes("g:g1"));
  assert.ok(s1.collapsed.includes("u"));
  assert.ok(s1.collapsed.includes(`p:${pNormal.ref.key}`));
  assert.equal(s1.collapsed.includes(`p:${pLeaf.ref.key}`), false, "Collapse all must not write leaf project key");
  assert.ok(
    r1.root.findByProps({ accessibilityLabel: "Expand all", accessibilityRole: "button" }),
    "allFolded is true even though leaf project key is not in collapsed",
  );

  // 2) Pre-existing persisted p:<leaf> fold survives all-pinned state and restores upon unpinning.
  const s2 = makeDynamicSidebar({
    locale: "en",
    projects: [pNormal, pLeaf],
    workspaces: [wNormal, wPinned],
    groups: [{ id: "g1", name: "Work", projects: [pNormal.ref.key, pLeaf.ref.key] }],
    collapsed: [`p:${pLeaf.ref.key}`],
  });
  const r2 = s2.mount();
  t.after(() => s2.unmount());

  assert.deepEqual(s2.collapsed, [`p:${pLeaf.ref.key}`], "rendering leaf project does not erase stored fold preference");
  // Unpinning the workspace restores the project in its previously collapsed state.
  s2.setWorkspaces([wNormal, { ...wPinned, pinnedAt: null }]);
  const restoredRow = findProjectRow(r2, "PinnedOnly");
  assert.equal(chevronsIn(restoredRow)[0].props.name, "ChevronRight");
  assert.deepEqual(plain(restoredRow.props.accessibilityState), { expanded: false });
  assert.equal(pinBadgesIn(restoredRow).length, 0);

  // 3) Explicit Expand all clears any stale p:<leaf> fold key as well.
  const s3 = makeDynamicSidebar({
    locale: "en",
    projects: [pNormal, pLeaf],
    workspaces: [wNormal, wPinned],
    groups: [{ id: "g1", name: "Work", projects: [pNormal.ref.key, pLeaf.ref.key] }],
    collapsed: ["g:g1", "u", `p:${pNormal.ref.key}`, `p:${pLeaf.ref.key}`],
  });
  const r3 = s3.mount();
  t.after(() => s3.unmount());

  const expandBtn = r3.root.findByProps({ accessibilityLabel: "Expand all", accessibilityRole: "button" });
  await act(async () => expandBtn.props.onPress());
  assert.deepEqual(s3.collapsed, [], "Expand all clears stale leaf project fold key too");
});

test("no extra per-row useWorkspaces subscriptions; unpinning or showPinned:false immediately restores expandable row", (t) => {
  const p1 = makeProject("prj-1", "Alpha");
  const p2 = makeProject("prj-2", "Beta");
  const p3 = makeProject("prj-3", "Gamma");
  const w1 = makeWorkspace({ id: "w1", project: p1.ref, projectDisplayName: "Alpha", pinnedAt: "2026-01-01T10:00:00Z" });
  const w2 = makeWorkspace({ id: "w2", project: p2.ref, projectDisplayName: "Beta", pinnedAt: "2026-01-02T10:00:00Z" });
  const w3 = makeWorkspace({ id: "w3", project: p3.ref, projectDisplayName: "Gamma", pinnedAt: null });

  const sidebar = makeDynamicSidebar({
    locale: "en",
    projects: [p1, p2, p3],
    workspaces: [w1, w2, w3],
    groups: [{ id: "g1", name: "Work", projects: [p1.ref.key, p2.ref.key, p3.ref.key] }],
  });
  const renderer = sidebar.mount();
  t.after(() => sidebar.unmount());

  // Expected useWorkspaces calls per render:
  // GroupsList: 3 (pinned + visibleWorkspaces + every workspace's project for the manual order)
  // GroupHeader (1): 2 (useFoldedStatus + useHoldsActive)
  // UngroupedHeader (1): 2 (useFoldedStatus + useHoldsActive)
  // ProjectBlock (3): 3 each (listed workspaces + useFoldedStatus + useHoldsActive) = 9
  // Total = 16 (zero extra pinned-count or manual-order queries per project row).
  const pinnedOrderQueries = sidebar.workspaceQueries.filter((q) => q?.orderBy === "pinnedAt");
  assert.equal(pinnedOrderQueries.length, 1, "only GroupsList subscribes to pinned workspaces");
  assert.equal(sidebar.workspaceQueries.length, 16, "no extra useWorkspaces subscription added per ProjectBlock");

  // Confirm Alpha and Beta start as leaf rows with Pin badges.
  for (const name of ["Alpha", "Beta"]) {
    const row = findProjectRow(renderer, name);
    assert.equal(chevronsIn(row).length, 0, `${name} starts as leaf row when its workspace is pinned`);
    assert.equal(pinBadgesIn(row).length, 1, `${name} starts with Pin badge`);
  }

  // Switching showPinned: false immediately restores Alpha and Beta as expandable with workspaces listed.
  sidebar.setAppearance({ showPinned: false });
  for (const name of ["Alpha", "Beta"]) {
    const row = findProjectRow(renderer, name);
    assert.equal(chevronsIn(row).length, 1, `${name} restores chevron when showPinned is off`);
    assert.deepEqual(plain(row.props.accessibilityState), { expanded: true });
    assert.equal(pinBadgesIn(row).length, 0, `${name} hides leaf Pin badge when showPinned is off`);
  }
  assert.ok(renderer.root.findByProps({ accessibilityLabel: "Open w1", accessibilityRole: "button" }));
  assert.ok(renderer.root.findByProps({ accessibilityLabel: "Open w2", accessibilityRole: "button" }));
});
