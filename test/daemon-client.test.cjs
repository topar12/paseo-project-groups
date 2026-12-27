const assert = require("node:assert/strict");
const { test } = require("node:test");
const { createLoader, plain } = require("./helpers/loader.cjs");
const fs = require("node:fs");
const net = require("node:net");
const os = require("node:os");
const path = require("node:path");

function fakeClock() {
  let now = 0;
  const timers = new Map();
  return {
    globals: {
      Date: { now: () => now },
      setTimeout(fn, ms) {
        const id = Symbol();
        timers.set(id, { fn, dueAt: now + ms });
        return id;
      },
      clearTimeout: (id) => timers.delete(id),
    },
    advanceBy(ms) {
      now += ms;
      for (const [id, { fn, dueAt }] of timers) {
        if (dueAt > now) continue;
        timers.delete(id);
        fn();
      }
    },
  };
}

const deferred = () => {
  let resolve;
  let reject;
  const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
};
const flush = () => new Promise(setImmediate);
const host = { hostId: "host" };

function fixture(globals, createClient) {
  const load = createLoader({}, globals);
  const pool = load("server/daemon.ts").createDaemonConnection(createClient);
  return {
    pool,
    icons: load("server/project-icon.ts").createProjectIconReader(pool),
    projects: load("server/remove-project.ts").createProjectActions(pool),
    workspaces: load("server/workspace-actions.ts").createWorkspaceActions(pool),
  };
}

function fakeClient(overrides = {}) {
  return {
    connect: async () => {}, close: async () => {},
    getLastServerInfoMessage: () => ({ serverId: "host" }),
    listProjects: async () => ({ projects: [{ projectId: "one" }] }),
    getProjectIcon: async () => ({ icon: null }),
    listWorkspaceLabels: async () => ({ labels: [] }),
    ...overrides,
  };
}

test("32 failed connection waiters close once and the next request reconnects", async () => {
  let created = 0;
  let closed = 0;
  const connection = deferred();
  const { pool, workspaces } = fixture({}, async () => ++created === 1
    ? fakeClient({ connect: () => connection.promise, close: async () => { closed++; } })
    : fakeClient());
  try {
    const requests = Promise.allSettled(Array.from({ length: 32 }, () => workspaces.labels(host)));
    await flush();
    connection.reject(new Error("Connection failed"));
    assert.ok((await requests).every((result) => result.reason?.message === "Connection failed"));
    await flush();
    assert.equal(closed, 1);
    assert.deepEqual(plain(await workspaces.labels(host)), { labels: [] });
    assert.equal(created, 2);
  } finally {
    await pool.close();
  }
});

test("32 overlapping transport failures retire the old socket once and preserve its replacement", async () => {
  const rpc = deferred();
  const lateRpc = deferred();
  let calls = 0;
  let created = 0;
  let closed = 0;
  const { pool, workspaces } = fixture({}, async () => ++created === 1
    ? fakeClient({ listWorkspaceLabels: () => ++calls === 32 ? lateRpc.promise : rpc.promise, close: async () => { closed++; } })
    : fakeClient());
  try {
    const requests = Promise.allSettled(Array.from({ length: 32 }, () => workspaces.labels(host)));
    await flush();
    assert.equal(calls, 32);
    const lost = Object.assign(new Error("Connection lost"), { code: "DAEMON_CONNECTION_LOST" });
    rpc.reject(lost);
    assert.ok((await requests).every((result) => result.reason?.message === "Connection lost"));
    assert.deepEqual(plain(await workspaces.labels(host)), { labels: [] });
    lateRpc.reject(lost);
    await flush();
    assert.deepEqual(plain(await workspaces.labels(host)), { labels: [] });
    assert.equal(closed, 1);
    assert.equal(created, 2);
  } finally {
    await pool.close();
  }
});

test("a workspace business rejection does not interrupt the shared icon or project list", async () => {
  let created = 0;
  let closed = 0;
  const icon = deferred();
  const { pool, icons, projects, workspaces } = fixture({}, async () => {
    created++;
    return fakeClient({
      getProjectIcon: () => icon.promise,
      markWorkspaceUnread: async () => { throw new Error("Workspace has been archived"); },
      close: async () => { closed++; },
    });
  });
  try {
    const reading = icons.read({ ...host, projectId: "one" });
    await assert.rejects(workspaces.mark({ ...host, workspaceId: "wks", read: false }), /archived/);
    assert.deepEqual(plain(await projects.projectIds()), { serverId: "host", projectIds: ["one"] });
    icon.resolve({ icon: null });
    assert.deepEqual(plain(await reading), { icon: null });
    assert.equal(created, 1);
    assert.equal(closed, 0);
  } finally {
    await pool.close();
  }
  assert.equal(closed, 1);
});

