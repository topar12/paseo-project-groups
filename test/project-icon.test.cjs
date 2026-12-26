const assert = require("node:assert/strict");
const { createHash } = require("node:crypto");
const { test } = require("node:test");
const React = require("react");
const { act, create } = require("react-test-renderer");
const reactQuery = require("@tanstack/react-query");
const { QueryClient, QueryClientProvider } = reactQuery;
const { createLoader, noopDrag, plain, theme } = require("./helpers/loader.cjs");

const loadServer = createLoader();
const { createDaemonConnection } = loadServer("server/daemon.ts");
const { createProjectIconReader, renderableIcon } = loadServer("server/project-icon.ts");

function iconReader(create) {
  const connection = createDaemonConnection(async () => ({ connect: async () => {}, ...await create() }));
  return { ...createProjectIconReader(connection), close: connection.close };
}
const raster = { mimeType: "image/png", data: "aWNvbg==" };
const uri = "data:image/png;base64,aWNvbg==";

test("new icon queries refresh the daemon snapshot after a project icon changes", async () => {
  let stored = null;
  let snapshot = null;
  let refreshed = 0;
  const reader = iconReader(async () => ({
    getLastServerInfoMessage: () => ({ serverId: "host" }),
    listProjects: async () => {
      refreshed++;
      snapshot = stored;
      return { projects: [] };
    },
    getProjectIcon: async () => ({ icon: snapshot }),
    close: async () => {},
  }));
  try {
    assert.equal((await reader.read({ hostId: "host", projectId: "one" })).icon, null);
    stored = raster;
    assert.equal((await reader.read({ hostId: "host", projectId: "one" })).icon.uri, uri);
    assert.equal(refreshed, 2);
  } finally {
    await reader.close();
  }
});

test("the icon reader shares its host connection and closes it on teardown", async () => {
  let connections = 0;
  let closed = 0;
  let refreshed = 0;
  const ids = [];
  const reader = iconReader(async () => {
    connections++;
    return {
      getLastServerInfoMessage: () => ({ serverId: "host-a" }),
      listProjects: async () => {
        refreshed++;
        return { projects: [] };
      },
      getProjectIcon: async (id) => {
        ids.push(id);
        return { icon: raster };
      },
      close: async () => closed++,
    };
  });
  const [first, second] = await Promise.all([
    reader.read({ hostId: "host-a", projectId: "one" }),
    reader.read({ hostId: "host-a", projectId: "two" }),
  ]);
  assert.equal(first.icon.uri, uri);
  assert.equal(second.icon.uri, uri);
  assert.equal(connections, 1);
  assert.equal(refreshed, 1);
  assert.deepEqual(ids, ["one", "two"]);
  await reader.close();
  assert.equal(closed, 1);
  await assert.rejects(reader.read({ hostId: "host-a", projectId: "one" }), /closed/);
});

test("another host's project ID is never queried on the local daemon", async () => {
  let reads = 0;
  const reader = iconReader(async () => ({
    getLastServerInfoMessage: () => ({ serverId: "host-a" }),
    listProjects: async () => assert.fail("another host must not refresh local projects"),
    getProjectIcon: async () => {
      reads++;
      return { icon: raster };
    },
    close: async () => {},
  }));
  assert.equal((await reader.read({ hostId: "host-b", projectId: "one" })).icon, null);
  assert.equal(reads, 0);
  await reader.close();
});

test("a disconnected icon client is replaced on the next read", async () => {
  let connections = 0;
  let closed = 0;
  const reader = iconReader(async () => {
    const failed = ++connections === 1;
    return {
      getLastServerInfoMessage: () => ({ serverId: "host" }),
      listProjects: async () => ({ projects: [] }),
      getProjectIcon: async () => {
        if (failed) throw Object.assign(new Error("Connection lost"), { code: "DAEMON_CONNECTION_LOST" });
        return { icon: raster };
      },
      close: async () => closed++,
    };
  });
  await assert.rejects(reader.read({ hostId: "host", projectId: "one" }), /Connection lost/);
  assert.equal(closed, 1);
  assert.equal((await reader.read({ hostId: "host", projectId: "one" })).icon.uri, uri);
  assert.equal(connections, 2);
  await reader.close();
});

