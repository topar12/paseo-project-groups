const assert = require("node:assert/strict");
const { test } = require("node:test");
const { homedir } = require("node:os");
const { join } = require("node:path");
const { createLoader, plain } = require("./helpers/loader.cjs");

const load = createLoader({}, { console: { log() {} } });
const { createProjectActions } = load("server/remove-project.ts");
const { createDaemonConnection } = load("server/daemon.ts");

function actionsFor(t, overrides = {}) {
  const calls = { added: [], created: [] };
  const daemon = {
    connect: async () => {},
    close: async () => {},
    getLastServerInfoMessage: () => ({ serverId: "srv_local" }),
    addProject: async (cwd) => {
      calls.added.push(cwd);
      return { project: { projectId: "prj_new" }, error: null, errorCode: null };
    },
    createProjectDirectory: async (input) => {
      calls.created.push(input);
      return { directoryPath: join(input.parentPath, input.name), project: { projectId: "prj_made" }, error: null, errorCode: null };
    },
    ...overrides,
  };
  const connection = createDaemonConnection(async () => daemon);
  t.after(connection.close);
  return { actions: createProjectActions(connection), calls };
}

test("an existing folder is added on the plugin's daemon and names that host", async (t) => {
  const { actions, calls } = actionsFor(t);
  const result = await actions.addFolder({ path: " /work/app/ ", create: false });
  assert.deepEqual(plain(result), { status: "added", serverId: "srv_local", projectId: "prj_new" });
  assert.deepEqual(calls.added, ["/work/app"]);
  assert.deepEqual(calls.created, []);
});

test("~ means the daemon user's home folder", async (t) => {
  const { actions, calls } = actionsFor(t);
  await actions.addFolder({ path: "~/code/app", create: false });
  await actions.addFolder({ path: "~", create: false });
  assert.deepEqual(calls.added, [join(homedir(), "code", "app"), homedir()]);
});

test("a relative path is refused before the daemon is asked", async (t) => {
  const { actions, calls } = actionsFor(t);
  const result = await actions.addFolder({ path: "code/app", create: false });
  assert.deepEqual(plain(result), { status: "failed", code: "relative", message: null });
  assert.deepEqual(calls.added, []);
});

test("a missing folder is reported, not created, until the user confirms", async (t) => {
  const { actions, calls } = actionsFor(t, {
    addProject: async () => ({ project: null, error: "Directory not found", errorCode: "directory_not_found" }),
  });
  const result = await actions.addFolder({ path: "/work/new-app", create: false });
  assert.deepEqual(plain(result), { status: "missing", path: "/work/new-app" });
  assert.deepEqual(calls.created, []);
});

test("confirming creates the folder in its parent and adds it", async (t) => {
  const { actions, calls } = actionsFor(t);
  const result = await actions.addFolder({ path: "/work/new-app", create: true });
  assert.deepEqual(plain(result), { status: "added", serverId: "srv_local", projectId: "prj_made" });
  assert.deepEqual(plain(calls.created), [{ parentPath: "/work", name: "new-app" }]);
  assert.deepEqual(calls.added, []);
});

test("a daemon error comes back with its message", async (t) => {
  const { actions } = actionsFor(t, {
    createProjectDirectory: async () => ({ directoryPath: null, project: null, error: "Permission denied", errorCode: "permission_denied" }),
  });
  const result = await actions.addFolder({ path: "/root/app", create: true });
  assert.deepEqual(plain(result), { status: "failed", code: "daemon", message: "Permission denied" });
});

test("a daemon without the call reports that this Paseo cannot add folders", async (t) => {
  const { actions } = actionsFor(t, { addProject: undefined });
  const result = await actions.addFolder({ path: "/work/app", create: false });
  assert.deepEqual(plain(result), { status: "failed", code: "unsupported", message: null });
});