test("removal can outlast the default timeout while the shared socket serves icons and labels", async () => {
  const clock = fakeClock();
  const removal = deferred();
  const icon = deferred();
  const labels = deferred();
  const started = [];
  let created = 0;
  let closed = 0;
  const { pool, icons, projects, workspaces } = fixture(clock.globals, () => {
    created++;
    return fakeClient({
      removeProject: () => { started.push("remove"); return removal.promise; },
      getProjectIcon: () => { started.push("icon"); return icon.promise; },
      listWorkspaceLabels: () => { started.push("labels"); return labels.promise; },
      close: async () => { closed++; },
    });
  });
  try {
    const removing = Promise.allSettled([projects.removeProject({ ...host, projectId: "one" })]);
    await flush();
    assert.deepEqual(started, ["remove"]);

    clock.advanceBy(9_000);
    const reads = Promise.allSettled([
      icons.read({ ...host, projectId: "one" }),
      workspaces.labels(host),
    ]);
    await flush();
    assert.deepEqual(started.sort(), ["icon", "labels", "remove"]);

    clock.advanceBy(2_000);
    icon.resolve({ icon: null });
    labels.resolve({ labels: [{ name: "Review", color: "#123456" }] });
    assert.deepEqual(plain(await reads), [
      { status: "fulfilled", value: { icon: null } },
      { status: "fulfilled", value: { labels: [{ name: "Review", color: "#123456" }] } },
    ]);

    removal.resolve({ removedWorkspaceIds: ["wks"] });
    assert.deepEqual(plain(await removing), [
      { status: "fulfilled", value: { removedWorkspaceIds: ["wks"] } },
    ]);
    assert.equal(created, 1);
    assert.equal(closed, 0);
  } finally {
    await pool.close();
  }
});

test("timed-out requests never dispatch writes when a pending connection appears later", async () => {
  const clock = fakeClock();
  const connecting = deferred();
  let writes = 0;
  let closed = 0;
  let connects = 0;
  const { pool, icons, projects, workspaces } = fixture(clock.globals, () => connecting.promise);
  const mark = workspaces.mark({ ...host, workspaceId: "wks", read: true });
  const remove = projects.removeProject({ ...host, projectId: "one" });
  const list = projects.projectIds();
  const read = icons.read({ ...host, projectId: "one" });
  const results = Promise.allSettled([mark, remove, list, read]);
  await flush();
  clock.advanceBy(10_000);
  assert.ok((await results).every((result) => /timed out/.test(result.reason?.message)));
  connecting.resolve(fakeClient({
    connect: async () => { connects++; },
    clearWorkspaceAttention: async () => { writes++; },
    removeProject: async () => { writes++; },
    close: async () => { closed++; },
  }));
  await pool.close();
  assert.equal(connects, 0);
  assert.equal(writes, 0);
  assert.equal(closed, 1);
});

test("late connection and RPC rejections after a timeout do not go unhandled", async () => {
  const unhandled = [];
  const onUnhandledRejection = (error) => unhandled.push(error);
  process.on("unhandledRejection", onUnhandledRejection);
  try {
    for (const stage of ["connect", "listWorkspaceLabels"]) {
      const clock = fakeClock();
      const started = deferred();
      const pending = deferred();
      let closed = 0;
      const { pool, workspaces } = fixture(clock.globals, () => fakeClient({
        [stage]: () => { started.resolve(); return pending.promise; },
        close: async () => { closed++; },
      }));
      try {
        const timedOut = assert.rejects(workspaces.labels(host), /timed out/);
        await started.promise;
        clock.advanceBy(10_000);
        await timedOut;
        pending.reject(new Error(`Late ${stage} failure`));
        await flush();
        assert.equal(closed, 1);
        assert.deepEqual(unhandled, []);
      } finally {
        await pool.close();
      }
    }
  } finally {
    process.off("unhandledRejection", onUnhandledRejection);
  }
});