test("a rejected snapshot refresh can be retried on the same connection", async () => {
  let connections = 0;
  let closed = 0;
  let refreshes = 0;
  const reader = iconReader(async () => {
    connections++;
    return {
      getLastServerInfoMessage: () => ({ serverId: "host" }),
      listProjects: async () => {
        if (++refreshes === 1) throw new Error("Refresh unavailable");
        return { projects: [] };
      },
      getProjectIcon: async () => ({ icon: raster }),
      close: async () => closed++,
    };
  });
  await assert.rejects(reader.read({ hostId: "host", projectId: "one" }), /Refresh unavailable/);
  assert.equal(closed, 0);
  assert.equal((await reader.read({ hostId: "host", projectId: "one" })).icon.uri, uri);
  assert.equal(connections, 1);
  await reader.close();
  assert.equal(closed, 1);
});

test("teardown during a snapshot refresh prevents a later icon read", async () => {
  let finishRefresh;
  let beginRefresh;
  const started = new Promise((resolve) => {
    beginRefresh = resolve;
  });
  const refreshing = new Promise((resolve) => {
    finishRefresh = resolve;
  });
  let reads = 0;
  const reader = iconReader(async () => ({
    getLastServerInfoMessage: () => ({ serverId: "host" }),
    listProjects: () => {
      beginRefresh();
      return refreshing;
    },
    getProjectIcon: async () => {
      reads++;
      return { icon: raster };
    },
    close: async () => {},
  }));
  const pending = assert.rejects(reader.read({ hostId: "host", projectId: "one" }), /closed/);
  await started;
  await reader.close();
  finishRefresh({ projects: [] });
  await pending;
  assert.equal(reads, 0);
});

test("missing images and unsupported or unsafe SVGs keep the folder fallback", () => {
  assert.equal(renderableIcon(null), null);
  assert.equal(renderableIcon({ ...raster, mimeType: "image/x-icon" }), null);
  for (const svg of [
    "<svg><script>alert(1)</script></svg>",
    '<svg><image href="https://example.com/icon.png" /></svg>',
    "<svg><style>.x{fill:red}</style></svg>",
  ]) {
    assert.equal(renderableIcon({ mimeType: "image/svg+xml", data: Buffer.from(svg).toString("base64") }), null);
  }
  const svg = '<svg viewBox="0 0 24 24"><path fill="red" d="M0 0h24v24H0z"/></svg>';
  const icon = renderableIcon({
    mimeType: "image/svg+xml",
    data: Buffer.from(`<?xml version="1.0"?>${svg}`).toString("base64"),
  });
  assert.equal(icon.kind, "svg");
  assert.equal(icon.svg, svg);
});

async function mountIcon(t, options = {}) {
  let revision = "revision-one";
  let calls = 0;
  let result = options.result ?? { icon: { kind: "image", uri } };
  const inputs = [];
  const read = async (input) => {
    inputs.push(plain(input));
    calls++;
    if (options.error) throw new Error("Host unavailable");
    return result;
  };
  const load = createLoader({
    "@getpaseo/plugin/client": {
      useProject: (_ref, selector) => selector({ iconRevision: revision }),
      useRpc: () => read,
    },
    "@tanstack/react-query": reactQuery,
  });
  const { ProjectIcon } = load("client/project-icon.tsx");
  const { DecorIcon } = load("client/decor.tsx");
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
  let props = {
    reference: { hostId: "host", id: "one" },
    icon: null,
    color: "#777777",
    size: 13,
    ...options.props,
  };
  let renderer;
  const render = () => React.createElement(QueryClientProvider, { client }, React.createElement(ProjectIcon, props));
  const settle = () =>
    act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 10));
    });
  await act(() => {
    renderer = create(render());
  });
  await settle();
  t.after(async () => {
    await act(() => renderer.unmount());
    client.clear();
  });
  return {
    renderer,
    client,
    DecorIcon,
    calls: () => calls,
    inputs,
    async update(patch, nextRevision = revision, nextResult = result) {
      props = { ...props, ...patch };
      revision = nextRevision;
      result = nextResult;
      await act(() => renderer.update(render()));
      await settle();
    },
  };
}

test("Paseo images retain their colors and fall back if image decoding fails", async (t) => {
  const { renderer, DecorIcon } = await mountIcon(t);
  const image = renderer.root.findByType("Image");
  assert.equal(image.props.source.uri, uri);
  assert.equal(image.props.resizeMode, "contain");
  assert.equal(image.props.style.tintColor, undefined);
  await act(() => image.props.onError());
  assert.equal(renderer.root.findByType(DecorIcon).props.fallback, "Folder");
});

