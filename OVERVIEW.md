Project groups adds a sidebar view that lets you organize projects and follow running subagents. A group can hold projects from different hosts. You can fold it and still see when an agent needs input.

## Follow a task

In **By project**, the number beside a workspace’s arrow tells you how many subagents are running inside it. When an agent elsewhere starts several subagents in one workspace, the running ones are listed there too. Expand the list and select a name to open that agent’s work. On a wide screen, a subagent started by a conversation in the same workspace opens in the Explorer sidebar, and the parent’s conversation stays in place. A provider’s subagents open there one at a time. To open subagents as normal tabs instead, choose **Tab** in **Settings → Order and behavior → Open in**. A conversation that already has a tab opens in that tab. When the last one finishes, the arrow and count disappear. The plugin leaves the conversations intact.

A colored line means the parent and child agents work in **different workspaces**. When a folded row hides an agent, the line ends at that row. The fork icon shows the number of children in other workspaces. Hover over a connected row or select it to highlight the family. Hover over a folded row to highlight every family that it hides part of.

Switch to **By relation** to see the chain of agents that started each task. For example, a checkout agent can send a layout check to one agent and payment tests to another. The tree shows both under the checkout agent, even across projects. Switch back to **By project** to see your groups.

Switch to **By status** to see what needs you first. Each workspace is listed under its own status, below its project’s name: Needs input, Failed, Ready to review, Working, Waiting or Done. A project with workspaces in several of them appears in each. The project with the latest change comes first. When a status changes, only that workspace moves, and on desktop and web you see it slide to its new section. Projects cannot be dragged here. The sidebar reopens in the view you used last on that device.

In **By project** and **By status**, each project initially shows all its workspaces. Choose a fixed count, **Automatic** or **Show all** in **Settings → Order and behavior → Workspaces shown per project**. If you choose **Automatic**, it shows the first seven workspaces plus any unfinished ones and the open one. A fixed count includes the open workspace. **Show more** expands that project's full list, and **Show less** restores the shorter list. In By status this applies to a project’s workspaces in each section.

To hide **By relation** or **By status** on a device, turn it off under **Display → Show**. **By project** always stays, because groups are edited there.

## Turn on the view

Use Paseo 0.16 or later on both the app and the daemon. Enable plugins on the host. The plugin needs no extra account, token or external tool.

1. Open **Settings → Sidebar**.
2. Set **View** to **Project groups**.
3. Select the folder button (**New group**) at the top of the sidebar, enter a name and drag a project onto the group.

The second screenshot shows where to select the view. Switching back to **Default view** keeps your groups.

## Organize projects

- Drop a project on a group heading to put it last, or between projects at the insertion line. Drag a heading to reorder the whole group. On a phone or tablet, press and hold before dragging. To cancel, let go outside the list or press Escape.
- New projects start in **Ungrouped**. Deleting a group returns its projects there.
- Drag a workspace up or down to reorder it within its project. It cannot move to another project. Dragging switches the sort to **Manual**. Rows in **Pinned** keep their pin order.
- In **By project**, workspaces without a project (Paseo 0.22 and later) appear under **No project**, after **Ungrouped**. This list uses the same default count as a project and only appears when it has workspaces. **By status** lists each one under its own status.
- Use **⋯ → Put under project** to nest a project under another in the same group. One level is supported. **Back to top level** undoes the nesting. Removing the parent promotes its sub-projects.
- Pin a workspace to keep it at the top. Its **⋯** menu also lets you rename it, change labels, mark it read or unread, copy a path or branch, and archive it.
- On desktop and web, hovering a workspace row shows an Archive button beside **⋯**. In **By relation**, the same button on an agent row archives only that agent. A worktree, or anything still running, asks first; the rest is archived at once. Phones keep the **⋯** menu.
- Select **+** on a group heading, even while the group is folded, and choose one of its projects to open its new workspace screen.
- **Add folder…** in the same list starts in a folder that is not a project yet: search for it by name, as in Paseo's own Open project field, or enter a full path to list the folders in it. **›** next to a folder lists the folders inside it. In the desktop app, **Browse** opens the system's folder window when the folder's host is the same computer. The new project joins the group. If the folder already is a project of another group, the plugin asks before moving it. A name is searched only in your home folder, as in Paseo; a path works anywhere on the host. A missing folder is created only after you confirm. An empty group goes straight to **Add folder…**.
- With several hosts connected, **Add folder…** first shows which host the folder is on. It starts with the host that has all of the group's projects, or else the one running the plugin. On any other host, enter the full path of a folder that exists: its folders cannot be searched from here. Paseo also makes a workspace for that folder, and it opens.
- On desktop and web, **+** and **⋯** appear when you hover over a group or project heading. On phones and narrow windows they are always there. A group's **⋯** menu renames it, changes its icon and color, moves it up or down, or deletes it.
- **Order** in a **⋯** menu moves a group, project or workspace up or down without dragging. On desktop and web, right-click a row to open its **⋯** menu.
- Fold a group or project to hide its rows. The icon prioritizes input requests, then failures, running tasks and results ready for review. A shaded row tells you where the open workspace is.
- With multiple hosts, **Ungrouped** is split by host. Moving a project never changes its host. Projects on a disconnected host return to their previous positions when it reconnects.

