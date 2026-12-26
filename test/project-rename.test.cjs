const assert = require("node:assert/strict");
const { test } = require("node:test");
const { act } = require("react-test-renderer");
const { createLoader, hoverRows, makeHarness, plain, ref, textOf } = require("./helpers/loader.cjs");

const alpha = ref("project", "host-a", "prj-alpha");
const remote = ref("project", "host-b", "prj-remote");

function mountSidebar(t, { renames = [], renameAnswer = { done: true } } = {}) {
  const harness = makeHarness({
    locale: "en",
    projects: [
      { ref: alpha, hostId: "host-a", displayName: "Alpha", rootPath: "/alpha", iconRevision: null },
      { ref: remote, hostId: "host-b", displayName: "Remote", rootPath: "/remote", iconRevision: null },
    ],
    groups: [{ id: "g1", name: "Work", projects: [alpha.key, remote.key] }],
    rpc: {
      "project.rename": async (input) => {
        renames.push(plain(input));
        return renameAnswer;
      },
    },
  });
  const renderer = harness.mount();
  t.after(() => harness.unmount());
  const button = (label) => {
    hoverRows(renderer.root);
    return renderer.root.findByProps({ accessibilityLabel: label, accessibilityRole: "button" });
  };
  const press = (node) =>
    act(async () => {
      node.props.onPress();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  const text = () => [renderer.toJSON()].flat().map(textOf).join("\n");
  const nameField = () => renderer.root.findAll((node) => node.props.accessibilityLabel === "Project name" && node.type === "TextInput");
  return { renderer, button, press, nameField, text };
}

test("project rows have the palette button groups have, before New workspace and the menu", async (t) => {
  const { renderer, press } = mountSidebar(t);
  hoverRows(renderer.root);
  const actions = renderer.root.findAll(
    (node) => node.type?.name === "ActionButton" && node.props.label.endsWith(" Alpha"),
  );
  assert.deepEqual(
    actions.map((node) => [node.props.label, node.props.icon]),
    [
      ["Change icon and color of Alpha", "Palette"],
      ["New workspace in Alpha", "Plus"],
      ["Actions for Alpha", "Ellipsis"],
    ],
  );
  await press(actions[0]);
  assert.ok(
    renderer.root.findAll((node) => node.type === "TextInput" && node.props.accessibilityLabel === "Search icons").length,
    "the palette button opens the icon and color dialog",
  );
});

test("Rename in a project's menu edits the name in its row and sends the new name once", async (t) => {
  const renames = [];
  const { button, press, nameField } = mountSidebar(t, { renames });
  await press(button("Actions for Alpha"));
  await press(button("Rename"));
  const [field] = nameField();
  assert.ok(field, "the row shows a name field");
  assert.equal(field.props.defaultValue, "Alpha");
  // Return saves and the field then loses focus, so both handlers run.
  const { onSubmitEditing, onBlur } = field.props;
  await act(async () => field.props.onChangeText("  Alpha app  "));
  await act(async () => onSubmitEditing());
  await act(async () => onBlur());
  assert.deepEqual(renames, [{ projectId: "prj-alpha", hostId: "host-a", name: "Alpha app" }]);
  assert.equal(nameField().length, 0, "the row shows the name again");
});

test("renaming sends nothing for an unchanged name or Escape, and an empty name goes back to Paseo's name", async (t) => {
  const renames = [];
  const { button, press, nameField } = mountSidebar(t, { renames });
  const rename = async () => {
    await press(button("Actions for Alpha"));
    await press(button("Rename"));
    return nameField()[0];
  };

  let field = await rename();
  await act(async () => field.props.onSubmitEditing());
  assert.deepEqual(renames, [], "an unchanged name would pin Paseo's automatic name");

  field = await rename();
  const { onBlur } = field.props;
  await act(async () => field.props.onChangeText("Draft"));
  await act(async () => field.props.onKeyPress({ nativeEvent: { key: "Escape" } }));
  await act(async () => onBlur());
  assert.deepEqual(renames, [], "Escape drops the draft");
  assert.equal(nameField().length, 0);

  field = await rename();
  await act(async () => field.props.onChangeText("   "));
  await act(async () => field.props.onSubmitEditing());
  assert.deepEqual(renames, [{ projectId: "prj-alpha", hostId: "host-a", name: null }]);
});

test("a project of another host can't be renamed from its menu, and the menu says why", async (t) => {
  const { button, press, text } = mountSidebar(t);
  await press(button("Actions for Remote"));
  assert.equal(button("Rename").props.disabled, true);
  assert.match(text(), /This project is on another host/);

  await press(button("Actions for Alpha"));
  assert.equal(button("Rename").props.disabled, false);
  assert.doesNotMatch(text(), /This project is on another host/);
});

test("the rename RPC refuses an empty name and a blank host", () => {
  const { renameProjectRpc } = createLoader()("shared/rpc.ts");
  const valid = { projectId: "prj", hostId: "srv", name: "App" };
  assert.equal(renameProjectRpc.input.safeParse(valid).success, true);
  assert.equal(renameProjectRpc.input.safeParse({ ...valid, name: null }).success, true);
  assert.equal(renameProjectRpc.input.safeParse({ ...valid, name: "  " }).success, false);
  assert.equal(renameProjectRpc.input.safeParse({ ...valid, hostId: " " }).success, false);
});
