const assert = require("node:assert/strict");
const test = require("node:test");
const React = require("react");
const { act, create } = require("react-test-renderer");
const {
  colors,
  createLoader,
  fills,
  flattenStyle,
  ref,
  textOf,
  theme,
} = require("./helpers/loader.cjs");

function readySettings(revision, values, save = async () => true) {
  return {
    status: "ready",
    revision,
    values,
    saving: false,
    saveError: null,
    save,
    reset: async () => true,
    reload: async () => {},
  };
}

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

/** The app's list hooks and TanStack Query's `useQueries` return the same object until the content changes. */
function useKept(value) {
  const kept = React.useRef(value);
  if (JSON.stringify(value) !== JSON.stringify(kept.current)) kept.current = value;
  return kept.current;
}

function makeProject(hostId, id, displayName = id) {
  return {
    ref: ref("project", hostId, id),
    hostId,
    id,
    displayName,
    rootPath: `/repo/${id}`,
  };
}

function makeWorkspace(hostId, id, projectRef, overrides = {}) {
  const indicator = overrides.indicator ?? "done";
  return {
    ref: ref("workspace", hostId, id),
    hostId,
    id,
    project: projectRef,
    title: overrides.title ?? id,
    name: overrides.name ?? id,
    indicator,
    status: overrides.status ?? indicator,
    indicatorLabel: overrides.indicatorLabel ?? "",
    diffStat: overrides.diffStat ?? null,
    branch: overrides.branch ?? null,
    labels: overrides.labels ?? [],
    pinnedAt: overrides.pinnedAt ?? null,
    background: overrides.background ?? false,
    archivingAt: overrides.archivingAt ?? null,
    statusEnteredAt: overrides.statusEnteredAt ?? null,
    createdAt: overrides.createdAt ?? "2026-01-01T00:00:00.000Z",
    lastPromptAt: overrides.lastPromptAt ?? "2026-01-01T00:00:00.000Z",
    ...overrides,
  };
}

function makeAgent(hostId, id, workspaceRef, parentRef = null, overrides = {}) {
  return {
    ref: ref("agent", hostId, id),
    hostId,
    id,
    workspace: workspaceRef,
    parentAgent: parentRef,
    title: overrides.title ?? id,
    name: overrides.name ?? id,
    background: overrides.background ?? false,
    status: overrides.status ?? "idle",
    hasPendingPermission: overrides.hasPendingPermission ?? false,
    createdAt: overrides.createdAt ?? "2026-01-01T00:00:00.000Z",
    ...overrides,
  };
}

