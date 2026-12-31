const assert = require("node:assert/strict");
const { test } = require("node:test");
const React = require("react");
const { act, create } = require("react-test-renderer");
const { createLoader, flattenStyle, makeHarness, ref } = require("./helpers/loader.cjs");
const { themes } = require("./helpers/paseo-themes.cjs");

/** Draws rows in sections. `tops` says where each row's view is, from when it is drawn until it leaves. */
function mountSections(t, { platform = "web", still = false } = {}) {
  const load = createLoader({ "react-native": { Platform: { OS: platform } } }, { innerHeight: 600 });
  const { MovingRow, SectionMoves } = load("client/section-moves.tsx");
  const slides = [];
  const tops = {};
  // A row that stays the same view is at its new place once the update is on the page.
  const Row = ({ id }) => {
    React.useLayoutEffect(() => { if (nodes[id]) nodes[id].top = tops[id]; });
    return null;
  };
  const nodes = {};
  const list = { style: {}, parentElement: null };
  /** The document. `taken` gets the focus when the focused row leaves, instead of the body. */
  const page = { body: { name: "body" }, activeElement: null, taken: null };
  page.activeElement = page.body;
  // The project's block around the rows, one for all of them.
  const block = { style: {}, parentElement: list, contains: (other) => Object.values(nodes).includes(other) };
  const createNodeMock = (element) => {
    const { id } = element.props.children?.props ?? {};
    if (!id) return list;
    // Drawn anew: the browser has taken the old one, and the focus that was on it, off the page.
    if (nodes[id]?.contains(page.activeElement)) page.activeElement = page.taken ?? page.body;
    const top = tops[id];
    const rows = [0, 1].map(() => {
      const row = { contains: (other) => other === row, focus: () => { page.activeElement = row; } };
      return row;
    });
    const node = {
      style: {}, parentElement: block, contains: (other) => other === node || rows.includes(other),
      rows, ownerDocument: page, querySelectorAll: () => rows,
      top, getBoundingClientRect: () => ({ top: node.top, height: 28 }),
      animate(frames) {
        const animation = { effect: { getComputedTiming: () => ({ progress: 0.25 }) }, onfinish: null, cancel() { this.cancelled = true; } };
        slides.push({ id, from: frames[0].transform, node, block, animation });
        return animation;
      },
    };
    return (nodes[id] = node);
  };
  // As in By status: a row in another section is drawn anew.
  const dropped = { current: null };
  // One list per place that is named after a project.
  const asLists = (places) => {
    const lists = new Map();
    for (const [key, place] of Object.entries(places)) {
      if (place.startsWith("p:")) lists.set(place, [...(lists.get(place) ?? []), { key }]);
    }
    return lists;
  };
  const tree = (places) => React.createElement(SectionMoves, { places: new Map(Object.entries(places)), lists: asLists(places), dropped, still, ground: "#123456" },
    [...new Set(Object.values(places))].map((section) => React.createElement(React.Fragment, { key: section },
      Object.keys(places).filter((id) => places[id] === section).map((id) =>
        React.createElement(MovingRow, { key: id, id }, React.createElement(Row, { id }))))));
  let renderer;
  t.after(() => act(() => renderer.unmount()));
  return {
    slides, nodes, page, dropped, web: load("client/web.ts"),
    draw(places, next) {
      Object.assign(tops, next);
      act(() => {
        if (renderer) renderer.update(tree(places));
        else renderer = create(tree(places), { createNodeMock });
      });
      return slides.splice(0).map(({ id, from }) => `${id} ${from}`);
    },
  };
}

test("only the workspace whose section changed slides, from where it was", (t) => {
  const { draw } = mountSections(t);
  assert.deepEqual(draw({ a: "running", b: "running", c: "done" }, { a: 100, b: 130, c: 200 }), []);
  // The order inside a section is no move, nor is a new workspace.
  assert.deepEqual(draw({ b: "running", a: "running", c: "done", d: "done" }, { a: 130, b: 100, d: 230 }), []);
  assert.deepEqual(draw({ b: "running", c: "done", d: "done", a: "done" }, { a: 260 }), ["a translateY(-130px)"]);
});

