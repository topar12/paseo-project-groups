const assert = require("node:assert/strict");
const { test } = require("node:test");
const React = require("react");
const { act, create } = require("react-test-renderer");
const { createLoader, flattenStyle, textOf, theme } = require("./helpers/loader.cjs");

/** The settings page in an app that passes these text sizes, or none, as before Paseo 0.21. */
function settingsPage(t, initial, fontSize) {
  const values = createLoader()("shared/settings.ts").appearanceDocument.schema.parse(initial);
  const saves = [];
  const load = createLoader({
    "@getpaseo/plugin/client": {
      useSettings: () => ({
        status: "ready", revision: "r1", values, saving: false, saveError: null,
        save: async (next) => { saves.push(next); return true; },
      }),
    },
  });
  let renderer;
  act(() => {
    renderer = create(React.createElement(load("client/settings-screen.tsx").AppearanceSettings, {
      theme: { ...theme, fontSize }, layout: { compact: false, platform: "web" },
    }));
  });
  t.after(() => act(() => renderer.unmount()));
  const { root } = renderer;
  const open = (tab) => act(() => root.findByProps({ accessibilityLabel: tab }).props.onPress());
  open("Size and spacing");
  const select = () => root.findByProps({ label: "Text size" }).props;
  const choose = (value) => act(async () => select().onValueChange(value));
  /** The text size of a workspace's name in the preview. */
  const sample = () => flattenStyle(root.findByProps({ title: "Preview" })
    .findAll((node) => node.type === "Text" && textOf(node) === "main")[0].props.style).fontSize;
  return { saves, open, select, choose, sample };
}

test("the settings offer the app's text size, and both previews show it", async (t) => {
  const { saves, open, select, choose, sample } = settingsPage(t, {}, { base: 16, sm: 14 });
  assert.deepEqual({ ...select().options[0] }, { value: "app", label: "Same as app (16 pt)" });
  assert.equal(select().value, "12");
  assert.equal(sample(), 12);

  await choose("app");
  assert.equal(select().value, "app");
  assert.equal(sample(), 16);
  assert.equal(saves.at(-1).appTextSize, true);
  open("By status");
  assert.equal(sample(), 16);

  open("Size and spacing");
  await choose("13");
  assert.equal(select().value, "13");
  assert.equal(sample(), 13);
  assert.deepEqual([saves.at(-1).appTextSize, saves.at(-1).textSize], [false, 13]);
});

test("an app that does not pass its text size is not offered, and the chosen size stays in use", (t) => {
  const { select, sample } = settingsPage(t, { appTextSize: true, textSize: 14 });
  assert.deepEqual(Array.from(select().options, ({ value }) => value), ["11", "12", "13", "14", "15"]);
  assert.equal(select().value, "14");
  assert.equal(sample(), 14);
});

test("the pull request line is tall enough for the app's largest text", (t) => {
  const { MetaLine } = createLoader()("client/rows.tsx");
  const line = (fontSize) => {
    let renderer;
    act(() => {
      renderer = create(React.createElement(MetaLine, {
        hostId: "host-a", branch: null, labels: [], theme: { ...theme, fontSize }, pr: { number: 7, state: "open", url: "" },
      }));
    });
    t.after(() => act(() => renderer.unmount()));
    const style = flattenStyle(renderer.root.findAllByType("Text")[0].props.style);
    return [style.fontSize, style.lineHeight];
  };
  assert.deepEqual(line(), [12, 16]);
  assert.deepEqual(line({ base: 14, sm: 12 }), [12, 16]);
  assert.deepEqual(line({ base: 21, sm: 18 }), [18, 24]);
});