function createPerfHarness({
  projects = [],
  workspaces = [],
  agents = [],
  groups = [],
  parents = {},
  collapsed = [],
  mode = "project",
  appearance = {},
  activeWorkspace = null,
  activeAgent = null,
  labelCatalogByHost = {},
  globals = {},
} = {}) {
  const workspaceHookCounts = new Map();
  const labelQueryCalls = [];
  let settingsReads = 0;
  let layout = { revision: 1, values: { collapsed, mode } };

  const projectMap = new Map(projects.map((p) => [p.ref.key, p]));
  const workspaceMap = new Map(workspaces.map((w) => [w.ref.key, w]));
  const agentMap = new Map(agents.map((a) => [a.ref.key, a]));

  const sdkClient = {
    useTranslation: () => ({ locale: "en" }),
    useSettings: (doc) => {
      settingsReads += 1;
      if (doc.id === "groups") return readySettings("g1", { groups, parents });
      if (doc.id === "layout") {
        return readySettings(`l${layout.revision}`, { ...layout.values }, async (values) => {
          layout = { revision: layout.revision + 1, values };
          show();
          return true;
        });
      }
      if (doc.id === "decorations") return readySettings("d1", { groups: {}, projects: {}, workspaces: {} });
      return readySettings("a1", doc.schema.parse(appearance));
    },
    useHosts: () => [{ serverId: "host-a", label: "Local Mac", status: "online" }],
    useProjects: (query) => useKept(queryItems(projects, query)),
    useWorkspaces: (query) => useKept(queryItems(workspaces, query)),
    useAgents: (query) => useKept(queryItems(agents, query)),
    useProject: (projectRef, selector) => {
      const snap = projectMap.get(projectRef.key) ?? null;
      return snap && selector ? selector(snap) : snap;
    },
    useWorkspace: (wsRef, selector) => {
      const key = typeof wsRef === "string" ? wsRef : wsRef.key;
      workspaceHookCounts.set(key, (workspaceHookCounts.get(key) ?? 0) + 1);
      const snap = workspaceMap.get(key) ?? null;
      return snap && selector ? selector(snap) : snap;
    },
    useAgent: (agentRef, selector) => {
      const key = typeof agentRef === "string" ? agentRef : agentRef.key;
      const snap = agentMap.get(key) ?? null;
      return snap && selector ? selector(snap) : snap;
    },
    useRpc: (rpcDef) => async (payload) => {
      if (rpcDef?.name === "labels.list") {
        const labels = labelCatalogByHost[payload.hostId] ?? null;
        return { labels };
      }
      return {};
    },
    usePaseo: () => ({}),
  };

  const reactQuery = {
    useQuery: (opts) => {
      const key = opts?.queryKey ?? [];
      if (key[0] === "project-groups" && key[1] === "labels") {
        labelQueryCalls.push({ hostId: key[2] });
        if (typeof opts.queryFn === "function") void opts.queryFn();
        const labels = labelCatalogByHost[key[2]] ?? null;
        return { data: labels ? { labels } : undefined, isLoading: false, refetch: async () => {} };
      }
      return { data: undefined, isLoading: false, refetch: async () => {} };
    },
    useQueries: ({ combine }) => useKept(combine([])),
    useQueryClient: () => ({ invalidateQueries: async () => {} }),
  };

  const load = createLoader(
    {
      "@getpaseo/plugin/client": sdkClient,
      "@tanstack/react-query": reactQuery,
    },
    globals,
  );
  let SidebarView;
  load("index.client.tsx").default({
    addSettingsScreen: () => () => {},
    addSidebarView: ({ Component }) => {
      SidebarView = Component;
      return () => {};
    },
  });

  const viewProps = {
    theme,
    layout: { compact: false, platform: "web" },
    active: { workspace: activeWorkspace, agent: activeAgent },
    navigation: {
      openWorkspace: () => {},
      openAgent: () => {},
      openTerminal: () => {},
      openProject: () => {},
    },
    dismiss: () => {},
  };

  let viewCounter = 0;
  const createNodeMock = (element) => {
    if (element.type === "ScrollView") return { scrollTo: () => {} };
    if (element.type === "View") {
      const y = viewCounter++ * 28;
      return {
        measureLayout: (_rel, ok) => ok(0, y, 280, 28),
        measureInWindow: (cb) => cb(0, y, 280, 28),
        getBoundingClientRect: () => ({ top: 100 + y, height: 28 }),
        addEventListener: () => {},
        removeEventListener: () => {},
        querySelectorAll: () => [],
      };
    }
    return {};
  };

  let renderer;
  const show = (props = {}) => {
    Object.assign(viewProps, props);
    renderer.update(React.createElement(SidebarView, viewProps));
  };
  return {
    load,
    mount() {
      act(() => {
        renderer = create(React.createElement(SidebarView, viewProps), { createNodeMock });
      });
      return renderer;
    },
    /** The app draws the view again, with these props changed. */
    show: (props) => act(() => show(props)),
    press: (label) =>
      act(async () => {
        renderer.root.findByProps({ accessibilityRole: "button", accessibilityLabel: label }).props.onPress();
      }),
    /** Titles of the workspace rows drawn since `resetCounts`. */
    drawn: () => workspaces.filter(({ ref: { key } }) => workspaceHookCounts.has(key)).map(({ title }) => title),
    unmount() {
      if (renderer) act(() => renderer.unmount());
    },
    resetCounts() {
      workspaceHookCounts.clear();
      labelQueryCalls.length = 0;
    },
    workspaceHookCounts,
    labelQueryCalls,
    settingsReads: () => settingsReads,
  };
}

