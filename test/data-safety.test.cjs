const assert = require("node:assert/strict");
const { test } = require("node:test");
const React = require("react");
const { act, create } = require("react-test-renderer");
const { createLoader, plain, textOf, theme } = require("./helpers/loader.cjs");

const makeRef = (kind, hostId, id) => ({ kind, hostId, id, key: JSON.stringify([hostId, id]) });
const project = (hostId, id, name) => ({ ref: makeRef("project", hostId, id), displayName: name });
const group = (id, name, projects = []) => ({ id, name, projects });
const tint = { color: "#2563eb", icon: null };

function mountSidebar(t, {
  projects = [], workspaces = [], groups = [], decorations = {}, decorationsLoading = false, remove,
} = {}) {
  let renderer;
  const docs = new Map();
  const writes = [];
  const errors = [];
  const update = (id, values) => {
    const current = docs.get(id);
    docs.set(id, { values, revision: String(Number(current.revision) + 1) });
    renderer?.update(render());
  };
  const failures = new Set();
  let reportError;
  const saveError = new Promise((resolve) => { reportError = resolve; });
  const load = createLoader({
    "react-native": { Platform: { OS: "ios" } },
    "@getpaseo/plugin/client/ui": {
      useToast: () => ({
        show() {},
        error(message) {
          errors.push(message);
          reportError(message);
        },
      }),
    },
    // Control RPC completion and emulate the host's revision checks and settings notifications.
    "@getpaseo/plugin/client": {
      useSettings(doc) {
        if (doc.id === "decorations" && decorationsLoading) return { status: "loading" };
        if (!docs.has(doc.id)) {
          const initial = doc.id === "groups" ? { groups } : doc.id === "decorations" ? decorations : {};
          docs.set(doc.id, { values: doc.schema.parse(initial), revision: "0" });
        }
        return {
          status: "ready",
          ...docs.get(doc.id),
          async save(values, revision) {
            writes.push(doc.id);
            if (failures.has(doc.id) || revision !== docs.get(doc.id).revision) return false;
            update(doc.id, plain(values));
            return true;
          },
        };
      },
      useProjects: () => projects.map(({ ref }) => ref),
      useProject: (ref, select) => {
        const item = projects.find((item) => item.ref.key === ref.key);
        return item ? select(item) : null;
      },
      useWorkspaces(query) {
        const items = workspaces.filter(query.where);
        if (!query.groupBy) return items.map((item) => item.ref);
        const grouped = new Map();
        for (const item of items) {
          const key = query.groupBy(item);
          if (!grouped.has(key)) grouped.set(key, []);
          grouped.get(key).push(item.ref);
        }
        return [...grouped].map(([key, items]) => ({ key, items }));
      },
      useRpc: (rpc) => rpc.name === "project.remove" ? remove : async () => ({ serverId: "local", projectIds: [] }),
    },
  });
  const { GroupsView } = load("client/view.tsx");
  const props = {
    theme,
    layout: { compact: true, platform: "ios" },
    active: {},
    navigation: {},
    dismiss() {},
  };
  const render = () => React.createElement(GroupsView, props);
  act(() => { renderer = create(render()); });
  t.after(() => act(() => renderer.unmount()));
  const buttons = () => renderer.root.findAll((node) => node.type === "Pressable")
    .map((node) => node.props.accessibilityLabel);
  return {
    buttons,
    text: () => [renderer.toJSON()].flat().map(textOf).join("\n"),
    press: (label) => act(async () => {
      renderer.root.find((node) => node.type === "Pressable" && node.props.accessibilityLabel === label).props.onPress();
    }),
    update,
    values: (id) => plain(docs.get(id).values),
    writes,
    errors,
    failures,
    saveError,
  };
}

test("removing a project uses the latest group and decoration documents after the daemon returns", async (t) => {
  const removed = project("local", "removed", "Removed project");
  const visible = makeRef("workspace", "local", "visible");
  const hiddenKey = makeRef("workspace", "local", "hidden").key;
  const foreignKey = makeRef("workspace", "remote", "hidden").key;
  let finishRemoval;
  const removal = new Promise((resolve) => { finishRemoval = resolve; });
  const sidebar = mountSidebar(t, {
    projects: [removed],
    workspaces: [{ ref: visible, project: removed.ref, kind: "local" }],
    groups: [group("original", "Original", [removed.ref.key])],
    decorations: {
      projects: { [removed.ref.key]: tint },
      workspaces: { [visible.key]: tint, [hiddenKey]: tint, [foreignKey]: tint },
    },
    remove: () => removal,
  });
  await sidebar.press("Actions for Removed project");
  await sidebar.press("Remove project");
  await sidebar.press("Remove");
  const fromPhone = group("phone", "New from phone");
  await act(async () => {
    sidebar.update("groups", { groups: [...sidebar.values("groups").groups, fromPhone], parents: {} });
    sidebar.update("decorations", { ...sidebar.values("decorations"), groups: { phone: tint } });
  });
  await act(async () => finishRemoval({ removedWorkspaceIds: ["hidden"] }));
  assert.deepEqual(sidebar.values("groups"), { groups: [group("original", "Original"), fromPhone], parents: {} });
  assert.deepEqual(sidebar.values("decorations"), { groups: { phone: tint }, projects: {}, workspaces: { [foreignKey]: tint } });
});

test("deleting a group with only offline projects asks for confirmation and counts them", async (t) => {
  const offline = project("offline", "project", "Offline project");
  const sidebar = mountSidebar(t, { groups: [group("offline", "Offline group", [offline.ref.key])] });
  await sidebar.press("Actions for Offline group");
  await sidebar.press("Delete group");
  assert.ok(sidebar.buttons().includes("Delete"));
  assert.match(sidebar.text(), /Its 1 project moves to Ungrouped/);
  assert.deepEqual(sidebar.writes, []);
});

test("group decorations are untouched if group deletion fails", { timeout: 5000 }, async (t) => {
  const sidebar = mountSidebar(t, {
    groups: [group("empty", "Empty group")],
    decorations: { groups: { empty: tint } },
  });
  sidebar.failures.add("groups");
  await sidebar.press("Actions for Empty group");
  await sidebar.press("Delete group");
  await act(async () => { await sidebar.saveError; });
  assert.deepEqual(sidebar.writes, ["groups"]);
  assert.ok(sidebar.buttons().includes("Actions for Empty group"));
  assert.deepEqual(sidebar.values("decorations").groups, { empty: tint });
});

test("deleting an empty group stays quiet while decorations are loading", async (t) => {
  const sidebar = mountSidebar(t, {
    groups: [group("empty", "Empty group")],
    decorationsLoading: true,
  });
  await sidebar.press("Actions for Empty group");
  await sidebar.press("Delete group");
  assert.deepEqual(sidebar.values("groups").groups, []);
  assert.deepEqual(sidebar.writes, ["groups"]);
  assert.deepEqual(sidebar.errors, []);
});

test("confirmed deletion saves the groups document before cleaning its decoration", async (t) => {
  const offline = project("offline", "project", "Offline project");
  const sidebar = mountSidebar(t, {
    groups: [group("offline", "Offline group", [offline.ref.key])],
    decorations: { groups: { offline: tint, other: tint } },
  });
  await sidebar.press("Actions for Offline group");
  await sidebar.press("Delete group");
  await sidebar.press("Delete");
  assert.deepEqual(sidebar.writes, ["groups", "decorations"]);
  assert.deepEqual(sidebar.values("groups").groups, []);
  assert.deepEqual(sidebar.values("decorations").groups, { other: tint });
});
