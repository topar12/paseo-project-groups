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