test("the settings are read for the view, not again in every row", () => {
  const readsWith = (count) => {
    const project = makeProject("host-a", "p1", "Main");
    const workspaces = Array.from({ length: count }, (_, i) => makeWorkspace("host-a", `w${i}`, project.ref));
    const harness = createPerfHarness({ projects: [project], workspaces });
    harness.mount();
    harness.unmount();
    return harness.settingsReads();
  };
  assert.equal(readsWith(40), readsWith(1));
});

/** Four projects with ten workspaces each. "Workspace 11" and "Workspace 31" are children of "Workspace 1". */
function fourProjects(t, options) {
  const projects = ["Alpha", "Beta", "Gamma", "Delta"].map((name) => makeProject("host-a", name.toLowerCase(), name));
  const workspaces = Array.from({ length: 40 }, (_, i) =>
    makeWorkspace("host-a", `w${i}`, projects[Math.floor(i / 10)].ref, { title: `Workspace ${i}` }));
  const parent = makeAgent("host-a", "a1", workspaces[1].ref, null, { title: "Workspace 1" });
  const agents = workspaces.map((item, i) =>
    i === 1 ? parent : makeAgent("host-a", `a${i}`, item.ref, i === 11 || i === 31 ? parent.ref : null, { title: item.title }));
  const harness = createPerfHarness({ projects, workspaces, agents, activeWorkspace: workspaces[5].ref, ...options });
  const { root } = harness.mount();
  t.after(() => harness.unmount());
  harness.resetCounts();
  const active = (i) => ({ workspace: workspaces[i].ref, agent: null });
  return { harness, root, active };
}

for (const mode of ["project", "relation"]) {
  test(`opening another workspace draws only the rows that look different (${mode})`, (t) => {
    const { harness, active } = fourProjects(t, { mode });
    harness.show({ active: active(22) });
    assert.deepEqual(harness.drawn(), ["Workspace 5", "Workspace 22"]);
    harness.resetCounts();
    // An open parent highlights its children too.
    harness.show({ active: active(1) });
    assert.deepEqual(harness.drawn(), ["Workspace 1", "Workspace 11", "Workspace 22", "Workspace 31"]);
  });

  test(`an equal theme in a new object draws no row (${mode})`, (t) => {
    const { harness } = fourProjects(t, { mode });
    harness.show({ theme: { colors: { ...theme.colors } } });
    assert.deepEqual(harness.drawn(), []);
    harness.show({ theme: { colors: { ...theme.colors, foreground: "#000000" } } });
    assert.equal(harness.drawn().length, 40);
  });

  test(`a row that was not drawn again still does what the latest props say (${mode})`, async (t) => {
    const { harness } = fourProjects(t, { mode });
    const opened = [];
    const open = (reference) => opened.push(reference.id);
    harness.show({ navigation: { openWorkspace: open, openAgent: open, openTerminal() {}, openProject: open } });
    assert.deepEqual(harness.drawn(), []);
    await harness.press("Open Workspace 7");
    await harness.press("Open Workspace 11");
    assert.deepEqual(opened, mode === "project" ? ["w7", "a11"] : ["a7", "a11"]);
  });
}

test("folding a project leaves the rows of the other projects alone", async (t) => {
  const { harness } = fourProjects(t);
  await harness.press("Collapse Beta");
  // The line to "Workspace 11" now ends at the folded project; no row changes its look.
  assert.deepEqual(harness.drawn(), []);
  await harness.press("Expand Beta");
  assert.deepEqual(harness.drawn(), Array.from({ length: 10 }, (_, i) => `Workspace ${i + 10}`));
});

