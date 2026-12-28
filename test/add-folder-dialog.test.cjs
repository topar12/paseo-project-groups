const assert = require("node:assert/strict");
const { test } = require("node:test");
const { act } = require("react-test-renderer");
const { hoverRows, makeHarness, plain, textOf } = require("./helpers/loader.cjs");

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

// `search` answers the folder search; without it the daemon cannot search, as before Paseo had it.
// `options` go to the harness.
function mountSidebar(t, answers, search, options = {}) {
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
      ...(search ? { "project.folder-suggestions": search } : {}),
    },
    ...options,
  });
  const renderer = harness.mount();
  t.after(() => harness.unmount());
  const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
  const press = (label) => {
    hoverRows(renderer.root);
    return act(async () => {
      renderer.root.find((node) => node.type === "Pressable" && node.props.accessibilityLabel === label).props.onPress();
      await settle();
    });
  };
  const field = () => renderer.root.findByProps({ accessibilityLabel: "Folder path" });
  const buttons = (label) =>
    renderer.root.findAll((node) => node.type === "Pressable" && node.props.accessibilityLabel === label);
  const button = (label) => buttons(label)[0];
  const rows = () =>
    renderer.root
      .findAll((node) => node.type === "Pressable" && node.props.accessibilityState?.selected !== undefined)
      .filter((node) => node.findAll((child) => child.props.name === "Folder").length > 0)
      .map((node) => (node.props.accessibilityState.selected ? `* ${node.props.accessibilityLabel}` : node.props.accessibilityLabel));
  const hostChoices = () =>
    renderer.root
      .findAll((node) => node.type === "Pressable" && node.props.accessibilityRole === "radio")
      .map((node) => (node.props.accessibilityState.checked ? `* ${node.props.accessibilityLabel}` : node.props.accessibilityLabel));
  const type = (text) => act(async () => field().props.onChangeText(text));
  const text = () => [renderer.toJSON()].flat().map(textOf).join("\n");
  const dialogs = () => renderer.root.findAll((node) => node.props.title !== undefined && node.props.onOpenChange);
  const open = async () => {
    await press("New workspace in Work");
    await press("Add folder…");
  };
  return { harness, calls, press, field, button, buttons, rows, hostChoices, type, text, dialogs, open };
}

test("Add folder… starts in the group's project folder on the plugin's host", async (t) => {
  const { field, text, dialogs, hostChoices, open } = mountSidebar(t, []);
  await open();
  assert.equal(dialogs()[0].props.title, "Add a folder to Work");
  assert.equal(field().props.defaultValue, "/work/");
  assert.match(text(), /A name searches your home folder\. A full path lists the folders in it\./);
  assert.deepEqual(hostChoices(), ["* MacBook", "Linux Box"]);
});

const loft = { ref: ref("workspace", "host-b", "wks-loft"), hostId: "host-b", id: "wks-loft", name: "main", title: "main",
  project: remote, projectDisplayName: "Remote", status: "done", indicator: "done", background: false, pinnedAt: null,
  labels: [], createdAt: "2026-01-01T10:00:00Z", lastPromptAt: null };

/** The app's interface to host-b, where only a full path can be opened. */
function otherHost(answer) {
  const opened = [];
  const getPaseoClient = (host) => ({ workspaces: { open: async ({ cwd }) => {
    opened.push([host, cwd]);
    return answer(cwd);
  } } });
  return { opened, client: { getPaseoClient } };
}

