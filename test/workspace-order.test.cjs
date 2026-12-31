const assert = require("node:assert/strict");
const { test } = require("node:test");
const { act } = require("react-test-renderer");
const { createLoader, makeHarness, plain, ref } = require("./helpers/loader.cjs");

const load = createLoader();
const hit = load("client/hit.ts");
const model = load("client/model.ts");

// --- client/model.ts ---

const item = (key, createdAt) => ({ ref: { key }, createdAt, lastPromptAt: null });

test("compareManual: saved order, with unsaved workspaces on top, newest first", () => {
  const items = [
    item("old", "2026-01-01T00:00:00Z"),
    item("a", "2026-01-02T00:00:00Z"),
    item("new", "2026-01-05T00:00:00Z"),
    item("b", "2026-01-03T00:00:00Z"),
    item("newer", "2026-01-06T00:00:00Z"),
  ];
  const sorted = [...items].sort(model.compareManual(["b", "old", "a"])).map((entry) => entry.ref.key);
  assert.deepEqual(sorted, ["newer", "new", "b", "old", "a"]);
  // Nothing saved yet: newest first, like the Created sort.
  const fresh = [...items].sort(model.compareManual(undefined)).map((entry) => entry.ref.key);
  assert.deepEqual(fresh, ["newer", "new", "b", "a", "old"]);
});

test("moveWorkspace moves before a row or to the end, and returns null when nothing moves", () => {
  const shown = ["w1", "w2", "w3"];
  assert.deepEqual(plain(model.moveWorkspace(shown, "w3", "w1")), ["w3", "w1", "w2"]);
  assert.deepEqual(plain(model.moveWorkspace(shown, "w1", null)), ["w2", "w3", "w1"]);
  assert.deepEqual(plain(model.moveWorkspace(shown, "w1", "w3")), ["w2", "w1", "w3"]);
  assert.equal(model.moveWorkspace(shown, "w2", "w3"), null, "already before w3");
  assert.equal(model.moveWorkspace(shown, "w3", null), null, "already last");
  assert.equal(model.moveWorkspace(shown, "w2", "w2"), null, "before itself");
  assert.equal(model.moveWorkspace(shown, "missing", "w1"), null, "unknown workspace");
  assert.equal(model.moveWorkspace(shown, "w1", "missing"), null, "unknown anchor");
});

test("savedWorkspaceOrder keeps hidden workspaces in place and drops the ones that are gone", () => {
  // First save: the screen order becomes the saved order.
  assert.deepEqual(
    plain(model.savedWorkspaceOrder(undefined, ["w3", "w2", "w1"], ["w1", "w3", "w2"], ["w1", "w2", "w3"])),
    ["w1", "w3", "w2"],
  );
  // `pinned` is hidden but still there, `gone` was archived, `new` was never saved and shows on top.
  assert.deepEqual(
    plain(
      model.savedWorkspaceOrder(
        ["w2", "pinned", "w1", "gone"],
        ["new", "w2", "w1"],
        ["w1", "new", "w2"],
        ["new", "w2", "pinned", "w1"],
      ),
    ),
    ["w1", "new", "pinned", "w2"],
  );
});

test("placeManually reorders each project inside the places its workspaces hold", () => {
  // Newest first across two projects: a1 b1 a2 b2 a3.
  const keys = ["a1", "b1", "a2", "b2", "a3"];
  const projectOf = new Map([["a1", "A"], ["a2", "A"], ["a3", "A"], ["b1", "B"], ["b2", "B"]]);
  assert.deepEqual(
    model.placeManually(keys, projectOf, { A: ["a3", "a1", "a2"], B: ["b2", "b1"] }),
    ["a3", "b2", "a1", "b1", "a2"],
  );
  // Unsaved workspaces come first in their project, newest first. Keys without a project stay put.
  assert.deepEqual(
    model.placeManually([...keys, "lone"], projectOf, { A: ["a3"] }),
    ["a1", "b1", "a2", "b2", "a3", "lone"],
  );
});

