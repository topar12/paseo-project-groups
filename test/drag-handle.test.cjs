const assert = require("node:assert/strict");
const { test } = require("node:test");
const React = require("react");
const { act, create } = require("react-test-renderer");
const { createLoader } = require("./helpers/loader.cjs");

const drag = createLoader()("client/drag.tsx");

/** Renders a row's drag handle with a fake controller. Returns the handle and the press count. */
function mount({ mouse, dragging = () => false }) {
  const controller = { armTouch: () => !mouse, release: () => {}, isDragging: dragging };
  const pressed = { count: 0 };
  let handle;
  function Row() {
    handle = drag.useDragHandle({ kind: "group", id: "g1", label: "Group" }, () => {
      pressed.count += 1;
    });
    return null;
  }
  act(() => {
    create(React.createElement(drag.DragProvider, { value: controller }, React.createElement(Row)));
  });
  return { handle, pressed };
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 5));

test("a still mouse long press runs the row's press on release", async () => {
  const { handle, pressed } = mount({ mouse: true });
  handle.onLongPress();
  handle.onPressOut();
  await settle();
  assert.equal(pressed.count, 1);
});

test("a mouse long press that turns into a drag does not press the row", async () => {
  const { handle, pressed } = mount({ mouse: true, dragging: () => true });
  handle.onLongPress();
  handle.onPressOut();
  await settle();
  assert.equal(pressed.count, 0);
});

test("a touch long press only arms the drag", async () => {
  const { handle, pressed } = mount({ mouse: false });
  handle.onLongPress();
  handle.onPressOut();
  await settle();
  assert.equal(pressed.count, 0);
});

test("a short press leaves the press to the row", async () => {
  const { handle, pressed } = mount({ mouse: true });
  handle.onPressOut();
  await settle();
  assert.equal(pressed.count, 0);
});

/** The drag controller of a list with three groups, 30 points apart. `log` records each draw of the list. */
function mountList(t, globals = {}) {
  let surface;
  const load = createLoader({
    "react-native": { PanResponder: { create: (config) => ((surface = config), { panHandlers: {} }) } },
  }, globals);
  const { useDragController } = load("client/drag.tsx");
  const { useStore } = load("client/store.ts");
  const list = { draws: 0, shown: [], drops: [] };
  const at = (y, height = 30) => ({ measureInWindow: (report) => report(0, y, 200, height) });
  const viewport = { current: at(0, 600) };
  const scroll = { current: null };
  const Indicator = ({ hit }) => {
    list.shown.push(useStore(hit)?.target ?? null);
    return null;
  };
  function List() {
    list.draws += 1;
    list.view = useDragController(viewport, scroll, (_subject, target) => list.drops.push(target));
    return React.createElement(Indicator, { hit: list.view.hit });
  }
  let renderer;
  act(() => { renderer = create(React.createElement(List)); });
  t.after(() => act(() => renderer.unmount()));
  ["a", "b", "c"].forEach((groupId, index) =>
    list.view.controller.register(`g:${groupId}`, { kind: "group", groupId }, at(index * 30)));
  return {
    list,
    start: () =>
      act(() => {
        surface.onStartShouldSetPanResponderCapture();
        list.view.controller.press({ kind: "project", key: "p", label: "P" });
        surface.onPanResponderGrant(null, { moveX: 100, moveY: 5 });
      }),
    move: (moveY, moveX = 100) => act(() => surface.onPanResponderMove(null, { moveX, moveY })),
    release: () => act(() => surface.onPanResponderRelease()),
  };
}

test("moving over rows draws the drop indicator, not the list", (t) => {
  const { list, start, move, release } = mountList(t);
  start();
  const { draws } = list;
  for (const y of [40, 70, 75, 5]) move(y);
  assert.equal(list.draws, draws);
  assert.deepEqual(list.shown.filter(Boolean).map(({ groupId }) => groupId), ["a", "b", "c", "a"]);
  move(40);
  release();
  assert.equal(list.shown.at(-1), null);
  assert.deepEqual(list.drops.map(({ kind, groupId }) => [kind, groupId]), [["into-group", "b"]]);
});