test("a folder on another host is added by its full path, joins the group and opens its workspace", async (t) => {
  const { opened, client } = otherHost(() => ({ id: "wks-loft", projectId: "prj-remote" }));
  const searches = [];
  const { harness, calls, field, press, button, rows, type, text, dialogs, hostChoices, open } = mountSidebar(t, [],
    async ({ query }) => { searches.push(query); return { folders: [], error: null, supported: true }; },
    { client, workspaces: [loft] });
  await open();
  await press("Linux Box");
  assert.deepEqual(hostChoices(), ["MacBook", "* Linux Box"]);
  // The path of the group's project on the other host means nothing here.
  assert.equal(field().props.defaultValue, "~/");
  assert.match(text(), /Enter the full path of a folder on Linux Box\./);
  searches.length = 0;
  await type("loft");
  await searched();
  assert.equal(button("Add").props.disabled, true);
  await type("C:\\work\\loft");
  assert.deepEqual(rows(), ["* C:\\work\\loft, Add this path"]);
  await type("/srv/remote");
  await searched();
  assert.deepEqual(searches, [], "its folders are not searched on the plugin's host");
  await press("Add");
  assert.deepEqual(opened, [["host-b", "/srv/remote"]]);
  assert.deepEqual(calls, [], "nothing is added on the plugin's host");
  assert.equal(dialogs().length, 0);
  assert.deepEqual(harness.savedGroups.at(-1).groups, [{ id: "g1", name: "Work", projects: [alpha.key, remote.key] }]);
  assert.deepEqual(harness.openedWorkspaces.map((item) => item.key), [loft.ref.key]);
  assert.deepEqual(harness.openedProjects, []);
});