test("plugin overrides skip image requests and resetting restores Paseo's icon", async (t) => {
  const icon = await mountIcon(t, { props: { icon: "emoji:🚀" } });
  assert.equal(icon.calls(), 0);
  assert.equal(icon.renderer.root.findByType(icon.DecorIcon).props.icon, "emoji:🚀");
  await icon.update({ icon: null });
  assert.equal(icon.calls(), 1);
  assert.equal(icon.renderer.root.findByType("Image").props.source.uri, uri);
});

test("icon revision changes fetch new images while ordinary renders use the cache", async (t) => {
  const icon = await mountIcon(t);
  await icon.update({ color: "#123456" });
  assert.equal(icon.calls(), 1);
  await icon.update({}, "revision-two", { icon: { kind: "image", uri: "data:image/png;base64,bmV3" } });
  assert.equal(icon.calls(), 2);
  assert.deepEqual(icon.inputs, [
    { hostId: "host", projectId: "one", revision: "revision-one" },
    { hostId: "host", projectId: "one", revision: "revision-two" },
  ]);
  assert.equal(icon.renderer.root.findByType("Image").props.source.uri, "data:image/png;base64,bmV3");
});

test("safe SVG icons use Paseo's native-capable SVG renderer", async (t) => {
  const svg = '<svg viewBox="0 0 24 24" />';
  const { renderer } = await mountIcon(t, { result: { icon: { kind: "svg", svg } } });
  assert.equal(renderer.root.findByType("Icon").props.icon.svg, svg);
});

test("missing icons and failed requests leave the project usable with a folder", async (t) => {
  for (const options of [{ result: { icon: null } }, { error: true }]) {
    const { renderer, DecorIcon } = await mountIcon(t, options);
    assert.equal(renderer.root.findByType(DecorIcon).props.fallback, "Folder");
  }
});

test("project rows honor the icon visibility setting and keep overrides visible", async (t) => {
  const noop = () => {};
  let showProjectIcons = true;
  let override = null;
  const load = createLoader({
    "@getpaseo/plugin/client": {
      useProject: (_ref, selector) => selector({ displayName: "Project", iconRevision: null }),
      useWorkspaces: () => [],
    },
  });
  const { ProjectBlock } = load("client/rows.tsx");
  const { ProjectIcon } = load("client/project-icon.tsx");
  const { DEFAULT_APPEARANCE, LookContext, lookFrom } = load("client/look.tsx");
  const { DecorationsContext } = load("client/decor.tsx");
  const { DragProvider } = load("client/drag.tsx");
  const props = {
    reference: { key: "host:one", id: "one", hostId: "host" },
    nested: false,
    subProjects: [],
    collapsed: true,
    renderWorkspace: () => null,
    view: { theme, layout: { compact: true, platform: "web" }, active: { workspace: null }, navigation: {} },
  };
  const render = () =>
    React.createElement(
      LookContext.Provider,
      { value: lookFrom({ ...DEFAULT_APPEARANCE, showProjectIcons }) },
      React.createElement(
        DecorationsContext.Provider,
        { value: { values: { groups: {}, projects: {}, workspaces: {} }, get: () => ({ icon: override, color: null }), open: noop } },
        React.createElement(DragProvider, { value: noopDrag }, React.createElement(ProjectBlock, props)),
      ),
    );
  let renderer;
  await act(() => {
    renderer = create(render());
  });
  t.after(async () => act(() => renderer.unmount()));
  assert.equal(renderer.root.findByType(ProjectIcon).props.reference, props.reference);
  showProjectIcons = false;
  await act(() => renderer.update(render()));
  assert.equal(renderer.root.findAllByType(ProjectIcon).length, 0);
  override = "lucide:Rocket";
  await act(() => renderer.update(render()));
  assert.equal(renderer.root.findByType(ProjectIcon).props.icon, override);
});


test("a business error on one icon leaves an overlapping icon read connected", async () => {
  let closed = 0;
  let resolveOther;
  const other = new Promise((resolve) => { resolveOther = resolve; });
  const reader = iconReader(async () => ({
    getLastServerInfoMessage: () => ({ serverId: "host" }),
    listProjects: async () => ({ projects: [{ projectId: "one" }, { projectId: "two" }] }),
    getProjectIcon: async (id) => id === "one" ? { icon: null, error: "Project not found" } : other,
    close: async () => {
      closed++;
      resolveOther({ icon: null, error: "Connection closed" });
    },
  }));
  try {
    const results = Promise.allSettled(["one", "two"].map((projectId) => reader.read({ hostId: "host", projectId })));
    // Let the rejected RPC settle before responding to the other request.
    await new Promise(setImmediate);
    resolveOther({ icon: raster });
    const [failed, succeeded] = await results;
    assert.match(failed.reason.message, /Project not found/);
    assert.equal(succeeded.value?.icon.uri, uri);
    assert.equal(closed, 0);
  } finally {
    await reader.close();
  }
});