test("hovering a related workspace isolates re-renders from unrelated rows, avoids adjacent-row flicker, and cleans up on unmount", () => {
  const p1 = makeProject("host-a", "p1", "Main");
  const workspaces = [];
  const agents = [];

  // Family 1: w0 -> w1; Family 2: w2 -> w3; Standalone: w4..w79 (76 rows).
  for (let i = 0; i < 80; i += 1) {
    const ws = makeWorkspace("host-a", `w${i}`, p1.ref, { title: `Workspace ${i}` });
    workspaces.push(ws);
  }
  const a0 = makeAgent("host-a", "a0", workspaces[0].ref, null);
  const a1 = makeAgent("host-a", "a1", workspaces[1].ref, a0.ref);
  const a2 = makeAgent("host-a", "a2", workspaces[2].ref, null);
  const a3 = makeAgent("host-a", "a3", workspaces[3].ref, a2.ref);
  agents.push(a0, a1, a2, a3);

  const harness = createPerfHarness({
    projects: [p1],
    workspaces,
    agents,
    appearance: { showRelations: true },
  });

  const renderer = harness.mount();
  const findRow = (title) =>
    renderer.root.find(
      (node) => node.type === "Pressable" && node.props.accessibilityLabel === `Open ${title}`,
    );

  // Clear counts after initial mount.
  harness.resetCounts();

  // Hover row in Family 1 (w0).
  act(() => {
    findRow("Workspace 0").props.onHoverIn();
  });

  // Family 1 rows are highlighted.
  assert.equal(flattenStyle(findRow("Workspace 0").props.style).backgroundColor, fills.related);
  assert.equal(flattenStyle(findRow("Workspace 1").props.style).backgroundColor, fills.related);
  assert.equal(flattenStyle(findRow("Workspace 2").props.style).backgroundColor, undefined);
  assert.equal(flattenStyle(findRow("Workspace 3").props.style).backgroundColor, undefined);

  // Zero re-renders on all 76 standalone rows and on Family 2 rows (w2, w3).
  for (let i = 2; i < 80; i += 1) {
    const key = workspaces[i].ref.key;
    assert.equal(
      harness.workspaceHookCounts.get(key) ?? 0,
      0,
      `Unrelated workspace ${key} should not re-render when hovering Family 1`,
    );
  }

  // Adjacent-row transition: Workspace 2's onHoverIn fires BEFORE Workspace 0's onHoverOut.
  act(() => {
    findRow("Workspace 2").props.onHoverIn();
    findRow("Workspace 0").props.onHoverOut();
  });

  // Family 2 stays highlighted (Workspace 0's stale unhover must NOT clear Workspace 2's hover).
  assert.equal(flattenStyle(findRow("Workspace 2").props.style).backgroundColor, fills.related);
  assert.equal(flattenStyle(findRow("Workspace 3").props.style).backgroundColor, fills.related);
  assert.equal(flattenStyle(findRow("Workspace 0").props.style).backgroundColor, undefined);
  assert.equal(flattenStyle(findRow("Workspace 1").props.style).backgroundColor, undefined);

  harness.unmount();

  // Unmounting a hovered related row cleans up hoverStore so stale keys are not left behind.
  const { createRelationshipHoverStore, RelationshipWorkspace } = harness.load("client/relationships.tsx");
  const { agentRelationships } = harness.load("client/relationship-model.ts");
  const hoverStore = createRelationshipHoverStore();
  const model = agentRelationships([
    { key: `w:${workspaces[0].ref.key}`, title: null, color: null, items: [a0.ref] },
    { key: `w:${workspaces[1].ref.key}`, title: null, color: null, items: [a1.ref] },
    { key: `a:${a0.ref.key}`, title: null, color: null, items: [a1.ref] },
  ]);
  const sidebar = {
    view: {
      theme,
      layout: { compact: false, platform: "web" },
      active: { workspace: null, agent: null },
      navigation: { openWorkspace: () => {}, openAgent: () => {}, openTerminal: () => {}, openProject: () => {} },
      dismiss: () => {},
    },
    model,
    activeAgentKey: null,
    hoverStore,
    foldedAgents: new Map(),
    foldedFamilies: new Map(),
    open: () => {},
    register: () => {},
    refresh: () => {},
    refreshSync: () => {},
  };
  let rowRenderer;
  act(() => {
    rowRenderer = create(
      React.createElement(RelationshipWorkspace, {
        reference: workspaces[0].ref,
        indent: 18,
        sidebar,
        onMenu: () => {},
      }),
    );
  });
  act(() => {
    rowRenderer.root
      .find((node) => node.type === "Pressable" && node.props.accessibilityLabel === "Open Workspace 0")
      .props.onHoverIn();
  });
  assert.equal(hoverStore.getSnapshot(), a0.ref.key);
  act(() => {
    rowRenderer.unmount();
  });
  assert.equal(hoverStore.getSnapshot(), null, "Unmounting a hovered row must clear its key from hoverStore");
});

