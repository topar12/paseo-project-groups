const assert = require("node:assert/strict");
const { test } = require("node:test");
const { act } = require("react-test-renderer");
const { makeHarness, textOf } = require("./helpers/loader.cjs");

/** The Order row of the ⋯ menus: what a drag does, one step at a time, without a drag. */
const ref = (kind, hostId, id) => ({ kind, hostId, id, key: JSON.stringify([hostId, id]) });
const [alpha, beta, gamma, loose, solo, under] = ["alpha", "beta", "gamma", "loose", "solo", "under"]
  .map((id) => ref("project", "host-a", id));
const place = (id) => ref("workspace", "host-a", id);

const workspace = (id, project, index, more = {}) => ({
  ref: place(id), hostId: "host-a", id, name: id, title: id, project, projectId: project?.id ?? null,
  projectDisplayName: project?.id ?? null, status: "attention", indicator: "attention", indicatorLabel: null,
  statusEnteredAt: null, pinnedAt: null, labels: [], background: false, branch: null,
  createdAt: `2026-01-0${index}T10:00:00Z`, lastPromptAt: null, parentAgent: null, archivingAt: null, diffStat: null,
  kind: "local", ...more,
});
const agentOf = (item) => ({
  ref: ref("agent", "host-a", `a-${item.id}`), hostId: "host-a", id: `a-${item.id}`, workspace: item.ref,
  workspaceId: item.id, parentAgent: null, status: "idle", background: false, createdAt: item.createdAt, title: item.id,
  requiresAttention: false, attentionReason: null,
});

function mount(t, options = {}) {
  const workspaces = [
    workspace("one", alpha, 1), workspace("two", alpha, 2), workspace("three", alpha, 3),
    workspace("pinned", alpha, 4, { pinnedAt: "2026-01-05T10:00:00Z" }), workspace("only", beta, 5),
  ];
  const harness = makeHarness({
    locale: "en",
    projects: [alpha, beta, gamma, loose, solo, under].map((item) => ({
      ref: item, hostId: "host-a", displayName: item.id, rootPath: `/${item.id}`, iconRevision: null,
    })),
    groups: [
      { id: "g1", name: "First", projects: [alpha.key, beta.key, gamma.key] },
      { id: "g2", name: "Second", projects: [solo.key] },
      { id: "g3", name: "Third", projects: [] },
    ],
    parents: { [under.key]: alpha.key },
    workspaces,
    agents: workspaces.map(agentOf),
    appearance: { workspaceSort: "manual" },
    workspaceOrder: { [alpha.key]: ["one", "two", "three"].map((id) => place(id).key) },
    compact: true,
    ...options,
  });
  const { root } = harness.mount();
  t.after(() => harness.unmount());
  const button = (label) => root.findAll((node) => node.type === "Pressable" && node.props.accessibilityLabel === label)[0];
  const press = (label) => act(async () => {
    button(label).props.onPress?.();
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  /** Opens a row's menu with a right-click, which every view has. */
  const menu = (label) => act(async () => {
    let row = button(label);
    while (row && !(typeof row.type === "string" && row.props.onContextMenu)) row = row.parent;
    row.props.onContextMenu({ nativeEvent: {}, preventDefault() {}, stopPropagation() {} });
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  /** The place the menu shows, such as "2 / 3". Null without an Order row. */
  const shown = () => {
    const text = root.findAll((node) => node.type === "Text" && node.props["aria-live"] === "polite")[0];
    return text ? textOf(text) : null;
  };
  return { ...harness, root, button, press, menu, shown };
}

const idsOf = (keys) => keys.map((key) => JSON.parse(key)[1]);

test("a group moves up and down past its neighbour, and the menu stays open", async (t) => {
  const { menu, press, shown, savedGroups } = mount(t);
  const last = () => savedGroups.at(-1).groups.map((group) => group.id);
  await menu("Collapse Second");
  assert.equal(shown(), "2 / 3");
  await press("Move up");
  assert.deepEqual(last(), ["g2", "g1", "g3"]);
  assert.equal(shown(), "1 / 3");
  await press("Move down");
  await press("Move down");
  assert.deepEqual(last(), ["g1", "g3", "g2"]);
  assert.equal(shown(), "3 / 3");
});

test("an arrow at the end of the list does nothing and keeps the keyboard's focus", async (t) => {
  const { menu, press, button, savedGroups } = mount(t);
  await menu("Collapse First");
  await press("Move up");
  assert.deepEqual(savedGroups, []);
  assert.deepEqual({ ...button("Move up").props.accessibilityState }, { disabled: true });
  assert.equal(button("Move up").props.disabled, undefined, "a browser would drop the focus of a disabled button");
  assert.deepEqual({ ...button("Move down").props.accessibilityState }, { disabled: false });
});

test("a project moves within its group", async (t) => {
  const { menu, press, shown, savedGroups } = mount(t);
  await menu("Collapse alpha");
  assert.equal(shown(), "1 / 3");
  await press("Move down");
  assert.deepEqual(idsOf(savedGroups.at(-1).groups[0].projects), ["beta", "alpha", "gamma"]);
  assert.equal(shown(), "2 / 3");
  await press("Move down");
  assert.deepEqual(idsOf(savedGroups.at(-1).groups[0].projects), ["beta", "gamma", "alpha"]);
  await press("Move up");
  assert.deepEqual(idsOf(savedGroups.at(-1).groups[0].projects), ["beta", "alpha", "gamma"]);
  assert.deepEqual(savedGroups.at(-1).parents, { [under.key]: alpha.key }, "its sub-projects stay under it");
});

for (const mode of ["project", "status"]) {
  test(`By ${mode}: a workspace moves within its project`, async (t) => {
    const { menu, press, shown, savedWorkspaceOrders } = mount(t, { mode });
    const last = () => idsOf(savedWorkspaceOrders.at(-1).projects[alpha.key]).filter((id) => id !== "pinned");
    await menu("Open two");
    assert.equal(shown(), "2 / 3");
    await press("Move down");
    assert.deepEqual(last(), ["one", "three", "two"]);
    assert.equal(shown(), "3 / 3");
    await press("Move up");
    await press("Move up");
    assert.deepEqual(last(), ["two", "one", "three"]);
  });
}

test("moving a workspace switches another sort to Manual, as a drag does", async (t) => {
  const { menu, press, savedAppearances, savedWorkspaceOrders } = mount(t, { appearance: { workspaceSort: "name" } });
  await menu("Open three");
  await press("Move up");
  assert.equal(savedAppearances.at(-1).workspaceSort, "manual");
  // By name the project lists one, three, two.
  assert.deepEqual(idsOf(savedWorkspaceOrders.at(-1).projects[alpha.key]).filter((id) => id !== "pinned"), ["three", "one", "two"]);
});

test("there is no Order row where nothing can be moved", async (t) => {
  for (const [row, options] of [
    ["Open only", {}], // the only workspace of its project
    ["Open pinned", {}], // pinned rows keep their pin order
    ["loose", {}], // Ungrouped sorts by name
    ["solo", {}], // the only project of its group
    ["under", {}], // a sub-project
    ["Open two", { mode: "relation" }], // a tree of agents, not a project's list
    ["Collapse alpha", { mode: "status" }], // sections put projects by status
  ]) {
    const { menu, shown, root } = mount(t, options);
    await menu(row);
    assert.ok(root.findAll((node) => node.props.title !== undefined && node.props.onOpenChange).length, `${row} opens its menu`);
    assert.equal(shown(), null, row);
  }
});