test("movedKeys finds the fewest moves between two orders", () => {
  const { movedKeys } = createLoader()("client/model.ts");
  const moved = (before, after) => [...movedKeys([...before], [...after])].join("");
  assert.equal(moved("abcde", "abcde"), "");
  assert.equal(moved("abcde", "xacdye"), "", "new and missing keys are no move");
  assert.equal(moved("abcde", "eabcd"), "e");
  assert.equal(moved("abcde", "bcdea"), "a");
  assert.equal(moved("nabpc", "abpnc"), "n");
  assert.equal(moved("xaybz", "abxyz").length, 2);
});

test("a new order in a project slides the moved row over the ones that make room", (t) => {
  const { draw, nodes, web } = mountSections(t);
  draw({ a: "p:1", b: "p:1", c: "p:1", d: "p:1", other: "p:2" }, { a: 100, b: 130, c: 160, d: 190, other: 300 });
  // c goes to the top: a and b make room, d and the other project stay.
  assert.deepEqual(draw({ c: "p:1", a: "p:1", b: "p:1", d: "p:1", other: "p:2" }, { c: 100, a: 130, b: 160 }),
    ["a translateY(-30px)", "b translateY(-30px)", "c translateY(60px)"]);
  assert.deepEqual({ ...nodes.c.style }, { zIndex: "1", backgroundColor: "#123456" });
  assert.deepEqual({ ...nodes.a.style }, {}, "rows that make room stay below");
  assert.equal(web.slideOffset(nodes.a), -22.5);
});

test("a row that comes, goes or is dropped by hand does not slide", (t) => {
  const { draw, dropped } = mountSections(t);
  draw({ a: "p:1", b: "p:1", c: "p:1" }, { a: 100, b: 130, c: 160 });
  assert.deepEqual(draw({ x: "p:1", a: "p:1", b: "p:1", c: "p:1" }, { x: 100, a: 130, b: 160, c: 190 }), []);
  assert.deepEqual(draw({ a: "p:1", b: "p:1", c: "p:1" }, { a: 100, b: 130, c: 160 }), []);
  dropped.current = "c";
  assert.deepEqual(draw({ c: "p:1", a: "p:1", b: "p:1" }, { c: 100, a: 130, b: 160 }),
    ["a translateY(-30px)", "b translateY(-30px)"]);
  assert.equal(dropped.current, null);
  // The next move of the same row is not by hand.
  assert.deepEqual(draw({ a: "p:1", b: "p:1", c: "p:1" }, { a: 100, b: 130, c: 160 }),
    ["c translateY(-60px)", "a translateY(30px)", "b translateY(30px)"]);
});

test("a row that has to turn round leaves nothing of its first slide behind", (t) => {
  const { draw, nodes, slides } = mountSections(t);
  const started = [];
  const { push } = slides;
  slides.push = (slide) => { started.push(slide); return push.call(slides, slide); };
  draw({ a: "p:1", b: "p:1", c: "p:1" }, { a: 100, b: 130, c: 160 });
  draw({ c: "p:1", a: "p:1", b: "p:1" }, { c: 100, a: 130, b: 160 });
  const first = started.find((slide) => slide.id === "c" );
  const node = first.node;
  draw({ a: "p:1", b: "p:1", c: "p:1" }, { a: 100, b: 130, c: 160 });
  assert.equal(first.animation.cancelled, true);
  assert.equal(first.animation.onfinish, null);
  const second = started.filter((slide) => slide.id === "c").at(-1);
  assert.equal(nodes.c, node, "the same row");
  assert.equal(node.style.zIndex, "1", "still on its way");
  second.animation.onfinish();
  assert.deepEqual({ ...node.style }, { zIndex: "", backgroundColor: "" });
});