test("letting go outside the list moves nothing", (t) => {
  const { list, start, move, release } = mountList(t);
  // The list is 200 points wide and 600 high, at the window's top left.
  for (const [x, y, dropped] of [[100, 40, true], [240, 40, true], [300, 40, false], [100, 640, true], [100, 700, false]]) {
    list.drops.length = 0;
    start();
    move(y, x);
    assert.equal(list.shown.at(-1) !== null, dropped, `the drop indicator with the pointer at ${x}, ${y}`);
    release();
    assert.equal(list.drops.length, dropped ? 1 : 0, `a drop at ${x}, ${y}`);
  }
});

test("the pointer can leave the list and come back", (t) => {
  const { list, start, move, release } = mountList(t);
  start();
  move(40, 900);
  assert.equal(list.shown.at(-1), null);
  move(40, 100);
  release();
  assert.deepEqual(list.drops.map(({ groupId }) => groupId), ["b"]);
});

/** The little of a page that `takeEscape` uses. */
function fakePage() {
  const listeners = [];
  const layers = [];
  const window = {
    addEventListener: (type, listener, capture) => {
      if (type === "keydown") listeners.push({ listener, capture });
    },
    removeEventListener: (type, listener, capture) => {
      const at = listeners.findIndex((item) => item.listener === listener && item.capture === capture);
      if (type === "keydown" && at >= 0) listeners.splice(at, 1);
    },
  };
  const document = {
    body: { appendChild: (layer) => layers.push(layer) },
    createElement: () => {
      const layer = {
        style: {},
        setAttribute: (name, value) => { layer[name] = value; },
        showPopover: () => { layer.open = layers.includes(layer); },
        remove: () => layers.splice(layers.indexOf(layer), 1),
      };
      return layer;
    },
  };
  const press = (key) => {
    const seen = { prevented: false, stopped: false };
    const event = {
      key, preventDefault: () => { seen.prevented = true; }, stopPropagation: () => { seen.stopped = true; },
    };
    act(() => { for (const { listener } of [...listeners]) listener(event); });
    return seen;
  };
  return { globals: { window, document }, press, openLayers: () => layers.filter((layer) => layer.open && layer.popover === "manual") };
}

test("Escape ends a drag without a drop, and only the drag hears it", (t) => {
  const page = fakePage();
  const { list, start, move, release } = mountList(t, page.globals);
  assert.deepEqual(page.press("Escape"), { prevented: false, stopped: false }, "nothing to cancel yet");
  start();
  move(40);
  assert.equal(page.openLayers().length, 1, "the app leaves Escape alone while a popover is open");
  assert.deepEqual(page.press("a"), { prevented: false, stopped: false });
  assert.deepEqual(page.press("Escape"), { prevented: true, stopped: true });
  assert.equal(list.view.subject, null);
  assert.equal(list.shown.at(-1), null);
  assert.equal(page.openLayers().length, 0);
  move(70);
  release();
  assert.deepEqual(list.drops, []);
  assert.deepEqual(page.press("Escape"), { prevented: false, stopped: false }, "the key belongs to the app again");
});

test("letting go after Escape does not press the row under the pointer", (t) => {
  let now = 1_000_000;
  const page = fakePage();
  const { list, start, release } = mountList(t, { ...page.globals, Date: { now: () => now } });
  start();
  page.press("Escape");
  now += 5_000;
  assert.equal(list.view.controller.recentlyDropped(), false);
  release();
  assert.equal(list.view.controller.recentlyDropped(), true, "the click that follows belongs to the drag");
  now += 5_000;
  release();
  assert.equal(list.view.controller.recentlyDropped(), false, "a later press is a press again");
});
