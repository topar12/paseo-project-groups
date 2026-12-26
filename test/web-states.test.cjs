const assert = require("node:assert/strict");
const { test } = require("node:test");
const { act } = require("react-test-renderer");
const { hoverRows, makeHarness } = require("./helpers/loader.cjs");

/** What a browser's screen reader and the arrow keys know about a row. react-native-web drops `accessibilityState`. */
const ref = (kind, hostId, id) => ({ kind, hostId, id, key: JSON.stringify([hostId, id]) });
const alpha = ref("project", "host-a", "prj-alpha");
const loose = ref("project", "host-a", "prj-loose");
const home = ref("workspace", "host-a", "home");
const other = ref("workspace", "host-a", "other");
const at = "2026-01-01T10:00:00Z";

const workspace = (reference, title, project) => ({
  ref: reference, hostId: "host-a", id: reference.id, name: title, title, project, projectId: project.id,
  projectDisplayName: project.id, status: "attention", indicator: "attention", indicatorLabel: null, statusEnteredAt: null,
  pinnedAt: null, labels: [], background: false, branch: null, createdAt: at, lastPromptAt: at, parentAgent: null,
  archivingAt: null, diffStat: null, kind: "local",
});
const agent = (id, place, title, status = "idle", parentAgent = null) => ({
  ref: ref("agent", "host-a", id), hostId: "host-a", id, workspace: place, workspaceId: place.id, parentAgent, status,
  background: false, createdAt: at, title, requiresAttention: false, attentionReason: null,
});

function mount(t, options = {}) {
  const lead = agent("lead", home, "Lead task", "running");
  const project = (reference, displayName) => ({ ref: reference, hostId: "host-a", displayName, rootPath: `/${displayName}`, iconRevision: null });
  const harness = makeHarness({
    locale: "en",
    projects: [project(alpha, "Alpha"), project(loose, "Loose")],
    groups: [{ id: "g1", name: "Work", projects: [alpha.key] }],
    workspaces: [workspace(home, "Lead task", alpha), workspace(other, "Other task", loose)],
    agents: [lead, agent("helper", home, "Helper", "running", lead.ref), agent("solo", other, "Other task")],
    activeWorkspace: other,
    ...options,
  });
  const { root } = harness.mount();
  t.after(() => harness.unmount());
  const button = (label) => root.find((node) => node.type === "Pressable" && node.props.accessibilityLabel === label);
  const press = (label) => act(async () => {
    button(label).props.onPress();
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  const current = () => root.findAll((node) => node.type === "Pressable" && node.props["aria-current"] === "true")
    .map((node) => node.props.accessibilityLabel);
  return { root, button, press, current };
}

test("headings say whether they are folded, which the ← and → keys need as well", async (t) => {
  for (const [mode, names] of [["project", ["Work", "Alpha", "Ungrouped"]], ["status", ["Ready to review", "Alpha"]]]) {
    const { button, press } = mount(t, { mode });
    for (const name of names) {
      assert.equal(button(`Collapse ${name}`).props["aria-expanded"], true);
      await press(`Collapse ${name}`);
      assert.equal(button(`Expand ${name}`).props["aria-expanded"], false);
      await press(`Expand ${name}`);
    }
  }
});

test("the chosen view and the open row are the current ones", async (t) => {
  for (const [mode, view, row] of [
    ["project", "By project", "Open Other task"],
    ["status", "By status", "Open Other task"],
    ["relation", "By relation", "Open Other task"],
  ]) {
    assert.deepEqual(mount(t, { mode }).current(), [view, row]);
  }
});

test("a dialog marks the project's group", async (t) => {
  const { root, press, current } = mount(t);
  hoverRows(root);
  await press("Actions for Alpha");
  assert.ok(current().includes("Work"));
  assert.ok(!current().includes("Ungrouped"));
});

test("the native apps get no browser attributes", (t) => {
  assert.deepEqual(mount(t, { platform: "ios" }).current(), []);
});

test("By relation: a row says its status when its workspace has more agents", (t) => {
  const { root } = mount(t, { mode: "relation" });
  assert.ok(root.findByProps({ accessibilityRole: "button", accessibilityLabel: "Open Lead task, Working" }));
  assert.ok(root.findByProps({ accessibilityRole: "button", accessibilityLabel: "Open Helper, Working" }));
});
