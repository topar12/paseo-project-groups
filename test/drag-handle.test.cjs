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
function mountList(t) {
  let surface;
  const load = createLoader({
    "react-native": { PanResponder: { create: (config) => ((surface = config), { panHandlers: {} }) } },
  });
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
        surface.onPanResponderGrant(null, { moveY: 5 });
      }),
    move: (moveY) => act(() => surface.onPanResponderMove(null, { moveY })),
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