test("a timed-out or unloaded removal cannot write after its project list resolves", async () => {
  for (const stop of ["timeout", "unload"]) {
    const clock = fakeClock();
    const listing = deferred();
    let lists = 0;
    let writes = 0;
    let closed = 0;
    const { pool, projects } = fixture(clock.globals, async () => fakeClient({
      listProjects: () => { lists++; return listing.promise; },
      removeProject: async () => { writes++; },
      close: async () => { closed++; },
    }));
    const removing = assert.rejects(projects.removeProject({ ...host, projectId: "one" }), /timed out|closed|unavailable/);
    await flush();
    assert.equal(lists, 1);
    if (stop === "timeout") {
      clock.advanceBy(59_999);
      await flush();
      assert.equal(closed, 0);
      clock.advanceBy(1);
    } else await pool.close();
    await removing;
    listing.resolve({ projects: [{ projectId: "one" }] });
    await flush();
    await pool.close();
    assert.equal(writes, 0);
    assert.equal(closed, 1);
  }
});

// Paseo's daemon client, daemon files and `ws` ship inside the Paseo app, not in this repo.
// These fakes record how the plugin builds its connection from a given `paseo.pid`.
function hostModules(instance, credential) {
  const made = {};
  return {
    made,
    load: async () => ({
      DaemonClient: class { constructor(config) { made.config = config; } },
      control: {
        resolvePaseoHome: () => "/home/paseo",
        readDaemonInstance: async () => instance,
        readLocalCredentialForTarget: (home, listen) => { made.credentialFor = listen; return credential; },
      },
      WebSocket: class { constructor(target, protocols, options) { made.socket = { target, protocols, options }; } },
    }),
  };
}

