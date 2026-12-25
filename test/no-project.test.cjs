const assert = require("node:assert/strict");
const { test } = require("node:test");
const { act } = require("react-test-renderer");
const { makeHarness, ref, textOf } = require("./helpers/loader.cjs");

// Paseo 0.22 lists workspaces without a project: their `project` and `projectDisplayName` are null.
const pAlpha = ref("project", "host-a", "prj-alpha");

function workspace(id, title, project, createdAt, extra = {}) {
  return {
    ref: ref("workspace", "host-a", id),
    hostId: "host-a",
    project,
    projectDisplayName: project ? "Alpha" : null,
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
    name: title,
    title,
    status: "done",
    statusEnteredAt: null,
    archivingAt: null,
    diffStat: null,
    ...extra,
  };
}

function agent(id, title, owner, parentAgent = null) {
  return {
    ref: ref("agent", "host-a", id),
    hostId: "host-a",
    workspace: owner.ref,
    workspaceId: owner.id,
    parentAgent,
    id,
    title,
    status: "running",
    background: false,
    createdAt: "2026-01-01T10:00:00Z",
    requiresAttention: false,
    attentionReason: null,
  };
}

const inAlpha = workspace("w-alpha", "In Alpha", pAlpha, "2026-01-01T10:00:00Z");
const older = workspace("w-older", "Older", null, "2026-01-02T10:00:00Z");
const newer = workspace("w-newer", "Newer", null, "2026-01-03T10:00:00Z");

function mount(t, options) {
  const harness = makeHarness({
    locale: "en",
    projects: [{ ref: pAlpha, hostId: "host-a", displayName: "Alpha", rootPath: "/alpha", iconRevision: null }],
    ...options,
  });
  const renderer = harness.mount();
  t.after(() => harness.unmount());
  return renderer;
}

/** Section headings and workspace rows, top to bottom. */
function lines(renderer) {
  return renderer.root
    .findAll(
      (node) =>
        (node.type === "Text" && node.props.accessibilityRole === "header") ||
        (node.type === "Pressable" && String(node.props.accessibilityLabel ?? "").startsWith("Open ")),
    )
    .map((node) => node.props.accessibilityLabel ?? textOf(node));
}

test("By project lists workspaces without a project under No project, after the projects (#98)", (t) => {
  const renderer = mount(t, {
    workspaces: [older, inAlpha, newer],
    appearance: { workspaceSort: "created" },
  });
  assert.deepEqual(lines(renderer), ["Open In Alpha", "No project", "Open Newer", "Open Older"]);
});

test("No project follows the Manual order", (t) => {
  const renderer = mount(t, {
    workspaces: [older, inAlpha, newer],
    appearance: { workspaceSort: "manual" },
    workspaceOrder: { "no-project": [older.ref.key, newer.ref.key] },
  });
  assert.deepEqual(lines(renderer), ["Open In Alpha", "No project", "Open Older", "Open Newer"]);
});

test("the No project heading needs a workspace that is listed there", (t) => {
  const pinned = { ...older, pinnedAt: "2026-01-04T10:00:00Z" };
  const hidden = { ...newer, background: true };
  assert.deepEqual(lines(mount(t, { workspaces: [inAlpha] })), ["Open In Alpha"]);
  assert.deepEqual(lines(mount(t, { workspaces: [inAlpha, pinned, hidden] })), ["Pinned", "Open Older", "Open In Alpha"]);
});

test("By relation lists the agents of workspaces without a project", (t) => {
  const renderer = mount(t, { workspaces: [older, inAlpha], agents: [agent("a1", "Solo", older)] });
  const toggle = renderer.root.findByProps({ accessibilityLabel: "By relation", accessibilityRole: "button" });
  act(() => toggle.props.onPress());
  assert.deepEqual(lines(renderer), ["Open Solo"]);
});

test("a family of workspaces without a project reserves room for its relationship line", (t) => {
  const parent = agent("a1", "Parent", older);
  const renderer = mount(t, {
    workspaces: [older, newer],
    agents: [parent, agent("a2", "Child", newer, parent.ref)],
    appearance: { showRelations: true },
  });
  const rail = renderer.root.findAll((node) => node.props.laneCount !== undefined && node.props.sidebar)[0];
  assert.equal(rail.props.laneCount, 1);
});
