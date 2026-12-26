const assert = require("node:assert/strict");
const { test } = require("node:test");
const { act } = require("react-test-renderer");
const { hoverRows, makeHarness } = require("./helpers/loader.cjs");

// The app's key format, so the sidebar can tell the two hosts apart.
const ref = (kind, hostId, id) => ({ kind, hostId, id, key: JSON.stringify([hostId, id]) });
const alpha = ref("project", "host-a", "prj-alpha");
const child = ref("project", "host-a", "prj-child");
const remote = ref("project", "host-b", "prj-remote");
const projects = [
  { ref: alpha, hostId: "host-a", displayName: "Alpha", rootPath: "/alpha", iconRevision: null },
  { ref: child, hostId: "host-a", displayName: "Child", rootPath: "/child", iconRevision: null },
  { ref: remote, hostId: "host-b", displayName: "Remote", rootPath: "/remote", iconRevision: null },
];

function mountSidebar(t, options) {
  const harness = makeHarness({ locale: "en", projects, ...options });
  const renderer = harness.mount();
  t.after(() => harness.unmount());
  const buttons = () =>
    renderer.root.findAll((node) => node.props.accessibilityRole === "button" && typeof node.type === "string")
      .map((node) => node.props.accessibilityLabel);
  const press = (label) => {
    hoverRows(renderer.root);
    return act(async () => {
      renderer.root.findAll((node) => node.props.accessibilityLabel === label && node.props.onPress)[0].props.onPress();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  };
  const dialogs = () => renderer.root.findAll((node) => node.props.title !== undefined && node.props.onOpenChange);
  return { harness, renderer, buttons, press, dialogs };
}

test("a group's + sits after its palette button and lists its projects, even when folded", async (t) => {
  const { harness, renderer, press, dialogs } = mountSidebar(t, {
    groups: [{ id: "g1", name: "Work", projects: [alpha.key] }],
    collapsed: ["g:g1"],
  });
  hoverRows(renderer.root);
  const actions = renderer.root.findAll(
    (node) => node.type?.name === "ActionButton" && node.props.label.endsWith(" Work"),
  );
  assert.deepEqual(
    actions.map((node) => [node.props.label, node.props.icon]),
    [
      ["Change icon and color of Work", "Palette"],
      ["New workspace in Work", "Plus"],
      ["Rename Work", "Pencil"],
      ["Delete group Work", "Trash2"],
    ],
  );
  await press("New workspace in Work");
  // Even one project gets the list, because Add folder… is always the last choice.
  const listed = dialogs()[0].findAll((node) => node.props.accessibilityRole === "button" && typeof node.type === "string");
  assert.deepEqual(listed.map((node) => node.props.accessibilityLabel), ["Alpha, MacBook", "Add folder…"]);
  await press("Alpha, MacBook");
  assert.deepEqual(harness.openedProjects.map((item) => item.key), [alpha.key]);
  assert.equal(dialogs().length, 0);
});

test("with several projects, + lists them in sidebar order with hosts and opens the chosen one", async (t) => {
  const { harness, press, buttons, dialogs } = mountSidebar(t, {
    groups: [{ id: "g1", name: "Work", projects: [alpha.key, remote.key] }],
    parents: { [child.key]: alpha.key },
  });
  await press("New workspace in Work");
  assert.deepEqual(harness.openedProjects, []);
  assert.equal(dialogs().length, 1);
  assert.equal(dialogs()[0].props.title, "New workspace in Work");
  const listed = dialogs()[0].findAll((node) => node.props.accessibilityRole === "button" && typeof node.type === "string");
  assert.deepEqual(
    listed.map((node) => node.props.accessibilityLabel),
    ["Alpha, MacBook", "Child, MacBook", "Remote, Linux Box", "Add folder…"],
  );
  await press("Remote, Linux Box");
  assert.deepEqual(harness.openedProjects.map((item) => item.key), [remote.key]);
  assert.equal(dialogs().length, 0);
  assert.ok(buttons().includes("New workspace in Work"));
});

test("hiding host tags hides the host names in the project list", async (t) => {
  const { press, dialogs } = mountSidebar(t, {
    groups: [{ id: "g1", name: "Work", projects: [alpha.key, remote.key] }],
    appearance: { showHostTags: false },
  });
  await press("New workspace in Work");
  const listed = dialogs()[0].findAll((node) => node.props.accessibilityRole === "button" && typeof node.type === "string");
  assert.deepEqual(listed.map((node) => node.props.accessibilityLabel), ["Alpha", "Remote", "Add folder…"]);
});

test("an empty group's + goes straight to adding a folder, starting at the home folder", async (t) => {
  const { harness, press, dialogs, renderer } = mountSidebar(t, {
    groups: [{ id: "empty", name: "Empty", projects: [] }],
  });
  await press("New workspace in Empty");
  assert.equal(dialogs().length, 1);
  assert.equal(dialogs()[0].props.title, "Add a folder to Empty");
  assert.equal(renderer.root.findByProps({ accessibilityLabel: "Folder path" }).props.defaultValue, "~/");
  assert.deepEqual(harness.openedProjects, []);
});