## Customize the sidebar

Use **⋯ → Change icon and color** on a group or project, or select its icon, to pick one of 11 colors, search Lucide icons or enter an emoji. Use **Set color** in a workspace’s menu to change its text color.

Open **Display → Settings…** in the sidebar toolbar. A preview shows each change at once.

- **What to show** — Use a title or branch name for each workspace, with changed lines or last activity on the right. Turn status dots, branches, labels and pull requests on or off. **Pull requests** shows the branch's GitHub pull request and its check status under the name. Select the number to open it in GitHub. **Lines between workspaces** controls the colored links and counts in By project and By status. Local branches stay visible. Project icons, host tags, the status on folded rows, **By relation** and **By status** have their own switches.
- **Colors and icons** — Pick a color for each status and for the lines. Without one, a status follows the theme and each family of agents gets its own line color. Running work can show a spinning circle, running cat or dog, hopping rabbit or launching rocket.
- **Size and spacing** — Adjust text size, row height, the space between groups and indentation. Text can also have the size it has in the app (Paseo 0.21 and later). The section titles in By status can be larger, and group names bold. Lines are 1, 2 or 3 pixels wide; the default is 2.
- **Order and behavior** — Sort by name, creation time, last prompt or **Manual**. **Manual** keeps the order you set by dragging and puts new workspaces at the top. A workspace that an agent started in the same project goes right below the one the agent works in. Choose how many workspaces each project shows, whether pinned ones stay together at the top, and whether to show background workspaces. Choose whether subagents open in the side panel or in a tab.

The plugin follows the app language or uses your choice of English, Korean, Simplified Chinese or Spanish.

## Keyboard shortcuts

With a sidebar row focused on desktop or web, use ↑ and ↓ to move between rows. Use ← and → to fold and unfold. Press **P** for the parent agent, **[** for the previous sibling or **]** for the next. From a root agent, **]** selects the first child and **[** the last.

## Data and limits

- The host providing this view saves groups, order, nesting, colors and icons. It also saves the workspace order you set by dragging. Each device saves its own appearance and collapsed rows. Removing the plugin deletes these settings. Update it in place to keep them. If you have to remove it, back up `~/.paseo/plugin-settings/project-groups/` on that host first. After you install it again, copy the files back and run `paseo plugin reload project-groups`.
- The plugin reads project, workspace and agent information from Paseo. It uses the local daemon for project images, label colors, model names, read state, project actions and provider subagent information. It sends no prompts or tool results to providers and contacts no external service.
- With **Pull requests** on, the plugin reads the workspace list of each connected host once a minute. It shows the pull request and check status that Paseo has already found for each branch. The plugin sends no requests to GitHub and needs no GitHub token. Turn the option off to stop these reads.
- Provider-managed workers, such as Codex subagents, come from the host running the plugin. With Paseo 0.23 or later, those of the other connected hosts are listed too, read through the app’s own connection. The sidebar uses their IDs, titles, parent links, status and the first line of their task. That line is the name you see, after a label with the worker’s type. Without a task, the type is the name. On Paseo 0.19 or later, selecting a worker on the plugin’s host opens its native panel or focuses the existing one. On other hosts and in older clients, the parent conversation opens.
- The sidebar shows each subagent’s model and reasoning effort when available. If Paseo omits those fields for a running Codex worker, the plugin looks up its thread ID in the local Codex database (`$CODEX_HOME/state_5.sqlite`, normally `~/.codex/state_5.sqlite`). It reads only the model and effort, without reading conversation text or writing to the database. It cannot do this for other hosts. Missing values stay blank.
- Project renaming and removal apply only to the host running the plugin, and only there can **Add folder…** search or create folders. The plugin API has no call for them, so they use the local daemon connection. On another host, **Add folder…** uses the plugin API to open the folder. Renaming changes the name throughout Paseo. Project settings are available on desktop and web.
- In **Add folder…**, a typed name goes to the daemon's folder search, which looks in the home folder. For a typed path, the plugin reads the names of the folders in it on its host. It reads no file names or file contents.
- **Check uncommitted changes before removing a project.** Paseo archives its workspaces and may delete worktrees it created. The original project folder stays on disk.

## Source code

The source code is on [GitHub](https://github.com/topar12/paseo-project-groups). Report bugs and send changes there.