test("placeBelowParents keeps each family together where its topmost parent stood", () => {
  const place = (keys, parents) => {
    const items = keys.map((key) => ({ key }));
    const placed = model.placeBelowParents(items, new Map(Object.entries(parents)));
    return { keys: plain(placed.map((item) => item.key)), same: placed === items };
  };
  // Children keep their own order, and a child's children follow it.
  assert.deepEqual(place(["c2", "grand", "other", "c1", "parent", "last"], { c1: "parent", c2: "parent", grand: "c2" }).keys,
    ["other", "parent", "c2", "grand", "c1", "last"]);
  // A parent that is pinned or in another project is not in the list.
  assert.equal(place(["a", "b"], { a: "elsewhere" }).same, true);
  assert.equal(place(["parent", "child"], { child: "parent" }).same, true, "already in place");
  // Two workspaces whose agents started each other still show once each.
  assert.deepEqual(place(["a", "b", "own"], { a: "b", b: "a", own: "own" }).keys.sort(), ["a", "b", "own"]);
});

// --- client/hit.ts ---

const workspaceSlots = [
  { slot: { kind: "project", projectKey: "pA", groupId: "g1" }, y: 0, height: 130 },
  { slot: { kind: "workspace", workspaceKey: "w1", projectKey: "pA" }, y: 30, height: 30 },
  { slot: { kind: "workspace", workspaceKey: "w2", projectKey: "pA" }, y: 60, height: 30 },
  { slot: { kind: "workspace", workspaceKey: "w3", projectKey: "pA" }, y: 90, height: 40 },
  { slot: { kind: "project", projectKey: "pB", groupId: "g1" }, y: 130, height: 60 },
  { slot: { kind: "workspace", workspaceKey: "w4", projectKey: "pB" }, y: 160, height: 30 },
];
const draggedWorkspace = (key, shown = ["w1", "w2", "w3"]) => ({
  kind: "workspace",
  key,
  projectKey: "pA",
  label: key,
  shown,
});

test("hitTest for workspaces draws a line between rows of the same project", () => {
  // Upper half of w1: before w1.
  assert.deepEqual(plain(hit.hitTest(draggedWorkspace("w3"), workspaceSlots, 40)), {
    target: { kind: "workspace-before", projectKey: "pA", workspaceKey: "w1" },
    indicator: { kind: "line", y: 30 },
  });
  // Lower half of w1 is the gap before w2.
  assert.deepEqual(plain(hit.hitTest(draggedWorkspace("w3"), workspaceSlots, 50)), {
    target: { kind: "workspace-before", projectKey: "pA", workspaceKey: "w2" },
    indicator: { kind: "line", y: 60 },
  });
  // Lower half of the last row: the end of the project.
  assert.deepEqual(plain(hit.hitTest(draggedWorkspace("w1"), workspaceSlots, 120)), {
    target: { kind: "workspace-end", projectKey: "pA" },
    indicator: { kind: "line", y: 130 },
  });
  // Rows of another project count as the end of this one.
  assert.deepEqual(plain(hit.hitTest(draggedWorkspace("w1"), workspaceSlots, 170)), {
    target: { kind: "workspace-end", projectKey: "pA" },
    indicator: { kind: "line", y: 130 },
  });
});

test("hitTest for workspaces ignores drops that leave the order as it is", () => {
  // Around w2 itself: before w2 or before w3 changes nothing.
  assert.equal(hit.hitTest(draggedWorkspace("w2"), workspaceSlots, 65), null);
  assert.equal(hit.hitTest(draggedWorkspace("w2"), workspaceSlots, 80), null);
  // The last row dropped at the end.
  assert.equal(hit.hitTest(draggedWorkspace("w3"), workspaceSlots, 125), null);
  // A workspace with no slot, such as one that scrolled out of the list.
  assert.equal(hit.hitTest(draggedWorkspace("gone"), workspaceSlots, 40), null);
});