const MAX_ICON_BYTES = 512 * 1024;

test("raster icon size is inclusive and invalid base64 is rejected", () => {
  for (const size of [MAX_ICON_BYTES - 1, MAX_ICON_BYTES, MAX_ICON_BYTES + 1]) {
    const data = Buffer.alloc(size).toString("base64");
    const icon = renderableIcon({ mimeType: "image/webp", data });
    if (size <= MAX_ICON_BYTES) assert.equal(icon?.uri, `data:image/webp;base64,${data}`);
    else assert.equal(icon, null);
  }
  for (const data of ["", "a", "aA", "ab=c", "ab?=", "ab==", "aWN=", "aA==\n", "____", "===="]) {
    assert.equal(renderableIcon({ mimeType: "image/png", data }), null, JSON.stringify(data));
  }
});

test("oversized SVG is rejected before decoding and malformed UTF-8 is rejected", () => {
  let decodes = 0;
  const { renderableIcon: render } = createLoader({}, {
    Buffer: { from(...args) { decodes++; return Buffer.from(...args); } },
  })("server/project-icon.ts");
  const oversized = Buffer.alloc(MAX_ICON_BYTES + 1).toString("base64");
  assert.equal(render({ mimeType: "image/svg+xml", data: oversized }), null);
  assert.equal(decodes, 0);
  const data = Buffer.concat([Buffer.from("<svg><title>"), Buffer.from([0xff]), Buffer.from("</title></svg>")]);
  assert.equal(render({ mimeType: "image/svg+xml", data: data.toString("base64") }), null);
});

test("project icon RPC limits SVG and raster output and accepts nullable or omitted revisions", () => {
  const { projectIconRpc } = createLoader()("shared/rpc.ts");
  const input = { hostId: "host", projectId: "one" };
  for (const revision of [null, undefined, "rev"]) {
    assert.equal(projectIconRpc.input.safeParse({ ...input, revision }).success, true);
  }
  assert.equal(projectIconRpc.input.safeParse({ ...input, revision: 1 }).success, false);
  assert.equal(projectIconRpc.output.safeParse({ icon: { kind: "svg", svg: "x".repeat(64 * 1024 + 1) } }).success, false);
  const maxRaster = `data:image/jpeg;base64,${Buffer.alloc(MAX_ICON_BYTES).toString("base64")}`;
  assert.equal(projectIconRpc.output.safeParse({ icon: { kind: "image", uri: maxRaster } }).success, true);
  assert.equal(projectIconRpc.output.safeParse({ icon: { kind: "image", uri: maxRaster + "A" } }).success, false);
});

function iconProject(projectId, icon, customRevision) {
  const source = customRevision ? "custom" : "automatic";
  const revision = icon ? `${source}:${createHash("sha256")
    .update(icon.mimeType).update("\0").update(icon.data).digest("hex")}` : `${source}:none:${customRevision ?? "v1"}`;
  return { projectId, projectIconRevision: revision, projectCustomIconRevision: customRevision ?? null };
}

test("32 revisioned reads and a staggered read share one snapshot refresh", async () => {
  let refreshes = 0;
  const project = iconProject("one", raster);
  const reader = iconReader(async () => ({
    getLastServerInfoMessage: () => ({ serverId: "host" }),
    listProjects: async () => { refreshes++; return { projects: [project] }; },
    getProjectIcon: async () => ({ icon: raster }),
    close: async () => {},
  }));
  const read = () => reader.read({ hostId: "host", projectId: "one", revision: project.projectIconRevision });
  try {
    const results = await Promise.all(Array.from({ length: 32 }, read));
    assert.ok(results.every(({ icon }) => icon?.uri === uri));
    assert.equal((await read()).icon.uri, uri);
    assert.equal(refreshes, 1);
  } finally {
    await reader.close();
  }
});