test("a group with projects on one other host starts there, and a refusal stays in the dialog", async (t) => {
  const { client } = otherHost(async (cwd) => { throw new Error(`Directory not found: ${cwd}`); });
  const { harness, field, press, type, text, hostChoices, open } = mountSidebar(t, [], undefined,
    { client, groups: [{ id: "g1", name: "Work", projects: [remote.key] }] });
  await open();
  assert.deepEqual(hostChoices(), ["MacBook", "* Linux Box"]);
  assert.equal(field().props.defaultValue, "/srv/");
  await type("/srv/none");
  await press("Add");
  assert.match(text(), /Couldn't add the folder\. .*Directory not found: \/srv\/none/);
  assert.deepEqual(harness.savedGroups, []);
  await press("MacBook");
  assert.equal(field().props.defaultValue, "~/");
  assert.doesNotMatch(text(), /Directory not found/);
});

test("a host that is offline cannot be chosen", async (t) => {
  const hosts = [{ serverId: "host-a", label: "MacBook", status: "online" }, { serverId: "host-b", label: "Linux Box", status: "offline" }];
  const { text, hostChoices, open } = mountSidebar(t, [], undefined, { client: { useHosts: () => hosts } });
  await open();
  assert.deepEqual(hostChoices(), []);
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

// Without the focus the dialog's close button gets it, and the next Return closes the dialog.
for (const platform of ["web", "ios"]) {
  test(`Return ${platform === "web" ? "keeps the focus in the field" : "closes the keyboard"} on ${platform}`, async (t) => {
    const { field, open } = mountSidebar(t, [], undefined, { platform });
    await open();
    assert.equal(field().props.blurOnSubmit, platform !== "web");
  });
}

test("refusals stay in the dialog with a reason", async (t) => {
  const { harness, calls, press, button, type, text, dialogs, open } = mountSidebar(t, [
    { status: "failed", code: "daemon", message: "Permission denied" },
  ]);
  await open();
  // A name with no folder found is nothing to add, so Add stays off.
  await type("code/app");
  assert.equal(button("Add").props.disabled, true);
  assert.deepEqual(calls, []);
  await type("/root/app");
  await press("Add");
  assert.match(text(), /Couldn't add the folder\. Permission denied/);
  assert.equal(dialogs().length, 1);
  assert.deepEqual(harness.savedGroups, []);
  assert.deepEqual(harness.openedProjects, []);
});

// Waits out the dialog's pause after the last key, then lets the search answer.
const searched = () => act(() => new Promise((resolve) => setTimeout(resolve, 300)));

test("typing a folder name searches once after a pause and lists the host's folders", async (t) => {
  const queries = [];
  const { calls, harness, press, rows, type, open } = mountSidebar(
    t,
    [{ status: "added", serverId: "host-a", projectId: "prj-new" }],
    async ({ query }) => {
      queries.push(query);
      return query === "new"
        ? {
            folders: [
              { path: "/Users/me/code/new-app", shown: "~/code/new-app" },
              { path: "/work/new-app", shown: "/work/new-app" },
            ],
            error: null,
            supported: true,
          }
        : { folders: [], error: null, supported: true };
    },
  );
  await open();
  await searched();
  await type("n");
  await type("ne");
  await type("new");
  await searched();
  // One search for the prefilled /work/ and one for the last text, none per key.
  assert.deepEqual(queries, ["/work/", "new"]);
  assert.deepEqual(rows(), ["* new-app, ~/code/new-app", "new-app, /work/new-app"]);

  await press("new-app, /work/new-app");
  assert.deepEqual(rows(), ["new-app, ~/code/new-app", "* new-app, /work/new-app"]);
  await press("Add");
  assert.deepEqual(calls, [{ path: "/work/new-app", create: false }]);
  assert.deepEqual(harness.savedGroups.at(-1).groups, [{ id: "g1", name: "Work", projects: [alpha.key, fresh.key] }]);
  assert.deepEqual(harness.openedProjects.map((item) => item.key), [fresh.key]);
});

test("a typed full path comes first, and Return never adds a folder from an older search", async (t) => {
  const { calls, field, rows, type, open } = mountSidebar(
    t,
    [{ status: "missing", path: "/work/brand-new" }],
    async ({ query }) => ({
      folders: query === "alpha" ? [{ path: "/work/alpha", shown: "/work/alpha" }] : [],
      error: null,
      supported: true,
    }),
  );
  await open();
  await type("alpha");
  await searched();
  assert.deepEqual(rows(), ["* alpha, /work/alpha"]);

  // The list still shows the search for "alpha" until "alph" answers.
  await type("alph");
  assert.deepEqual(rows(), ["alpha, /work/alpha"]);
  await act(async () => field().props.onSubmitEditing());
  assert.deepEqual(calls, []);

  await type("/work/brand-new");
  assert.deepEqual(rows(), ["* /work/brand-new, Add this path", "alpha, /work/alpha"]);
  await act(async () => field().props.onSubmitEditing());
  assert.deepEqual(calls, [{ path: "/work/brand-new", create: false }]);
});

test("the dialog says when no folder matches and when the search fails", async (t) => {
  const { rows, type, text, open } = mountSidebar(t, [], async ({ query }) =>
    query === "broken"
      ? { folders: [], error: "Permission denied", supported: true }
      : { folders: [], error: null, supported: true },
  );
  await open();
  await type("zzz");
  await searched();
  assert.deepEqual(rows(), []);
  assert.match(text(), /No matching folders/);
  await type("broken");
  await searched();
  assert.match(text(), /Couldn't search folders\. Permission denied/);
  assert.doesNotMatch(text(), /No matching folders/);
  // Paseo searches only the home folder, so a path elsewhere finds nothing yet can still be added.
  await type("/Volumes/disk/app");
  await searched();
  assert.deepEqual(rows(), ["* /Volumes/disk/app, Add this path"]);
  assert.doesNotMatch(text(), /No matching folders/);
});

test("› next to a folder lists the folders inside it without typing its name", async (t) => {
  const queries = [];
  const { calls, field, press, buttons, rows, open } = mountSidebar(
    t,
    [{ status: "added", serverId: "host-a", projectId: "prj-new" }],
    async ({ query }) => {
      queries.push(query);
      if (query === "/work/") return { folders: [{ path: "/work/프로젝트", shown: "/work/프로젝트" }], error: null, supported: true };
      if (query === "/work/프로젝트/") {
        return { folders: [{ path: "/work/프로젝트/new-app", shown: "/work/프로젝트/new-app" }], error: null, supported: true };
      }
      return { folders: [], error: null, supported: true };
    },
  );
  await open();
  await searched();
  assert.deepEqual(rows(), ["* /work/, Add this path", "프로젝트, /work/프로젝트"]);
  // The typed path itself has nothing to open.
  assert.equal(buttons("Show folders in /work/").length, 0);

  await press("Show folders in 프로젝트");
  assert.equal(field().props.defaultValue, "/work/프로젝트/");
  await searched();
  assert.deepEqual(queries, ["/work/", "/work/프로젝트/"]);
  assert.deepEqual(rows(), ["* /work/프로젝트/, Add this path", "new-app, /work/프로젝트/new-app"]);

  await press("new-app, /work/프로젝트/new-app");
  await press("Add");
  assert.deepEqual(calls, [{ path: "/work/프로젝트/new-app", create: false }]);
});

// What Paseo's desktop app puts on the page (packages/desktop/src/preload.ts): `chosen` answers its
// folder window, and `serverId` is the daemon of the computer it runs on.
function desktopApp(chosen, serverId = "host-a") {
  const opened = [];
  const paseoDesktop = {
    invoke: async (command) => (command === "desktop_daemon_status" ? { serverId, status: "running" } : null),
    dialog: {
      open: async (options) => {
        opened.push(plain(options));
        return chosen();
      },
    },
  };
  return { opened, globals: { paseoDesktop } };
}

test("Browse opens the system's folder window and adds the chosen folder to the group", async (t) => {
  const { opened, globals } = desktopApp(() => "/work/new-app");
  const { harness, calls, press, dialogs, open } = mountSidebar(
    t,
    [{ status: "added", serverId: "host-a", projectId: "prj-new" }],
    undefined,
    { globals },
  );
  await open();
  await press("Browse");
  // It opens in the folder the field starts with.
  assert.deepEqual(opened, [{ directory: true, createDirectory: true, defaultPath: "/work/" }]);
  assert.deepEqual(calls, [{ path: "/work/new-app", create: false }]);
  assert.equal(dialogs().length, 0);
  assert.deepEqual(harness.savedGroups.at(-1).groups, [{ id: "g1", name: "Work", projects: [alpha.key, fresh.key] }]);
  assert.deepEqual(harness.openedProjects.map((item) => item.key), [fresh.key]);
});

test("closing the folder window adds nothing and leaves the dialog usable", async (t) => {
  const { globals } = desktopApp(() => null);
  const { calls, press, button, dialogs, open } = mountSidebar(t, [], undefined, { globals });
  await open();
  await press("Browse");
  assert.deepEqual(calls, []);
  assert.equal(dialogs().length, 1);
  assert.equal(button("Browse").props.disabled, false);
});

test("Browse opens one window at a time, and without a full path where it was last", async (t) => {
  let close;
  const { opened, globals } = desktopApp(() => new Promise((resolve) => (close = resolve)));
  const { press, button, type, open } = mountSidebar(t, [], undefined, { globals });
  await open();
  await type("~/code/");
  await press("Browse");
  assert.equal(button("Browse").props.disabled, true);
  // The window does not know that ~ is the home folder.
  assert.deepEqual(opened, [{ directory: true, createDirectory: true }]);
  await act(async () => close(null));
  assert.equal(button("Browse").props.disabled, false);
});

test("a folder window that fails says so in the dialog", async (t) => {
  const { globals } = desktopApp(() => Promise.reject("no window"));
  const { calls, press, button, text, open } = mountSidebar(t, [], undefined, { globals });
  await open();
  await press("Browse");
  assert.match(text(), /Couldn't add the folder\. no window/);
  assert.equal(button("Browse").props.disabled, false);
  assert.deepEqual(calls, []);
});

const without = {
  "in a browser": {},
  "when the plugin runs on another computer": desktopApp(() => null, "host-b").globals,
  "when the desktop app cannot say which computer it is on": {
    paseoDesktop: { ...desktopApp(() => null).globals.paseoDesktop, invoke: () => Promise.reject(new Error("unknown command")) },
  },
  "when the desktop app has no folder window": { paseoDesktop: { invoke: async () => ({ serverId: "host-a" }) } },
};
for (const [when, globals] of Object.entries(without)) {
  test(`there is no Browse button ${when}`, async (t) => {
    const { button, field, open } = mountSidebar(t, [], undefined, { globals });
    await open();
    assert.equal(button("Browse"), undefined);
    assert.ok(field());
  });
}

test("there is no Browse button in the phone apps", async (t) => {
  const { globals } = desktopApp(() => null);
  const { button, open } = mountSidebar(t, [], undefined, { globals, platform: "ios" });
  await open();
  assert.equal(button("Browse"), undefined);
});

test("both hosts Browse depends on are asked for once, before the dialog opens", async (t) => {
  const { globals } = desktopApp(() => null);
  const asked = [];
  const { invoke } = globals.paseoDesktop;
  globals.paseoDesktop.invoke = (command) => (asked.push(command), invoke(command));
  const projectIds = async () => (asked.push("project.ids"), { serverId: "host-a", projectIds: [] });
  const { button, press, open } = mountSidebar(t, [], undefined, { globals, rpc: { "project.ids": projectIds } });
  await act(async () => {});
  assert.deepEqual(asked, ["desktop_daemon_status", "project.ids"]);
  for (const time of ["first", "second"]) {
    await open();
    assert.ok(button("Browse"), time);
    await press("Cancel");
  }
  assert.equal(asked.length, 2);
});

test("when the desktop app fails to answer, the next dialog asks again", async (t) => {
  const { globals } = desktopApp(() => null);
  const { invoke } = globals.paseoDesktop;
  let failing = true;
  globals.paseoDesktop.invoke = (command) => (failing ? Promise.reject(new Error("timed out")) : invoke(command));
  const { button, press, open } = mountSidebar(t, [], undefined, { globals });
  await open();
  assert.equal(button("Browse"), undefined);
  await press("Cancel");
  failing = false;
  await open();
  assert.ok(button("Browse"));
});

const other = { id: "g2", name: "Later", projects: [fresh.key] };
const added = () => [{ status: "added", serverId: "host-a", projectId: "prj-new" }];
const addTyped = async ({ open, type, press }) => {
  await open();
  await type("/work/new-app");
  await press("Add");
};

test("a folder that is a project of another group moves only after a question", async (t) => {
  const groups = [{ id: "g1", name: "Work", projects: [alpha.key] }, other];
  const sidebar = mountSidebar(t, added(), undefined, { groups });
  const { harness, press, text, dialogs } = sidebar;
  await addTyped(sidebar);
  assert.equal(dialogs().length, 1);
  assert.equal(dialogs()[0].props.title, "Already in another group");
  assert.match(text(), /This folder's project is in “Later”\. A project can be in only one group\. Move it to “Work”\?/);
  assert.deepEqual(harness.savedGroups, []);
  assert.deepEqual(harness.openedProjects, []);

  await press("Move");
  assert.equal(dialogs().length, 0);
  assert.deepEqual(harness.savedGroups.at(-1).groups, [
    { id: "g1", name: "Work", projects: [alpha.key, fresh.key] },
    { id: "g2", name: "Later", projects: [] },
  ]);
  assert.deepEqual(harness.openedProjects.map((item) => item.key), [fresh.key]);
});

test("Cancel leaves the project in its group", async (t) => {
  const groups = [{ id: "g1", name: "Work", projects: [alpha.key] }, other];
  const sidebar = mountSidebar(t, added(), undefined, { groups });
  await addTyped(sidebar);
  await sidebar.press("Cancel");
  assert.equal(sidebar.dialogs().length, 0);
  assert.deepEqual(sidebar.harness.savedGroups, []);
  assert.deepEqual(sidebar.harness.openedProjects, []);
});

test("a sub-project counts as in its parent's group", async (t) => {
  // new-app is under Remote, which is in Later: adding it to Work asks.
  const elsewhere = mountSidebar(t, added(), undefined, {
    groups: [{ id: "g1", name: "Work", projects: [alpha.key] }, { ...other, projects: [remote.key] }],
    parents: { [fresh.key]: remote.key },
  });
  await addTyped(elsewhere);
  assert.match(elsewhere.text(), /This folder's project is in “Later”/);
  await elsewhere.press("Move");
  assert.deepEqual(elsewhere.harness.savedGroups.at(-1), {
    groups: [{ id: "g1", name: "Work", projects: [alpha.key, fresh.key] }, { ...other, projects: [remote.key] }],
    parents: {},
  });

  // Under a project of the same group it stays where it is and opens.
  const here = mountSidebar(t, added(), undefined, { parents: { [fresh.key]: alpha.key } });
  await addTyped(here);
  assert.equal(here.dialogs().length, 0);
  assert.deepEqual(here.harness.savedGroups, []);
  assert.deepEqual(here.harness.openedProjects.map((item) => item.key), [fresh.key]);
});
