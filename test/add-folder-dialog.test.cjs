const assert = require("node:assert/strict");
const { test } = require("node:test");
const { act } = require("react-test-renderer");
const { makeHarness, plain, textOf } = require("./helpers/loader.cjs");

// The app's key format, so the sidebar can tell the two hosts apart.
const ref = (kind, hostId, id) => ({ kind, hostId, id, key: JSON.stringify([hostId, id]) });
const alpha = ref("project", "host-a", "prj-alpha");
const fresh = ref("project", "host-a", "prj-new");
const remote = ref("project", "host-b", "prj-remote");
const projects = [
  { ref: alpha, hostId: "host-a", displayName: "Alpha", rootPath: "/work/alpha", iconRevision: null },
  // Listed in Ungrouped, as the app lists a project it has just added.
  { ref: fresh, hostId: "host-a", displayName: "new-app", rootPath: "/work/new-app", iconRevision: null },
  { ref: remote, hostId: "host-b", displayName: "Remote", rootPath: "/srv/remote", iconRevision: null },
];

function mountSidebar(t, answers) {
  const calls = [];
  const harness = makeHarness({
    locale: "en",
    projects,
    groups: [{ id: "g1", name: "Work", projects: [alpha.key] }],
    rpc: {
      "project.ids": async () => ({ serverId: "host-a", projectIds: ["prj-alpha", "prj-new"] }),
      "project.add-folder": async (input) => {
        calls.push(plain(input));
        return answers.shift();
      },
    },
  });
  const renderer = harness.mount();
  t.after(() => harness.unmount());
  const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
  const press = (label) =>
    act(async () => {
      renderer.root.find((node) => node.type === "Pressable" && node.props.accessibilityLabel === label).props.onPress();
      await settle();
    });
  const field = () => renderer.root.findByProps({ accessibilityLabel: "Folder path" });
  const type = (text) => act(async () => field().props.onChangeText(text));
  const text = () => [renderer.toJSON()].flat().map(textOf).join("\n");
  const dialogs = () => renderer.root.findAll((node) => node.props.title !== undefined && node.props.onOpenChange);
  const open = async () => {
    await press("New workspace in Work");
    await press("Add folder…");
  };
  return { harness, calls, press, field, type, text, dialogs, open };
}

test("Add folder… starts in the group's project folder and names the plugin's host", async (t) => {
  const { field, text, dialogs, open } = mountSidebar(t, []);
  await open();
  assert.equal(dialogs()[0].props.title, "Add a folder to Work");
  assert.equal(field().props.defaultValue, "/work/");
  assert.match(text(), /Enter a full path\. ~ means your home folder\./);
  assert.match(text(), /The folder is added on MacBook\./);
});

test("a missing folder asks before creating it, then joins the group and opens", async (t) => {
  const { harness, calls, press, type, text, dialogs, open } = mountSidebar(t, [
    { status: "missing", path: "/work/new-app" },
    { status: "added", serverId: "host-a", projectId: "prj-new" },
  ]);
  await open();
  await type("/work/new-app");
  await press("Add");
  assert.deepEqual(calls, [{ path: "/work/new-app", create: false }]);
  assert.match(text(), /\/work\/new-app does not exist\. Create it and add it\?/);
  assert.deepEqual(harness.savedGroups, []);

  await press("Create and add");
  assert.deepEqual(calls.at(-1), { path: "/work/new-app", create: true });
  assert.equal(dialogs().length, 0);
  assert.deepEqual(harness.savedGroups.at(-1).groups, [{ id: "g1", name: "Work", projects: [alpha.key, fresh.key] }]);
  assert.deepEqual(harness.openedProjects.map((item) => item.key), [fresh.key]);
});

test("Return adds but never creates a missing folder", async (t) => {
  const { calls, field, type, open } = mountSidebar(t, [
    { status: "missing", path: "/work/typo" },
    { status: "missing", path: "/work/typo" },
  ]);
  await open();
  await type("/work/typo");
  await act(async () => field().props.onSubmitEditing());
  await act(async () => field().props.onSubmitEditing());
  assert.deepEqual(calls, [{ path: "/work/typo", create: false }, { path: "/work/typo", create: false }]);
});

test("refusals stay in the dialog with a reason", async (t) => {
  const { harness, press, type, text, dialogs, open } = mountSidebar(t, [
    { status: "failed", code: "relative", message: null },
    { status: "failed", code: "daemon", message: "Permission denied" },
  ]);
  await open();
  await type("code/app");
  await press("Add");
  assert.match(text(), /Enter a full path that starts with \/ or ~\./);
  await type("/root/app");
  await press("Add");
  assert.match(text(), /Couldn't add the folder\. Permission denied/);
  assert.equal(dialogs().length, 1);
  assert.deepEqual(harness.savedGroups, []);
  assert.deepEqual(harness.openedProjects, []);
});