test("hitTest for workspaces leaves out the project's rows in another section of By status", () => {
  // w3 is in the next section, so over it w1 goes below w2, the last row of its own section.
  assert.deepEqual(plain(hit.hitTest(draggedWorkspace("w1", ["w1", "w2"]), workspaceSlots, 120)), {
    target: { kind: "workspace-end", projectKey: "pA" },
    indicator: { kind: "line", y: 90 },
  });
});

test("hitTest for projects and groups skips workspace rows inside a project", () => {
  const project = { kind: "project", key: "pB", label: "B" };
  // y 40 sits on w1, inside pA's block: the project drag still lands before pA.
  assert.deepEqual(plain(hit.hitTest(project, workspaceSlots, 40)), {
    target: { kind: "project-before", groupId: "g1", projectKey: "pA" },
    indicator: { kind: "line", y: 0 },
  });
});

// --- Sidebar: drag a workspace row ---

const pAlpha = ref("project", "host-a", "prj-alpha");
const pBeta = ref("project", "host-a", "prj-beta");

function workspace(id, title, project, createdAt, extra = {}) {
  return {
    ref: ref("workspace", "host-a", id),
    hostId: "host-a",
    project,
    pinnedAt: null,
    labels: [],
    background: false,
    branch: null,
    createdAt,
    lastPromptAt: null,
    parentAgent: null,
    indicator: "done",
    indicatorLabel: null,
    id,
    projectId: project.key,
    projectDisplayName: "",
    name: title,
    title,
    status: "done",
    statusEnteredAt: null,
    archivingAt: null,
    diffStat: null,
    ...extra,
  };
}

const wOne = workspace("w-one", "One", pAlpha, "2026-01-01T10:00:00Z");
const wTwo = workspace("w-two", "Two", pAlpha, "2026-01-02T10:00:00Z");
const wThree = workspace("w-three", "Three", pAlpha, "2026-01-03T10:00:00Z");
const wPinned = workspace("w-pinned", "Pinned", pAlpha, "2026-01-04T10:00:00Z", {
  pinnedAt: "2026-01-04T11:00:00Z",
});
const wHidden = workspace("w-hidden", "Hidden", pAlpha, "2026-01-05T10:00:00Z", { background: true });
const wOther = workspace("w-other", "Other", pBeta, "2026-01-06T10:00:00Z");

function mountSidebar(t, { appearance, workspaceOrder, agents, mode, workspaces = [wOne, wTwo, wThree, wPinned, wHidden, wOther] } = {}) {
  // Window y of each workspace's drop slot, filled in from the rendered order after mount.
  const tops = new Map();
  const harness = makeHarness({
    locale: "en",
    projects: [
      { ref: pAlpha, hostId: "host-a", displayName: "Alpha", rootPath: "/alpha", iconRevision: null },
      { ref: pBeta, hostId: "host-a", displayName: "Beta", rootPath: "/beta", iconRevision: null },
    ],
    workspaces,
    agents,
    mode,
    groups: [{ id: "g1", name: "Work", projects: [pAlpha.key, pBeta.key] }],
    appearance,
    workspaceOrder,
    // A workspace's drop slot is the View whose first child is the workspace's row.
    rowTop: (element) => tops.get([].concat(element.props.children ?? [])[0]?.props?.reference?.key),
  });
  const renderer = harness.mount();
  t.after(() => harness.unmount());
  // Rows sit 30px apart in screen order, 28px tall like every other measured View.
  const place = () => {
    tops.clear();
    projectRows(renderer).forEach((node, index) => tops.set(keyOf(node), 100 + index * 30));
  };
  place();
  return { harness, renderer, tops, place };
}

const titles = new Map([wOne, wTwo, wThree, wPinned, wHidden, wOther].map((entry) => [entry.title, entry.ref.key]));
const keyOf = (node) => titles.get(node.props.accessibilityLabel.slice("Open ".length));

function row(renderer, title) {
  return renderer.root.findByProps({ accessibilityLabel: `Open ${title}`, accessibilityRole: "button" });
}