test("60 idle (>7d) workspaces without labels create 0 setInterval timers and 0 labels.list queries", () => {
  const intervals = new Map();
  let nextId = 1;
  let setIntervalCalls = 0;
  let clearIntervalCalls = 0;

  const p1 = makeProject("host-a", "p1", "Archive");
  const tenDaysAgo = new Date(Date.now() - 10 * 24 * 60 * 60 * 1000).toISOString();
  const workspaces = Array.from({ length: 60 }, (_, i) =>
    makeWorkspace("host-a", `old-${i}`, p1.ref, {
      title: `Old ${i}`,
      branch: `feat/old-${i}`,
      labels: [],
      statusEnteredAt: tenDaysAgo,
    }),
  );

  const harness = createPerfHarness({
    projects: [p1],
    workspaces,
    appearance: {
      showRelations: false,
      rowTrailing: "timestamp",
      showBranch: true,
      showLabels: true,
    },
    globals: {
      setInterval: (fn, ms) => {
        setIntervalCalls += 1;
        const id = nextId++;
        intervals.set(id, { fn, ms });
        return id;
      },
      clearInterval: (id) => {
        clearIntervalCalls += 1;
        intervals.delete(id);
      },
    },
  });

  harness.mount();
  assert.equal(setIntervalCalls, 0, "Workspaces >= 7 days old must not start any setInterval timer");
  assert.equal(intervals.size, 0);
  assert.equal(
    harness.labelQueryCalls.length,
    0,
    "Branch-only workspaces with empty labels must not invoke useLabelCatalog / labels.list",
  );
  harness.unmount();
  assert.equal(clearIntervalCalls, 0);
});

test("60 recent (<7d) workspaces share exactly 1 minute setInterval timer and clean it up on unmount", () => {
  const intervals = new Map();
  let nextId = 1;
  let setIntervalCalls = 0;
  let clearIntervalCalls = 0;
  let fakeNow = Date.parse("2026-06-01T12:00:00.000Z");

  const FakeDate = class extends Date {
    constructor(...args) {
      if (args.length === 0) super(fakeNow);
      else super(...args);
    }
    static now() {
      return fakeNow;
    }
  };

  const p1 = makeProject("host-a", "p1", "Active");
  const twoMinutesAgo = new Date(fakeNow - 2 * 60 * 1000).toISOString();
  const workspaces = Array.from({ length: 60 }, (_, i) =>
    makeWorkspace("host-a", `recent-${i}`, p1.ref, {
      title: `Recent ${i}`,
      statusEnteredAt: twoMinutesAgo,
    }),
  );

  const harness = createPerfHarness({
    projects: [p1],
    workspaces,
    appearance: { showRelations: false, rowTrailing: "timestamp" },
    globals: {
      Date: FakeDate,
      setInterval: (fn, ms) => {
        setIntervalCalls += 1;
        const id = nextId++;
        intervals.set(id, { fn, ms });
        return id;
      },
      clearInterval: (id) => {
        clearIntervalCalls += 1;
        intervals.delete(id);
      },
    },
  });

  const renderer = harness.mount();
  assert.equal(setIntervalCalls, 1, "All 60 recent TimeAgo instances must share exactly 1 setInterval");
  assert.equal(intervals.size, 1);
  const [{ fn: tick, ms }] = [...intervals.values()];
  assert.equal(ms, 60_000);
  assert.ok(textOf(renderer.toJSON()).includes("2m"));

  // Advance clock by 5 minutes and fire the single shared timer.
  fakeNow += 5 * 60 * 1000;
  act(() => {
    tick();
  });
  assert.ok(textOf(renderer.toJSON()).includes("7m"), "Shared timer tick should update all TimeAgo rows");

  harness.unmount();
  assert.equal(clearIntervalCalls, 1, "Unmounting last TimeAgo must clear the shared timer once");
  assert.equal(intervals.size, 0);
});

