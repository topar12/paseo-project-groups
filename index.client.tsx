import type { PluginClientContext, PluginSidebarViewProps, PluginSurfaceProps } from "@getpaseo/plugin/client";
import { TranslationProvider } from "./client/i18n";
import { ViewActionsContext, type ViewActions } from "./client/look";
import { messages } from "./client/messages";
import { AppearanceSettings } from "./client/settings-screen";
import { GroupsView } from "./client/view";

const APPEARANCE_SETTINGS_ID = "appearance";

// workspaceLayout was added in Paseo 0.19. Keep the existing 0.16 fallback.
type SidebarClient = PluginClientContext & {
  workspaceLayout?(id: string): {
    get?(): {
      panes?: readonly { id: string; kind: string }[];
      focusedTabId: string | null;
      tabs: readonly {
        id: string;
        /** Null when it lies over the workspace, as on phones. */
        paneId?: string | null;
        panelId: string;
        params: { agentId?: unknown; parentAgentId?: unknown; subagentId?: unknown };
      }[];
    };
    move?(tabId: string, placement: { type: "focused" | "explorer" }): void;
    close?(tabId: string): void;
    open(
      target:
        | { panelId: "paseo/subagent"; params: { parentAgentId: string; subagentId: string } }
        | { panelId: "paseo/agent"; params: { agentId: string } },
      options?: { placement: { type: "explorer" } },
    ): { tabId: string; paneId: string | null } | void;
  };
};

export default function contribute(client: SidebarClient) {
  const actions: ViewActions = {
    openAppearanceSettings: () => client.openSettings(APPEARANCE_SETTINGS_ID),
  };

  const layout = client.workspaceLayout?.bind(client);
  if (layout) {
    actions.focusedSubagentParent = (workspaceId) => {
      try {
        const state = layout(workspaceId).get?.();
        if (!state?.focusedTabId) return;
        const tab = state.tabs.find((item) => item.id === state.focusedTabId);
        if (tab?.panelId === "paseo/subagent" && typeof tab.params.parentAgentId === "string") {
          return tab.params.parentAgentId;
        }
      } catch {
        // Another host's workspace may be unavailable to this installation.
        return;
      }
    };
    actions.openSubagent = (workspaceId, parentAgentId, subagentId, compact) => {
      const workspace = layout(workspaceId);
      const target = { panelId: "paseo/subagent", params: { parentAgentId, subagentId } } as const;
      const tabs = workspace.get?.().tabs ?? [];
      const tab = tabs.find((item) => item.panelId === target.panelId &&
        item.params.parentAgentId === parentAgentId && item.params.subagentId === subagentId);
      if (!compact) {
        // Paseo's own list opens a subagent over the parent's conversation, and `open` would only show that
        // tab again. In a pane of its own it hides nothing, so there it stays.
        const parent = tabs.find((item) => item.panelId === "paseo/agent" && item.params.agentId === parentAgentId);
        if (tab?.paneId && tab.paneId === parent?.paneId) workspace.move?.(tab.id, { type: "explorer" });
        // The Explorer, on the right, leaves the parent's conversation in place.
        const opened = workspace.open(target, { placement: { type: "explorer" } });
        // It is narrow, so it shows one subagent at a time. Closing a tab does not stop the subagent.
        const state = opened && workspace.get?.();
        if (!state || state.panes?.find((pane) => pane.id === opened.paneId)?.kind !== "explorer") return;
        for (const item of state.tabs) {
          if (item.panelId === target.panelId && item.paneId === opened.paneId && item.id !== opened.tabId) {
            workspace.close?.(item.id);
          }
        }
        return;
      }
      // A narrow screen has no room for both, so Paseo lays the subagent over the workspace. One that was
      // put in the Explorer while the window was wide would stay out of sight there: bring it to the front.
      if (tab?.paneId) workspace.move?.(tab.id, { type: "focused" });
      workspace.open(target);
    };
    // A chat that already has a tab stays where it is. Other chats in the Explorer stay open: they can hold
    // a message that is not sent yet.
    actions.openHiredAgent = (workspaceId, agentId) => {
      layout(workspaceId).open({ panelId: "paseo/agent", params: { agentId } }, { placement: { type: "explorer" } });
    };
  }

  // The sidebar view props carry no client context, so actions arrive through React context.
  function SidebarView(props: PluginSidebarViewProps) {
    return (
      <TranslationProvider>
        <ViewActionsContext.Provider value={actions}>
          <GroupsView {...props} />
        </ViewActionsContext.Provider>
      </TranslationProvider>
    );
  }

  function SettingsScreen(props: PluginSurfaceProps) {
    return (
      <TranslationProvider>
        <AppearanceSettings {...props} />
      </TranslationProvider>
    );
  }

  const cleanups = [
    client.addSettingsScreen({
      id: APPEARANCE_SETTINGS_ID,
      title: messages.message("plugin.settingsTitle"),
      icon: "SlidersHorizontal",
      Component: SettingsScreen,
    }),
    client.addSidebarView({
      id: "project-groups",
      title: messages.message("plugin.viewTitle"),
      description: messages.message("plugin.viewDescription"),
      Component: SidebarView,
    }),
  ];
  return async () => {
    for (const cleanup of cleanups) await cleanup();
  };
}
