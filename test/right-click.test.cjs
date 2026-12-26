const assert = require("node:assert/strict");
const { test } = require("node:test");
const { act } = require("react-test-renderer");
const { makeHarness } = require("./helpers/loader.cjs");

/** The right mouse button opens the menu that a row's ⋯ button has, as in Paseo's own sidebar. */
const ref = (kind, hostId, id) => ({ kind, hostId, id, key: JSON.stringify([hostId, id]) });
const alpha = ref("project", "host-a", "prj-alpha");
const solo = ref("workspace", "host-a", "solo");
const shared = ref("workspace", "host-a", "shared");
const at = "2026-01-01T10:00:00Z";

const workspace = (reference, title) => ({
  ref: reference, hostId: "host-a", id: reference.id, name: title, title, project: alpha, projectId: "prj-alpha",
  projectDisplayName: "Alpha", status: "attention", indicator: "attention", indicatorLabel: null, statusEnteredAt: null,
  pinnedAt: null, labels: [], background: false, branch: null, createdAt: at, lastPromptAt: at, parentAgent: null,
  archivingAt: null, diffStat: null, kind: "local",
});
const agent = (id, home, title) => ({
  ref: ref("agent", "host-a", id), hostId: "host-a", id, workspace: home, workspaceId: home.id, parentAgent: null,
  status: "idle", background: false, createdAt: at, title, requiresAttention: false, attentionReason: null,
});

function mount(t, options = {}) {
  const harness = makeHarness({
    locale: "en",
    projects: [{ ref: alpha, hostId: "host-a", displayName: "Alpha", rootPath: "/alpha", iconRevision: null }],
    groups: [{ id: "g1", name: "Work", projects: [alpha.key] }],
    workspaces: [workspace(solo, "Solo task"), workspace(shared, "Shared place")],
    agents: [agent("a1", solo, "Solo task"), agent("a2", shared, "First of two"), agent("a3", shared, "Second of two")],
    ...options,
  });
  const { root } = harness.mount();
  t.after(() => harness.unmount());
  const button = (label) => root.find((node) => node.type === "Pressable" && node.props.accessibilityLabel === label);
  /** Right-clicks a row, the way the event travels up from what is under the pointer. */
  const rightClick = async (label, pointerType = "mouse") => {
    let prevented = false;
    let stopped = false;
    const event = {
      nativeEvent: { pointerType },
      preventDefault: () => { prevented = true; },
      stopPropagation: () => { stopped = true; },
    };
    await act(async () => {
      for (let node = button(label); node && !stopped; node = node.parent) {
        if (typeof node.type === "string") node.props.onContextMenu?.(event);
      }
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    return prevented;
  };
  const dialog = () => root.findAll((node) => node.props.title !== undefined && node.props.onOpenChange)[0]?.props.title;
  return { ...harness, root, rightClick, dialog };
}

for (const [mode, label, title] of [
  ["project", "Collapse Work", "Work"],
  ["project", "Collapse Alpha", "Alpha"],
  ["project", "Open Solo task", "Solo task"],
  ["status", "Collapse Alpha", "Alpha"],
  ["status", "Open Solo task", "Solo task"],
  ["relation", "Open Solo task", "Solo task"],
]) {
  test(`By ${mode}: a right-click on “${label}” opens the menu, in place of the browser's`, async (t) => {
    const { rightClick, dialog, root, openedWorkspaces, openedAgents } = mount(t, { mode });
    assert.equal(dialog(), undefined);
    assert.equal(await rightClick(label), true);
    assert.equal(dialog(), title);
    assert.ok(root.findByProps({ accessibilityLabel: label }), "the row neither folds nor opens");
    assert.deepEqual([...openedWorkspaces, ...openedAgents], []);
  });
}

test("By relation: an agent that shares its workspace has no menu, so the browser keeps its own", async (t) => {
  const { rightClick, dialog } = mount(t, { mode: "relation" });
  assert.equal(await rightClick("Open First of two"), false);
  assert.equal(dialog(), undefined);
});

test("a long press in a phone's browser still picks the row up instead of opening the menu", async (t) => {
  const { rightClick, dialog } = mount(t);
  assert.equal(await rightClick("Open Solo task", "touch"), false);
  assert.equal(dialog(), undefined);
});

test("the phone and tablet apps have no right-click", (t) => {
  const { root } = mount(t, { platform: "ios" });
  assert.equal(root.findAll((node) => node.props.onContextMenu !== undefined).length, 0);
});
