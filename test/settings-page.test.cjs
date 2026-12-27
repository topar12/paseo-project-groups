const assert = require("node:assert/strict");
const { test } = require("node:test");
const React = require("react");
const { act, create } = require("react-test-renderer");
const { createLoader, flattenStyle, textOf, theme } = require("./helpers/loader.cjs");

function settingsPage(t, initial = {}) {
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
      theme, layout: { compact: false, platform: "web" },
    }));
  });
  t.after(() => act(() => renderer.unmount()));
  const { root } = renderer;
  const press = (label) => act(async () => root.findByProps({ accessibilityLabel: label }).props.onPress());
  return { root, press, saves, load };
}

test("the preview puts a host's tag right after the project's name, as the sidebar does", (t) => {
  const { root, load } = settingsPage(t);
  const { HostTag } = load("client/rows.tsx");
  for (const [name, host] of [["my-app", "Mac"], ["api-server", "Linux"]]) {
    const tag = root.findAllByType(HostTag).find((node) => node.props.label === host);
    const text = tag.parent.findAll((node) => node.type === "Text" && textOf(node) === name)[0];
    // A name that fills the row pushes the tag to the far edge.
    assert.equal(flattenStyle(text.props.style).flex, undefined, name);
    assert.equal(flattenStyle(text.props.style).flexShrink, 1, name);
  }
});

test("a reset of the appearance asks first and keeps the language", async (t) => {
  const { root, press, saves, load } = settingsPage(t, { textSize: 15, relationWidth: 3, language: "en" });
  const { DEFAULT_APPEARANCE } = load("client/look.tsx");
  const ask = () => act(async () => root.findByType("SettingsAction").props.onPress());
  const dialogs = () => root.findAll((node) => node.props.title && node.props.onOpenChange).map((node) => node.props.title);

  await ask();
  assert.deepEqual(dialogs(), ["Reset appearance to defaults?"]);
  assert.deepEqual(saves, []);
  await press("Cancel");
  assert.deepEqual([dialogs(), saves], [[], []]);

  await ask();
  await press("Reset");
  assert.deepEqual(dialogs(), []);
  assert.deepEqual(saves.map((saved) => ({ ...saved })), [{ ...DEFAULT_APPEARANCE, language: "en" }]);
});

test("the other views have their own switches on the settings page", async (t) => {
  const { root, saves } = settingsPage(t, { language: "en" });
  act(() => root.findAll((node) => node.type === "Pressable" && node.props.accessibilityLabel === "Appearance")[0].props.onPress());
  for (const [label, key] of [["By relation", "showRelationView"], ["By status", "showStatusView"]]) {
    const row = root.findAllByType("SettingsSwitch").find((node) => node.props.label === label);
    assert.equal(row.props.value, true, label);
    await act(async () => row.props.onValueChange(false));
    assert.equal(saves.at(-1)[key], false, label);
  }
});