test("multi-root workspace switches highlight and ChildBadge on child hover without re-rendering unrelated rows", () => {
  const p1 = makeProject("host-a", "p1", "Multi");
  const wMulti = makeWorkspace("host-a", "w-multi", p1.ref, { title: "Multi Root" });
  const wChildA1 = makeWorkspace("host-a", "w-a1", p1.ref, { title: "Child A1" });
  const wChildA2 = makeWorkspace("host-a", "w-a2", p1.ref, { title: "Child A2" });
  const wChildB1 = makeWorkspace("host-a", "w-b1", p1.ref, { title: "Child B1" });
  const wOtherRoot = makeWorkspace("host-a", "w-other-root", p1.ref, { title: "Other Root" });
  const wOtherChild = makeWorkspace("host-a", "w-other-child", p1.ref, { title: "Other Child" });
  const wStandalone = makeWorkspace("host-a", "w-standalone", p1.ref, { title: "Standalone" });

  const rootA = makeAgent("host-a", "root-a", wMulti.ref, null);
  const rootB = makeAgent("host-a", "root-b", wMulti.ref, null);
  const childA1 = makeAgent("host-a", "child-a1", wChildA1.ref, rootA.ref);
  const childA2 = makeAgent("host-a", "child-a2", wChildA2.ref, rootA.ref);
  const childB1 = makeAgent("host-a", "child-b1", wChildB1.ref, rootB.ref);
  const otherRoot = makeAgent("host-a", "other-root", wOtherRoot.ref, null);
  const otherChild = makeAgent("host-a", "other-child", wOtherChild.ref, otherRoot.ref);

  const harness = createPerfHarness({
    projects: [p1],
    workspaces: [wMulti, wChildA1, wChildA2, wChildB1, wOtherRoot, wOtherChild, wStandalone],
    agents: [rootA, rootB, childA1, childA2, childB1, otherRoot, otherChild],
    activeAgent: rootB.ref,
    appearance: { showRelations: true },
  });

  const { familyColor } = harness.load("client/relationship-rail.tsx");
  /** The number on a highlighted badge: the family's color, made readable on the pill. */
  const numberColor = (key) => colors.ink(theme, familyColor(key), { filled: true, tint: 0.12 });
  const renderer = harness.mount();
  const findRow = (title) =>
    renderer.root.find(
      (node) => node.type === "Pressable" && node.props.accessibilityLabel === `Open ${title}`,
    );
  const findBadge = (row) =>
    row.find((node) => node.type === "View" && node.props.accessibilityRole === "text");

  // Initially activeAgent=rootB highlights Multi Root with rootB's count (1) and family color.
  const multiRowInitial = findRow("Multi Root");
  assert.equal(flattenStyle(multiRowInitial.props.style).backgroundColor, fills.related);
  assert.equal(textOf(findBadge(multiRowInitial)), "1");
  assert.equal(
    flattenStyle(findBadge(multiRowInitial).find((n) => n.type === "Text").props.style).color,
    numberColor(rootB.ref.key),
  );

  harness.resetCounts();

  // Hover Child A1 (belongs to rootA): Multi Root switches highlight, count (2), and color to rootA.
  act(() => {
    findRow("Child A1").props.onHoverIn();
  });

  const multiRowAfterHoverA = findRow("Multi Root");
  assert.equal(flattenStyle(multiRowAfterHoverA.props.style).backgroundColor, fills.related);
  assert.equal(flattenStyle(findRow("Child A1").props.style).backgroundColor, fills.related);
  assert.equal(flattenStyle(findRow("Child A2").props.style).backgroundColor, fills.related);
  assert.equal(flattenStyle(findRow("Child B1").props.style).backgroundColor, undefined);
  assert.equal(textOf(findBadge(multiRowAfterHoverA)), "2");
  assert.equal(
    flattenStyle(findBadge(multiRowAfterHoverA).find((n) => n.type === "Text").props.style).color,
    numberColor(rootA.ref.key),
  );

  // Unrelated standalone and unrelated family rows must not re-render.
  assert.equal(harness.workspaceHookCounts.get(wStandalone.ref.key) ?? 0, 0);
  assert.equal(harness.workspaceHookCounts.get(wOtherRoot.ref.key) ?? 0, 0);
  assert.equal(harness.workspaceHookCounts.get(wOtherChild.ref.key) ?? 0, 0);

  harness.resetCounts();

  // Hover unrelated family: Multi Root clears highlight, standalone still never re-renders.
  act(() => {
    findRow("Other Root").props.onHoverIn();
    findRow("Child A1").props.onHoverOut();
  });

  assert.equal(flattenStyle(findRow("Other Root").props.style).backgroundColor, fills.related);
  assert.equal(flattenStyle(findRow("Other Child").props.style).backgroundColor, fills.related);
  assert.equal(flattenStyle(findRow("Multi Root").props.style).backgroundColor, undefined);
  assert.equal(harness.workspaceHookCounts.get(wStandalone.ref.key) ?? 0, 0);

  // Unhover unrelated family: falls back to activeAgent=rootB.
  act(() => {
    findRow("Other Root").props.onHoverOut();
  });

  const multiRowRestored = findRow("Multi Root");
  assert.equal(flattenStyle(multiRowRestored.props.style).backgroundColor, fills.related);
  assert.equal(textOf(findBadge(multiRowRestored)), "1");
  assert.equal(
    flattenStyle(findBadge(multiRowRestored).find((n) => n.type === "Text").props.style).color,
    numberColor(rootB.ref.key),
  );

  harness.unmount();
});