test("a row slides above the others on the sidebar's ground, and nothing of that stays", (t) => {
  const { draw, nodes, slides, web } = mountSections(t);
  draw({ a: "running" }, { a: 100 });
  let animation;
  const { push } = slides;
  slides.push = (slide) => { animation = slide; return push.call(slides, slide); };
  draw({ a: "done" }, { a: 300 });
  const { node, block } = animation;
  assert.equal(node, nodes.a);
  assert.deepEqual({ ...node.style }, { zIndex: "1", backgroundColor: "#123456" });
  assert.deepEqual({ ...block.style }, { zIndex: "1" });
  // A quarter of the way there, 150 of the 200 pixels are left.
  assert.equal(web.slideOffset(node), -150);
  assert.equal(web.slideOffset(block), 0);
  animation.animation.onfinish();
  assert.deepEqual({ ...node.style }, { zIndex: "", backgroundColor: "" });
  assert.deepEqual({ ...block.style }, { zIndex: "" });
  assert.equal(web.slideOffset(node), 0);
});

test("a row that arrives leaves its project above the others while another row in it still slides", (t) => {
  const { draw, slides } = mountSections(t);
  draw({ a: "running", b: "running" }, { a: 100, b: 130 });
  const started = [];
  const { push } = slides;
  slides.push = (slide) => { started.push(slide); return push.call(slides, slide); };
  draw({ a: "done", b: "running" }, { a: 300, b: 100 });
  draw({ a: "done", b: "done" }, { b: 330 });
  const [first, second] = started;
  first.animation.onfinish();
  assert.equal(first.node.style.zIndex, "");
  assert.equal(first.block.style.zIndex, "1", "the second row is still on its way");
  assert.equal(second.node.style.zIndex, "1");
  second.animation.onfinish();
  assert.equal(second.block.style.zIndex, "");
});

test("a row far out of sight slides in from the edge, and one that stays out of sight does not slide", (t) => {
  const { draw } = mountSections(t);
  draw({ a: "running", b: "running", c: "running" }, { a: 5000, b: -900, c: 900 });
  assert.deepEqual(draw({ a: "done", b: "done", c: "done" }, { a: 200, b: 100, c: 4000 }),
    ["a translateY(400px)", "b translateY(-128px)"]);
});

test("the keyboard stays on a workspace whose section changes, also with less motion", (t) => {
  for (const still of [false, true]) {
    const { draw, nodes, page } = mountSections(t, { still });
    draw({ a: "running", b: "running" }, { a: 100, b: 130 });
    const old = nodes.a;
    // The second row of the workspace, such as one of its subagents.
    page.activeElement = old.rows[1];
    draw({ a: "done", b: "running" }, { a: 300, b: 100 });
    assert.notEqual(nodes.a, old, "the row is drawn anew");
    assert.equal(page.activeElement, nodes.a.rows[1]);
    // A row that stays, and a field that took the focus in the same update, are left alone.
    page.activeElement = nodes.b.rows[0];
    draw({ a: "running", b: "running" }, { a: 100, b: 130 });
    assert.equal(page.activeElement, nodes.b.rows[0]);
    page.activeElement = nodes.a.rows[0];
    page.taken = { name: "field" };
    draw({ a: "done", b: "running" }, { a: 300, b: 100 });
    assert.equal(page.activeElement, page.taken);
  }
});

test("rows change place without moving with less motion and in the phone apps", (t) => {
  for (const options of [{ still: true }, { platform: "ios" }]) {
    const { draw } = mountSections(t, options);
    draw({ a: "running" }, { a: 100 });
    assert.deepEqual(draw({ a: "done" }, { a: 300 }), [], JSON.stringify(options));
  }
});

const api = {
  ref: ref("project", "host-a", "api"), hostId: "host-a", displayName: "Api", rootPath: "/api", iconRevision: null,
};
const workspace = (name, indicator, project = api.ref) => ({
  ref: ref("workspace", "host-a", name), hostId: "host-a", id: name, name, title: name, project,
  status: indicator, indicator, statusEnteredAt: null, pinnedAt: null, labels: [], background: false, branch: null,
  createdAt: "2026-01-01T10:00:00Z", lastPromptAt: null, archivingAt: null, diffStat: null,
});