/** Workspace rows under projects, top to bottom. Only these carry the drag hint. */
function projectRows(renderer) {
  return renderer.root.findAll(
    (node) =>
      node.type === "Pressable" &&
      String(node.props.accessibilityLabel ?? "").startsWith("Open ") &&
      node.props.accessibilityHint !== undefined,
  );
}

function projectRowTitles(renderer) {
  return projectRows(renderer).map((node) => node.props.accessibilityLabel.slice("Open ".length));
}

/** Plays a mouse drag of `title`'s row to window y `toY` through the drag surface's handlers. `meanwhile` runs before the drop. */
async function drag({ harness, renderer, tops }, title, toY, meanwhile) {
  const surface = harness.dragSurface();
  const capture = row(renderer, title).parent.props.onStartShouldSetResponderCapture;
  assert.equal(typeof capture, "function", `${title} must be draggable`);
  await act(async () => {
    surface.onStartShouldSetPanResponderCapture();
    capture();
    assert.equal(surface.onMoveShouldSetPanResponderCapture(null, { dx: 0, dy: 10 }), true);
    surface.onPanResponderGrant(null, { moveY: tops.get(titles.get(title)) + 5 });
  });
  await act(async () => {
    surface.onPanResponderMove(null, { moveY: toY });
  });
  if (meanwhile) act(meanwhile);
  await act(async () => {
    surface.onPanResponderRelease();
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

test("dragging a workspace saves the project's order and switches the sort to Manual", async (t) => {
  const sidebar = mountSidebar(t, { appearance: { workspaceSort: "created" } });
  const { harness, renderer, tops } = sidebar;
  assert.deepEqual(projectRowTitles(renderer), ["Three", "Two", "One", "Other"]);

  await drag(sidebar, "One", tops.get(wThree.ref.key) + 2);

  assert.deepEqual(harness.savedWorkspaceOrders, [
    { projects: { [pAlpha.key]: [wOne.ref.key, wThree.ref.key, wTwo.ref.key] } },
  ]);
  assert.equal(harness.savedAppearances.length, 1);
  assert.equal(harness.savedAppearances[0].workspaceSort, "manual");
  assert.equal(harness.savedGroups.length, 0, "a workspace drag must not touch groups");
});

test("Manual lists the saved order, and a drag keeps hidden workspaces in their place", async (t) => {
  const sidebar = mountSidebar(t, {
    appearance: { workspaceSort: "manual" },
    workspaceOrder: {
      [pAlpha.key]: [wTwo.ref.key, wPinned.ref.key, wOne.ref.key, wThree.ref.key, "archived-key"],
    },
  });
  // The background workspace is hidden and the pinned one shows in Pinned.
  const { harness, renderer, tops } = sidebar;
  assert.deepEqual(projectRowTitles(renderer), ["Two", "One", "Three", "Other"]);

  await drag(sidebar, "Three", tops.get(wTwo.ref.key) + 2);

  assert.deepEqual(harness.savedWorkspaceOrders, [
    { projects: { [pAlpha.key]: [wThree.ref.key, wPinned.ref.key, wTwo.ref.key, wOne.ref.key] } },
  ]);
  assert.equal(harness.savedAppearances.length, 0, "Manual is already the sort");
  assert.deepEqual(projectRowTitles(renderer), ["Three", "Two", "One", "Other"]);
});

test("a drag keeps every workspace once when one leaves the list before the drop", async (t) => {
  const five = ["a", "b", "c", "d", "e"].map((id, index) =>
    workspace(`w-${id}`, id.toUpperCase(), pAlpha, `2026-01-0${index + 1}T10:00:00Z`));
  const [a, b, c, d, e] = five.map((entry) => entry.ref.key);
  for (const entry of five) titles.set(entry.title, entry.ref.key);
  // A is dragged below C, among the three that show. Show more hides D and E.
  for (const [pinned, saved] of [[1, [c, b, a, d, e]], [3, [b, c, a, d, e]], [0, null]]) {
    const workspaces = [...five];
    const sidebar = mountSidebar(t, {
      workspaces, appearance: { workspaceSort: "manual", workspaceLimit: "3" }, workspaceOrder: { [pAlpha.key]: [a, b, c, d, e] },
    });
    await drag(sidebar, "A", sidebar.tops.get(c) + 26, () => {
      workspaces[pinned] = { ...workspaces[pinned], pinnedAt: "2026-01-06T10:00:00Z" };
      sidebar.harness.rerender();
    });
    assert.deepEqual(sidebar.harness.savedWorkspaceOrders, saved ? [{ projects: { [pAlpha.key]: saved } }] : []);
  }
});

const agentIn = (entry, parentAgent = null) => ({
  ref: ref("agent", "host-a", `agent-${entry.id}`), hostId: "host-a", id: `agent-${entry.id}`, workspace: entry.ref,
  workspaceId: entry.id, parentAgent, status: "idle", background: false, title: entry.title, provider: "codex",
  createdAt: entry.createdAt, model: null, thinkingOptionId: null,
});

test("a workspace that an agent started shows right below the one it works in", (t) => {
  // One started Three. By time, Three is on top and Two is between them.
  const agents = [agentIn(wOne), agentIn(wTwo), agentIn(wThree, agentIn(wOne).ref)];
  for (const workspaceSort of ["created", "lastPrompt", "manual"]) {
    const { renderer } = mountSidebar(t, { appearance: { workspaceSort }, agents });
    assert.deepEqual(projectRowTitles(renderer), ["Two", "One", "Three", "Other"], workspaceSort);
  }
  const byName = mountSidebar(t, { appearance: { workspaceSort: "name" }, agents: [agentIn(wTwo), agentIn(wOne, agentIn(wTwo).ref)] });
  assert.deepEqual(projectRowTitles(byName.renderer), ["Three", "Two", "One", "Other"]);
  const byStatus = mountSidebar(t, { appearance: { workspaceSort: "created" }, agents, mode: "status" });
  const inStatus = projectRowTitles(byStatus.renderer).filter((title) => title !== "Other");
  assert.deepEqual(inStatus, ["Two", "One", "Three"]);
});

test("in Manual a started workspace leaves its parent only after a move saves its place", async (t) => {
  const agents = [agentIn(wOne), agentIn(wThree, agentIn(wOne).ref)];
  const sidebar = mountSidebar(t, {
    appearance: { workspaceSort: "manual" }, agents, workspaceOrder: { [pAlpha.key]: [wOne.ref.key, wTwo.ref.key] },
  });
  const { harness, renderer, tops } = sidebar;
  assert.deepEqual(projectRowTitles(renderer), ["One", "Three", "Two", "Other"]);
  await drag(sidebar, "Three", tops.get(wTwo.ref.key) + 26);
  assert.deepEqual(harness.savedWorkspaceOrders, [
    { projects: { [pAlpha.key]: [wOne.ref.key, wTwo.ref.key, wThree.ref.key] } },
  ]);
  assert.deepEqual(projectRowTitles(renderer), ["One", "Two", "Three", "Other"]);
});

test("a workspace dropped on another project's rows goes to the end of its own project", async (t) => {
  const sidebar = mountSidebar(t, { appearance: { workspaceSort: "created" } });
  await drag(sidebar, "Three", sidebar.tops.get(wOther.ref.key) + 2);
  const { harness } = sidebar;
  assert.deepEqual(harness.savedWorkspaceOrders, [
    { projects: { [pAlpha.key]: [wTwo.ref.key, wOne.ref.key, wThree.ref.key] } },
  ]);
});

test("pinned rows cannot be dragged", (t) => {
  const { renderer } = mountSidebar(t);
  const pinned = row(renderer, "Pinned");
  assert.equal(pinned.props.accessibilityHint, undefined);
  assert.equal(pinned.parent.props.onStartShouldSetResponderCapture, undefined);
  assert.equal(row(renderer, "One").props.accessibilityHint, "Drag to reorder within the project");
});