test("the folder search asks the daemon what Paseo's own field asks and keeps only folders", async (t) => {
  const asked = [];
  const home = homedir();
  const { actions } = actionsFor(t, {
    getDirectorySuggestions: async (options) => {
      asked.push(options);
      return {
        entries: [
          { path: join(home, "code", "app"), kind: "directory" },
          { path: join(home, "notes.md"), kind: "file" },
          { path: "/srv/app", kind: "directory" },
        ],
        error: null,
      };
    },
  });
  const result = await actions.folderSuggestions({ query: "app" });
  assert.deepEqual(plain(asked), [{ query: "app", includeDirectories: true, includeFiles: false, limit: 30 }]);
  assert.deepEqual(plain(result), {
    folders: [
      { path: join(home, "code", "app"), shown: "~/code/app" },
      { path: "/srv/app", shown: "/srv/app" },
    ],
    error: null,
    supported: true,
  });
});

test("the folder search passes on the daemon's error", async (t) => {
  const { actions } = actionsFor(t, {
    getDirectorySuggestions: async () => ({ entries: [], error: "Permission denied" }),
  });
  assert.deepEqual(plain(await actions.folderSuggestions({ query: "app" })), {
    folders: [],
    error: "Permission denied",
    supported: true,
  });
});

test("a daemon without the folder search says so instead of failing", async (t) => {
  const { actions } = actionsFor(t);
  assert.deepEqual(plain(await actions.folderSuggestions({ query: "app" })), {
    folders: [],
    error: null,
    supported: false,
  });
});

// A real folder tree, because the plugin reads a typed path's folders itself.
function tree(t) {
  const { mkdtempSync, mkdirSync, writeFileSync, symlinkSync, rmSync } = require("node:fs");
  const root = mkdtempSync(join(require("node:os").tmpdir(), "project-groups-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  for (const name of ["alpha", "Beta", "app10", "app9", ".hidden", "zz-alpha", "한글 폴더".normalize("NFD")]) {
    mkdirSync(join(root, name));
  }
  writeFileSync(join(root, "alpha.md"), "");
  symlinkSync(join(root, "Beta"), join(root, "beta-link"));
  return root;
}

test("a typed path ending in / lists its folders, without files or hidden folders", async (t) => {
  const root = tree(t);
  const { actions } = actionsFor(t, {
    getDirectorySuggestions: async () => assert.fail("a path is read by the plugin, not searched"),
  });
  const result = plain(await actions.folderSuggestions({ query: ` ${root}/ ` }));
  assert.deepEqual(
    result.folders.map((folder) => folder.path.slice(root.length + 1).normalize("NFC")),
    ["alpha", "app9", "app10", "Beta", "beta-link", "zz-alpha", "한글 폴더"],
  );
  assert.equal(result.error, null);
  assert.equal(result.supported, true);
});

test("the last part of a typed path narrows the list, names that start with it first", async (t) => {
  const root = tree(t);
  const { actions } = actionsFor(t);
  const names = async (query) =>
    plain(await actions.folderSuggestions({ query })).folders.map((folder) =>
      folder.path.slice(root.length + 1).normalize("NFC"),
    );
  assert.deepEqual(await names(`${root}/ALP`), ["alpha", "zz-alpha"]);
  assert.deepEqual(await names(`${root}/.h`), [".hidden"]);
  // Typed Korean is composed even when the disk stores the name decomposed.
  assert.deepEqual(await names(`${root}/한글`), ["한글 폴더"]);
  // A folder that does not exist yet lists nothing and is not an error.
  assert.deepEqual(plain(await actions.folderSuggestions({ query: `${root}/new/` })), {
    folders: [],
    error: null,
    supported: true,
  });
});

test("a typed path under the home folder is shown with ~", async (t) => {
  const { actions } = actionsFor(t);
  const home = homedir();
  const result = plain(await actions.folderSuggestions({ query: "~/" }));
  for (const folder of result.folders) {
    assert.equal(folder.path.startsWith(`${home}/`), true);
    assert.equal(folder.shown, `~${folder.path.slice(home.length)}`);
  }
});