test("By status tells its rows which section they are in, with or without a project", (t) => {
  const workspaces = [workspace("a", "running"), workspace("b", "done"), workspace("loose", "attention", null)];
  const harness = makeHarness({ locale: "en", mode: "status", projects: [api], workspaces });
  const { root } = harness.mount();
  t.after(() => harness.unmount());
  const { MovingRow, SectionMoves } = harness.load("client/section-moves.tsx");
  const places = () => Object.fromEntries(root.findByType(SectionMoves).props.places);
  const [a, b, loose] = workspaces.map((item) => item.ref.key);
  assert.deepEqual(places(), { [a]: "s:running", [b]: "s:done", [loose]: "s:attention" });
  assert.deepEqual(root.findAllByType(MovingRow).map((row) => row.props.id), [loose, a, b]);
  act(() => { workspaces[0].indicator = "failed"; harness.rerender(); });
  assert.equal(places()[a], "s:failed");
});

test("a section's title has the color of its dot, readable in every theme, and Done stays grey", (t) => {
  const statuses = {
    needs_input: "Needs input", failed: "Failed", attention: "Ready to review", running: "Working", waiting: "Waiting", done: "Done",
  };
  const workspaces = Object.keys(statuses).map((status) => workspace(status, status));
  for (const [name, { colors: themeColors }] of Object.entries(themes)) {
    for (const picked of [
      {}, { runningColor: "#D6409F" },
      { runningColor: "#0090FF", needsInputColor: "#8E4EC6", failedColor: "#F76B15", attentionColor: "#D6409F" },
    ]) {
      const harness = makeHarness({ locale: "en", mode: "status", projects: [api], workspaces, themeColors, appearance: picked });
      const { root } = harness.mount();
      const { ink } = harness.load("client/colors.ts");
      const theme = { colors: themeColors };
      const colors = Object.values(statuses).map((label) => {
        const text = root.findByProps({ accessibilityLabel: `Collapse ${label}`, accessibilityRole: "button" })
          .findAllByType("Text").find((node) => node.props.children === label);
        return flattenStyle(text.props.style).color;
      });
      const { statusWarning, statusDanger, statusSuccess, accent, foregroundMuted } = themeColors;
      const working = picked.runningColor ?? accent;
      assert.deepEqual(colors, [
        ...[
          picked.needsInputColor ?? statusWarning, picked.failedColor ?? statusDanger, picked.attentionColor ?? statusSuccess,
          working, working,
        ].map((color) => ink(theme, color)),
        foregroundMuted,
      ], name);
      harness.unmount();
    }
  }
});

test("a larger title size changes the section titles only, and their rows never clip them", (t) => {
  const workspaces = [workspace("a", "running"), workspace("b", "done")];
  const draw = (appearance) => {
    const harness = makeHarness({ locale: "en", mode: "status", projects: [api], workspaces, appearance });
    const { root } = harness.mount();
    t.after(() => harness.unmount());
    const header = (label) => root.findByProps({ accessibilityLabel: `Collapse ${label}`, accessibilityRole: "button" });
    const titles = ["Working", "Done"].map((label) => {
      const { fontSize, lineHeight } = flattenStyle(header(label).findAllByType("Text").find((node) => node.props.children === label).props.style);
      return { fontSize, lineHeight, row: flattenStyle(header(label).props.style).minHeight };
    });
    const others = root.findAllByType("Text").filter((node) => !["Working", "Done"].includes(node.props.children))
      .map((node) => flattenStyle(node.props.style).fontSize);
    return { titles, others };
  };
  for (const textSize of [11, 17]) {
    const normal = draw({ textSize });
    for (const [statusTitleSize, larger] of [["large", 2], ["xlarge", 4]]) {
      const { titles, others } = draw({ textSize, statusTitleSize, density: "compact" });
      titles.forEach((title, index) => {
        assert.equal(title.fontSize, normal.titles[index].fontSize + larger);
        assert.ok(title.lineHeight > title.fontSize && title.row >= title.lineHeight, JSON.stringify(title));
      });
      assert.deepEqual(others, normal.others);
    }
  }
});