test("a Paseo 0.22 daemon is reached through its owner socket without a credential (#94)", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pg-owner-"));
  const owner = process.platform === "win32" ? `\\\\.\\pipe\\pg-owner-${process.pid}` : path.join(dir, "owner.sock");
  const server = net.createServer();
  const accepted = new Promise((resolve) => server.once("connection", resolve));
  await new Promise((resolve) => server.listen(owner, resolve));
  try {
    const host = hostModules({ listen: "127.0.0.1:6767", ownerEndpoint: owner }, "old-token");
    await createLoader()("server/daemon.ts").createLocalDaemon(host.load);
    const { config } = host.made;
    assert.equal(config.url, "ws://localhost/ws");
    assert.equal(config.localCredential, undefined);
    assert.equal(host.made.credentialFor, undefined);

    config.webSocketFactory(config.url, { protocols: ["paseo"], headers: { origin: "plugin" } });
    const { target, protocols, options } = host.made.socket;
    assert.equal(target, "ws://localhost/ws");
    assert.deepEqual(plain(protocols), ["paseo"]);
    assert.deepEqual(plain(options.headers), { origin: "plugin" });
    const socket = options.createConnection();
    (await accepted).destroy();
    socket.destroy();
  } finally {
    await new Promise((resolve) => server.close(resolve));
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("a daemon without an owner socket keeps its listener and local credential", async () => {
  const host = hostModules({ listen: "127.0.0.1:6767" }, "old-token");
  await createLoader()("server/daemon.ts").createLocalDaemon(host.load);
  const { config } = host.made;
  assert.equal(config.url, "ws://127.0.0.1:6767/ws");
  assert.equal(config.localCredential(), "old-token");
  assert.equal(host.made.credentialFor, "127.0.0.1:6767");

  config.webSocketFactory(config.url, { protocols: ["paseo"] });
  const { options } = host.made.socket;
  assert.equal(options.createConnection, undefined);
  assert.equal(options.socketPath, undefined);
});

const running = (id) => ({ subagents: [{ id: `${id}-1`, parentAgentId: id, title: id, status: "running" }] });
const agents = (...ids) => ({ parents: ids.map((id) => ({ hostId: "host", id })) });
const shape = ({ subagents, unread }) => plain({ shown: subagents.map((item) => item.parentAgentId), unread });

test("a parent that never answers costs neither the other parents nor the connection", async () => {
  const clock = fakeClock();
  const ids = Array.from({ length: 12 }, (_, index) => `p${index}`);
  const labels = deferred();
  let closed = 0;
  const asked = [];
  const { pool, workspaces } = fixture(clock.globals, () => fakeClient({
    close: async () => { closed++; },
    listWorkspaceLabels: () => labels.promise,
    listProviderSubagents: (id) => {
      asked.push(id);
      return id === "p3" ? new Promise(() => {}) : Promise.resolve(running(id));
    },
  }));
  try {
    const reading = workspaces.subagents(agents(...ids));
    await flush();
    assert.deepEqual(asked, ids, "the others are not held up");
    clock.advanceBy(3_000);
    await flush();
    const labelRead = workspaces.labels(host);
    const others = ids.filter((id) => id !== "p3");
    assert.deepEqual(shape(await reading), { shown: others, unread: ["p3"] });

    // The next read neither waits for it nor asks it once more.
    clock.advanceBy(4_000);
    asked.length = 0;
    assert.deepEqual(shape(await workspaces.subagents(agents(...ids))), { shown: others, unread: ["p3"] });
    assert.deepEqual(asked, others);

    labels.resolve({ labels: [] });
    assert.deepEqual(plain(await labelRead), { labels: [] });
    assert.equal(closed, 0);
  } finally {
    await pool.close();
  }
});

test("many parents without an answer leave the rest for the next read instead of failing this one", async () => {
  const clock = fakeClock();
  const slow = Array.from({ length: 20 }, (_, index) => `slow${index}`);
  let closed = 0;
  const { pool, workspaces } = fixture(clock.globals, () => fakeClient({
    close: async () => { closed++; },
    listProviderSubagents: (id) => id === "last" ? Promise.resolve(running(id)) : new Promise(() => {}),
  }));
  const read = async () => {
    const reading = workspaces.subagents(agents(...slow, "last"));
    for (let step = 0; step < 4; step++) {
      await flush();
      clock.advanceBy(3_000);
    }
    return shape(await reading);
  };
  try {
    assert.deepEqual(await read(), { shown: [], unread: [...slow, "last"] });
    assert.deepEqual(await read(), { shown: ["last"], unread: slow });
    assert.equal(closed, 0);
  } finally {
    await pool.close();
  }
});

test("a slow answer is used by the next read, and a failed parent rests longer after every failure", async () => {
  const clock = fakeClock();
  const slow = deferred();
  const asked = [];
  let broken = true;
  const { pool, workspaces } = fixture(clock.globals, () => fakeClient({
    listProviderSubagents: async (id) => {
      asked.push(id);
      if (id === "slow") return slow.promise;
      if (broken) throw new Error("Model is no longer available");
      return running(id);
    },
  }));
  const read = async (...ids) => shape(await workspaces.subagents(agents(...ids)));
  try {
    const first = read("slow");
    await flush();
    clock.advanceBy(3_000);
    assert.deepEqual(await first, { shown: [], unread: ["slow"] });
    clock.advanceBy(2_000);
    slow.resolve(running("slow"));
    await flush();
    assert.deepEqual(await read("slow"), { shown: ["slow"], unread: [] });
    assert.deepEqual(asked, ["slow"], "one request for both reads");

    asked.length = 0;
    for (const rest of [15_000, 30_000, 60_000]) {
      assert.deepEqual(await read("broken"), { shown: [], unread: ["broken"] });
      clock.advanceBy(rest - 1);
      assert.deepEqual(await read("broken"), { shown: [], unread: ["broken"] });
      clock.advanceBy(1);
    }
    assert.equal(asked.length, 3);
    // Once it is at work again, it does not wait for the long rest after so many failures.
    await read("broken");
    clock.advanceBy(15_000);
    assert.deepEqual(shape(await workspaces.subagents({ ...agents("broken"), live: true })), { shown: [], unread: ["broken"] });
    assert.equal(asked.length, 5);
    clock.advanceBy(10 * 60_000);
    broken = false;
    assert.deepEqual(await read("broken"), { shown: ["broken"], unread: [] });
    broken = true;
    await read("broken");
    clock.advanceBy(15_000);
    broken = false;
    assert.deepEqual(await read("broken"), { shown: ["broken"], unread: [] }, "after an answer it starts over");
  } finally {
    await pool.close();
  }
});

test("a lost connection is no failure of the parents it was asked for", async () => {
  const clock = fakeClock();
  let created = 0;
  const { pool, workspaces } = fixture(clock.globals, () => {
    const lost = ++created === 1;
    return fakeClient({
      listProviderSubagents: async (id) => {
        if (lost) throw Object.assign(new Error("Connection lost"), { code: "DAEMON_CONNECTION_LOST" });
        return running(id);
      },
    });
  });
  try {
    await assert.rejects(workspaces.subagents(agents("a", "b")), /Connection lost/);
    assert.deepEqual(shape(await workspaces.subagents(agents("a", "b"))), { shown: ["a", "b"], unread: [] });
    assert.equal(created, 2);
  } finally {
    await pool.close();
  }
});