test("a newer revision does not reuse old in-flight bytes or cause duplicate refreshes", async () => {
  const updated = { ...raster, data: "bmV3" };
  let releaseRefresh;
  let startRefresh;
  const started = new Promise((resolve) => { startRefresh = resolve; });
  const blocked = new Promise((resolve) => { releaseRefresh = resolve; });
  let current = raster;
  let snap;
  let refreshes = 0;
  const reader = iconReader(async () => ({
    getLastServerInfoMessage: () => ({ serverId: "host" }),
    listProjects: async () => {
      const captured = current;
      if (++refreshes === 1) {
        startRefresh();
        await blocked;
      }
      snap = captured;
      return { projects: [iconProject("one", captured)] };
    },
    getProjectIcon: async () => ({ icon: snap }),
    close: async () => {},
  }));
  const read = (icon) => reader.read({ hostId: "host", projectId: "one", revision: iconProject("one", icon).projectIconRevision });
  try {
    const older = Promise.allSettled([read(raster)]);
    await started;
    current = updated;
    const newer = Promise.all(Array.from({ length: 32 }, () => read(updated)));
    await new Promise(setImmediate);
    releaseRefresh();
    assert.ok((await newer).every(({ icon }) => icon?.uri === "data:image/png;base64,bmV3"));
    const [old] = await older;
    if (old.status === "fulfilled") assert.equal(old.value.icon.uri, uri);
    else assert.match(old.reason.message, /revision/i);
    assert.equal(refreshes, 2);
  } finally {
    releaseRefresh();
    await reader.close();
  }
});

test("a matching custom revision cannot be cached with bytes from a different snapshot", async () => {
  const project = iconProject("one", raster, "custom-id");
  let icon = null;
  const reader = iconReader(async () => ({
    getLastServerInfoMessage: () => ({ serverId: "host" }),
    listProjects: async () => ({ projects: [project] }),
    getProjectIcon: async () => ({ icon }),
    close: async () => {},
  }));
  const read = () => reader.read({ hostId: "host", projectId: "one", revision: "custom-id" });
  try {
    await assert.rejects(read(), /revision/i);
    icon = { ...raster, data: "b2xk" };
    await assert.rejects(read(), /revision/i);
    icon = raster;
    assert.equal((await read()).icon.uri, uri);
  } finally {
    await reader.close();
  }
});

test("older daemons can serve icons using only the custom revision", async (t) => {
  const reader = iconReader(async () => ({
    getLastServerInfoMessage: () => ({ serverId: "host" }),
    listProjects: async () => ({ projects: [{ projectId: "one", projectCustomIconRevision: "custom-id" }] }),
    getProjectIcon: async () => ({ icon: raster }),
    close: async () => {},
  }));
  t.after(reader.close);
  const input = { hostId: "host", projectId: "one", revision: "custom-id" };
  assert.equal((await reader.read(input)).icon.uri, uri);
  await assert.rejects(reader.read({ ...input, revision: "stale-custom-id" }), /revision/i);
});

test("staggered legacy reads reuse a snapshot while the first icon is still in flight", async () => {
  let refreshes = 0;
  let releaseIcon;
  const firstIcon = new Promise((resolve) => { releaseIcon = resolve; });
  const reader = iconReader(async () => ({
    getLastServerInfoMessage: () => ({ serverId: "host" }),
    listProjects: async () => { refreshes++; return { projects: [] }; },
    getProjectIcon: (id) => id === "one" ? firstIcon : Promise.resolve({ icon: raster }),
    close: async () => {},
  }));
  try {
    const first = reader.read({ hostId: "host", projectId: "one" });
    await new Promise(setImmediate);
    assert.equal((await reader.read({ hostId: "host", projectId: "two", revision: null })).icon.uri, uri);
    releaseIcon({ icon: raster });
    assert.equal((await first).icon.uri, uri);
    assert.equal(refreshes, 1);
    await reader.read({ hostId: "host", projectId: "one" });
    assert.equal(refreshes, 2);
  } finally {
    releaseIcon({ icon: raster });
    await reader.close();
  }
});

test("SVG size is inclusive and above the renderer's byte budget never decodes", () => {
  let decodes = 0;
  const { renderableIcon: render } = createLoader({}, {
    Buffer: { from(...args) { decodes++; return Buffer.from(...args); } },
  })("server/project-icon.ts");
  const limit = 64 * 1024;
  const svgAt = (size) => `<svg><desc>${"a".repeat(size - 24)}</desc></svg>`;
  for (const size of [limit - 1, limit, limit + 1]) {
    const svg = svgAt(size);
    assert.equal(Buffer.byteLength(svg), size);
    const result = render({ mimeType: "image/svg+xml", data: Buffer.from(svg).toString("base64") });
    assert.equal(result?.svg, size <= limit ? svg : undefined);
  }
  assert.equal(decodes, 2);
});
