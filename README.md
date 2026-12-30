> 🥺 This little plugin has only a handful of stars. If you like it, please [leave one on GitHub](https://github.com/topar12/paseo-project-groups). It would mean a lot. [Contributions](https://github.com/topar12/paseo-project-groups/issues) are welcome too.

# Project groups for Paseo

Group projects by what you’re working on, see which agents are running, and open a subagent’s work from the sidebar.

[View on Paseo](https://paseo.sh/plugins/topar12/project-groups) · [English](OVERVIEW.md) · [한국어](OVERVIEW.ko.md) · [简体中文](OVERVIEW.zh-CN.md) · [Español](OVERVIEW.es.md)

![Group projects. Follow agents. A Launch week group with two projects joined by a line, and a running cat](assets/thumbnail.png)

## Get started

Requires **Paseo 0.16 or later** on both the app and the daemon, with plugins enabled.

1. Install **Project groups** from Paseo’s **Plugins** page, or run the command below.
2. Open **Settings → Sidebar** and set **View** to **Project groups**.
3. Click the folder button (**New group**) at the top of the sidebar, name the group, then drag a project onto it. On touchscreens, press and hold before dragging.

```sh
paseo plugin add topar12/project-groups
```

<details>
<summary>Still seeing the default sidebar?</summary>

Installing the plugin adds a view. Select it on the device you’re using. You can switch back to **Default view** at any time without losing your groups.

![Select Sidebar in Settings and choose Project groups from the View menu](assets/setup.png)

</details>

## New: see what needs you first

**By status** lists every workspace under its own status, the most urgent on top. When an agent finishes, its workspace slides to **Ready to review**. Click a running subagent to open it beside its parent’s conversation.

![By status in 15 seconds: workspaces sorted by status, one slides to Ready to review, and a subagent opens beside its parent](https://github.com/user-attachments/assets/7cb366ec-7fc8-4e09-a8d9-c186a53da41a)

## Follow a task across projects

The screenshots use sample projects and conversations. In **Launch checkout v2**, two subagents check the mobile layout and payment flow in `orbit-web`. Follow the pink line to related work in `orbit-api` and `orbit-ios`.

![One launch, three projects: the sidebar beside a chat, with running subagents and lines between related workspaces](assets/screenshot-sidebar.png)

| In the sidebar | What you can do |
| --- | --- |
| **By project** | Drag projects into groups, nest a project one level deep, and fold groups you’re not using. Folded rows still show the most urgent status. Drag a workspace to reorder it within its project. **+** on a group starts a workspace in one of its projects or adds a folder as a new project. |
| **Count and arrow** | Expand the running subagents in that workspace. Click a name to open its work, on a wide screen in the Explorer sidebar next to the parent’s conversation. To use normal tabs instead, choose **Tab** in **Display → Settings… → Order and behavior**. When the last one finishes, the list disappears automatically. |
| **Colored line and fork count** | Trace work in other workspaces, also into folded rows. Hover over a connected row, folded ones included, to highlight the family. |
| **By relation** | Follow the parent and child agents in a tree, even when their projects belong to different groups. |
| **By status** | See what needs you first. Each workspace is listed under its own status: Needs input, Failed, Ready to review, Working, Waiting or Done. When its status changes, it slides to the new section. |

All views show running subagents within a workspace, with what each one is doing, its model and its reasoning effort when available. Finished tasks leave the sidebar without being archived. This includes provider-managed workers such as Codex subagents. For hosts other than the plugin’s, it needs Paseo 0.23 or later. On the plugin’s host, Paseo 0.19 or later opens a worker’s native panel. Otherwise its parent conversation opens.

## Make the sidebar yours

Open **Display → Settings…** at the top of the sidebar. The preview responds as you change what each row shows, the color of each status, sizes and spacing. **Display → Show** hides the views you do not use.

| [Colors and icons in Settings](assets/screenshot-settings.png) | [Size and spacing](assets/screenshot-sizes.png) |
| --- | --- |
| ![Pick a color for each status and for the lines, and an icon for running work](assets/screenshot-settings.png) | ![Set the text and title sizes, spacing and line width beside a preview](assets/screenshot-sizes.png) |
| [Drag and drop](assets/screenshot-drag.png) | [Group colors and icons](assets/screenshot-colors.png) |
| ![Move a project to a new group](assets/screenshot-drag.png) | ![Choose a group color and search for icons](assets/screenshot-colors.png) |

[See the agent tree](assets/screenshot-relations.png) · [Choose what each row shows](assets/screenshot-display.png) · [See what needs you first](assets/screenshot-status.png) · [Keyboard shortcuts and full guide](OVERVIEW.md)

## Data and updates

The host running the plugin saves group membership, order, nesting, colors, icons and the workspace order you set by dragging. Each device saves its own appearance and fold state. The plugin uses Paseo’s local daemon for project images, labels, model names, read state, project actions, folder search and provider subagent status. When you type a path in **Add folder…**, it reads the folder names there. When Paseo omits a Codex worker’s model or effort, the plugin checks those two fields in the local Codex state database for that running worker. It contacts no external service. [Data access and limits](OVERVIEW.md#data-and-limits)

**Update in place.** Removing the plugin deletes its saved groups and decorations, so back up `~/.paseo/plugin-settings/project-groups/` first.

```sh
paseo plugin update project-groups
```

## Contributing

Bug reports, ideas and pull requests are welcome. **By status**, pull request links and the colors of the connection lines all came from contributors.

- [Open an issue](https://github.com/topar12/paseo-project-groups/issues) before a pull request, so we can agree on the change first.
- Keep each pull request to one issue. A bug fix needs a test that fails without it.
- New interface text goes in English, Korean, Simplified Chinese and Spanish. If you don’t speak one of them, a draft is fine.

[AGENTS.md](AGENTS.md) has the workflow and a map of the code.

## Development

From the repository root, install dependencies and run both checks.

```sh
npm ci
npm run typecheck
npm test
```

For a local checkout, install the folder once with `paseo plugin install "$PWD"`. After editing, run `paseo plugin reload project-groups`.

[MIT license](LICENSE)