test("hovering a folded project highlights its family without re-rendering unrelated rows", () => {
  const [open, folded] = [makeProject("host-a", "p1", "Main"), makeProject("host-a", "p2", "Folded")];
  const workspaces = Array.from({ length: 40 }, (_, i) =>
    makeWorkspace("host-a", `w${i}`, i === 1 ? folded.ref : open.ref, { title: `Workspace ${i}` }));
  const parent = makeAgent("host-a", "a0", workspaces[0].ref, null);
  const harness = createPerfHarness({
    projects: [open, folded],
    workspaces,
    agents: [parent, makeAgent("host-a", "a1", workspaces[1].ref, parent.ref)],
    collapsed: [`p:${folded.ref.key}`],
    appearance: { showRelations: true },
  });
  const renderer = harness.mount();
  const findRow = (label) => renderer.root.find(
    (node) => node.type === "Pressable" && node.props.accessibilityLabel === label,
  );
  harness.resetCounts();
  act(() => findRow("Expand Folded").props.onHoverIn());
  assert.equal(flattenStyle(findRow("Open Workspace 0").props.style).backgroundColor, fills.related);
  for (const { ref: { key } } of workspaces.slice(2)) assert.equal(harness.workspaceHookCounts.get(key) ?? 0, 0, key);
  harness.unmount();
});
