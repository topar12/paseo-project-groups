import {
  usePaseo,
  useProject,
  useRpc,
  useWorkspace,
  useWorkspaces,
  type PluginSidebarViewProps,
  type ProjectRef,
  type WorkspaceRef,
} from "@getpaseo/plugin/client";
import { Icon, Modal, ScrollView, TextInput, copyText, useToast } from "@getpaseo/plugin/client/ui";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Platform, Pressable, Text, View } from "react-native";
import { DialogButton } from "./dialog-button";
import { openFolderOn } from "./host-folder";
import { useT } from "./i18n";
import { DIALOG } from "./look";
import { labelColors, labelKey, useLabelCatalog } from "./labels";
import { groupOfProject, projectKeyOf, type Parents } from "./model";
import { isBusyIndicator } from "./rows";
import { currentProps, findFolderWindow, type FolderWindow } from "./web";
import { isFullPath, markWorkspaceRpc, type addFolderRpc, type folderSuggestionsRpc } from "../shared/rpc";
import type { RpcOutput } from "@getpaseo/plugin";
import type { ProjectGroup } from "../shared/settings";

type Theme = PluginSidebarViewProps["theme"];
/** What a Pressable tells its style. Only react-native-web knows about the pointer over it. */
type PressState = { pressed: boolean; hovered?: boolean };

/**
 * On the web a field lets go of the focus on Return. The dialog gives it to its close button, and the
 * next Return closes the dialog. Phones close the keyboard that way, to show the buttons below it.
 */
const BLUR_ON_RETURN = Platform.OS !== "web";

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function MenuRow({
  label,
  detail,
  icon,
  theme,
  onPress,
  checked = false,
  danger = false,
  disabled = false,
}: {
  label: string;
  /** Muted text after the label, such as a host name. */
  detail?: string | null;
  icon: string;
  theme: Theme;
  onPress: () => void;
  checked?: boolean;
  danger?: boolean;
  disabled?: boolean;
}) {
  const color = danger ? theme.colors.statusDanger : theme.colors.foreground;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={detail ? `${label}, ${detail}` : label}
      accessibilityState={{ selected: checked, disabled }}
      {...currentProps(checked)}
      disabled={disabled}
      onPress={onPress}
      style={({ hovered }: PressState) => ({
        flexDirection: "row",
        alignItems: "center",
        gap: 8,
        minHeight: DIALOG.row,
        paddingHorizontal: 10,
        borderRadius: 6,
        opacity: disabled ? 0.5 : 1,
        backgroundColor: checked || (hovered && !disabled) ? theme.colors.surface2 : undefined,
      })}
    >
      <Icon name={icon} size={15} color={danger ? color : theme.colors.foregroundMuted} />
      <Text numberOfLines={1} style={{ flex: 1, color, fontSize: 13 }}>
        {label}
      </Text>
      {detail ? (
        <Text numberOfLines={1} style={{ flexShrink: 1, maxWidth: 140, color: theme.colors.foregroundMuted, fontSize: 12 }}>
          {detail}
        </Text>
      ) : null}
      {checked ? <Icon name="Check" size={15} color={theme.colors.accent} /> : null}
    </Pressable>
  );
}

/** Where something stands in its list, and how to move it one step up (-1) or down (1). */
export interface MenuOrder {
  place: number;
  of: number;
  move: (step: -1 | 1) => void;
}

/** Moves something without a drag, which a keyboard cannot do. The menu stays open for the next step. */
function OrderRow({ order, theme }: { order: MenuOrder | undefined; theme: Theme }) {
  const t = useT();
  if (!order) return null;
  const arrow = (label: string, icon: string, step: -1 | 1, atEnd: boolean) => (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      // Not `disabled`: a browser takes focus away from a disabled button, and with it the
      // keyboard's place in the menu.
      accessibilityState={{ disabled: atEnd }}
      onPress={atEnd ? undefined : () => order.move(step)}
      style={({ hovered, pressed }: PressState) => ({
        width: DIALOG.row,
        height: DIALOG.row,
        alignItems: "center",
        justifyContent: "center",
        borderRadius: 6,
        opacity: atEnd ? 0.4 : 1,
        backgroundColor: (hovered || pressed) && !atEnd ? theme.colors.surface2 : undefined,
      })}
    >
      <Icon name={icon} size={15} color={theme.colors.foreground} />
    </Pressable>
  );
  return (
    <View style={{ flexDirection: "row", alignItems: "center", minHeight: DIALOG.row, paddingLeft: 10 }}>
      <Icon name="ArrowUpDown" size={15} color={theme.colors.foregroundMuted} />
      <Text numberOfLines={1} style={{ flex: 1, marginLeft: 8, color: theme.colors.foreground, fontSize: 13 }}>
        {t("order.title")}
      </Text>
      <Text aria-live="polite" style={{ marginRight: 8, color: theme.colors.foregroundMuted, fontSize: 12 }}>
        {`${order.place} / ${order.of}`}
      </Text>
      {arrow(t("order.up"), "ArrowUp", -1, order.place === 1)}
      {arrow(t("order.down"), "ArrowDown", 1, order.place === order.of)}
    </View>
  );
}

function MenuSection({ title, theme, children }: { title: string; theme: Theme; children: ReactNode }) {
  return (
    <View style={{ gap: 2 }}>
      <Text
        style={{ color: theme.colors.foregroundMuted, fontSize: 11, paddingHorizontal: 10, paddingTop: 6 }}
      >
        {title}
      </Text>
      {children}
    </View>
  );
}

function Body({
  theme,
  children,
  tone = "plain",
}: {
  theme: Theme;
  children: ReactNode;
  tone?: "plain" | "warning";
}) {
  return (
    <Text
      style={{
        color: tone === "warning" ? theme.colors.statusDanger : theme.colors.foreground,
        fontSize: 13,
        lineHeight: 19,
      }}
    >
      {children}
    </Text>
  );
}

function Buttons({ children }: { children: ReactNode }) {
  return <View style={{ flexDirection: "row", justifyContent: "flex-end", gap: 8 }}>{children}</View>;
}

const closeOnDismiss = (onClose: () => void) => (open: boolean) => (open ? undefined : onClose());

function ProjectChoice({
  reference,
  checked,
  theme,
  onChoose,
}: {
  reference: ProjectRef;
  checked: boolean;
  theme: Theme;
  onChoose: (key: string) => void;
}) {
  const name = useProject(reference, (item) => item.displayName) ?? reference.id;
  return (
    <MenuRow
      label={name}
      icon="CornerDownRight"
      checked={checked}
      theme={theme}
      onPress={() => onChoose(reference.key)}
    />
  );
}

function MenuHint({ text, theme }: { text: string; theme: Theme }) {
  return (
    <Text style={{ color: theme.colors.foregroundMuted, fontSize: 12, paddingHorizontal: 10 }}>{text}</Text>
  );
}

/** Projects this one can go under: the other top-level projects of its own section, in sidebar order. */
function ParentSection({
  reference,
  candidates,
  parents,
  theme,
  onChoose,
  onUnnest,
}: {
  reference: ProjectRef;
  candidates: readonly ProjectRef[];
  parents: Parents;
  theme: Theme;
  onChoose: (key: string) => void;
  onUnnest: () => void;
}) {
  const t = useT();
  const current = parents[reference.key] ?? null;
  const hasSubProjects = Object.values(parents).includes(reference.key);
  return (
    <MenuSection title={t("project.parentSection")} theme={theme}>
      {hasSubProjects ? (
        <MenuHint text={t("project.parentHasSubProjects")} theme={theme} />
      ) : candidates.length === 0 ? (
        <MenuHint text={t("project.parentNone")} theme={theme} />
      ) : (
        candidates.map((item) => (
          <ProjectChoice
            key={item.key}
            reference={item}
            checked={item.key === current}
            theme={theme}
            onChoose={onChoose}
          />
        ))
      )}
      {current !== null ? (
        <MenuRow label={t("project.unnest")} icon="CornerLeftUp" theme={theme} onPress={onUnnest} />
      ) : null}
    </MenuSection>
  );
}

export function ProjectMenuDialog({
  reference,
  groups,
  parents,
  parentChoices,
  order,
  theme,
  onChooseGroup,
  onChooseParent,
  onUnnest,
  onNewWorkspace,
  onOpenSettings,
  rename,
  onRename,
  onDecorate,
  onRemove,
  onClose,
}: {
  reference: ProjectRef;
  groups: readonly ProjectGroup[];
  parents: Parents;
  /** Projects it can go under, see ParentSection. */
  parentChoices: readonly ProjectRef[];
  /** Its place in its group. */
  order?: MenuOrder;
  theme: Theme;
  onChooseGroup: (groupId: string | null) => void;
  onChooseParent: (parentKey: string) => void;
  onUnnest: () => void;
  onNewWorkspace: () => void;
  /** Undefined where the app's project settings page can't be opened. */
  onOpenSettings?: () => void;
  /**
   * Only the daemon running the plugin can rename a project. `checking` while the plugin's host is
   * not known yet, `otherHost` when the project is on another host.
   */
  rename: "available" | "checking" | "otherHost";
  onRename: (name: string) => void;
  onDecorate: (name: string) => void;
  onRemove: () => void;
  onClose: () => void;
}) {
  const t = useT();
  const toast = useToast();
  const project = useProject(reference, (item) => ({ name: item.displayName, path: item.rootPath }));
  const name = project?.name ?? reference.id;
  // A sub-project is in no group, but it is not in Ungrouped either.
  const current = reference.key in parents ? undefined : groupOfProject(groups, reference.key);
  const copyPath = () => {
    if (!project) return;
    onClose();
    copyText(project.path).then(
      () => toast.show(t("toast.pathCopied")),
      (error: unknown) => toast.error(t("toast.copyFailed", { reason: errorText(error) })),
    );
  };
  return (
    <Modal title={name} open onOpenChange={closeOnDismiss(onClose)}>
      <Modal.Content contentContainerStyle={{ padding: 8, gap: 8 }}>
        <View style={{ gap: 2 }}>
          <MenuRow label={t("project.newWorkspaceItem")} icon="Plus" theme={theme} onPress={onNewWorkspace} />
          <MenuRow
            label={t("project.rename")}
            icon="Pencil"
            theme={theme}
            onPress={() => onRename(name)}
            disabled={rename !== "available" || !project}
          />
          {rename === "otherHost" ? <MenuHint text={t("project.renameOtherHost")} theme={theme} /> : null}
          <MenuRow
            label={t("project.decorateItem")}
            icon="Palette"
            theme={theme}
            onPress={() => onDecorate(name)}
          />
          <OrderRow order={order} theme={theme} />
          {onOpenSettings ? (
            <MenuRow label={t("project.openSettings")} icon="Settings" theme={theme} onPress={onOpenSettings} />
          ) : null}
          <MenuRow
            label={t("project.copyPath")}
            icon="Copy"
            theme={theme}
            onPress={copyPath}
            disabled={!project}
          />
        </View>
        {/* These lists grow with the sidebar, so they come after what is needed most. */}
        <MenuSection title={t("project.moveToGroup")} theme={theme}>
          {groups.map((group) => (
            <MenuRow
              key={group.id}
              label={group.name}
              icon="Layers"
              checked={current === group.id}
              theme={theme}
              onPress={() => onChooseGroup(group.id)}
            />
          ))}
          <MenuRow
            label={t("sidebar.ungrouped")}
            icon="CircleDashed"
            checked={current === null}
            theme={theme}
            onPress={() => onChooseGroup(null)}
          />
        </MenuSection>
        <ParentSection
          reference={reference}
          candidates={parentChoices}
          parents={parents}
          theme={theme}
          onChoose={onChooseParent}
          onUnnest={onUnnest}
        />
        <View style={{ borderTopWidth: 1, borderTopColor: theme.colors.border, paddingTop: 8 }}>
          <MenuRow label={t("project.remove")} icon="Trash2" theme={theme} onPress={onRemove} danger />
        </View>
      </Modal.Content>
    </Modal>
  );
}

export type NewWorkspaceChoice = {
  reference: ProjectRef;
  /** A sub-project, listed under its parent. */
  nested: boolean;
  /** The host name when the sidebar tags projects with their host. */
  host: string | null;
};

function NewWorkspaceRow({
  choice,
  theme,
  onChoose,
}: {
  choice: NewWorkspaceChoice;
  theme: Theme;
  onChoose: (reference: ProjectRef) => void;
}) {
  const name = useProject(choice.reference, (item) => item.displayName) ?? choice.reference.id;
  return (
    <MenuRow
      label={name}
      detail={choice.host}
      icon={choice.nested ? "CornerDownRight" : "Folder"}
      theme={theme}
      onPress={() => onChoose(choice.reference)}
    />
  );
}

/**
 * A group's + button asks which project gets the new workspace when the group holds more than one,
 * because Paseo opens the new workspace screen for a single project.
 */
export function NewWorkspaceDialog({
  title,
  choices,
  theme,
  onChoose,
  onAddFolder,
  onClose,
}: {
  title: string;
  choices: readonly NewWorkspaceChoice[];
  theme: Theme;
  onChoose: (reference: ProjectRef) => void;
  /** Starts in a folder that is not a project yet. */
  onAddFolder: () => void;
  onClose: () => void;
}) {
  const t = useT();
  return (
    <Modal title={title} open onOpenChange={closeOnDismiss(onClose)}>
      <Modal.Content contentContainerStyle={{ padding: 8, gap: 2 }}>
        {choices.map((choice) => (
          <NewWorkspaceRow key={choice.reference.key} choice={choice} theme={theme} onChoose={onChoose} />
        ))}
        <MenuRow label={t("folder.add")} icon="FolderPlus" theme={theme} onPress={onAddFolder} />
      </Modal.Content>
    </Modal>
  );
}

export type AddFolderResult = RpcOutput<typeof addFolderRpc>;
export type FolderSearchResult = RpcOutput<typeof folderSuggestionsRpc>;

type FolderHost = { serverId: string; label: string };

type AddFolderProps = {
  title: string;
  /** Its name, shown when the sidebar has projects from several hosts but only one can be chosen. */
  host: string | null;
  theme: Theme;
  addFolder: (input: { path: string; create: boolean }) => Promise<AddFolderResult>;
  /** Must keep its identity between renders, as `useRpc` does: a new function searches again. */
  searchFolders: (input: { query: string }) => Promise<FolderSearchResult>;
  /** `workspaceId` comes from another host, where the folder already has a workspace. */
  onAdded: (serverId: string, projectId: string, workspaceId?: string) => void;
  onClose: () => void;
};

type AddFolderFormProps = AddFolderProps & {
  /** The host the folder goes to, once it is known. */
  hostId: string | null;
  /** The name of a host other than the plugin's. Only a typed path works there. */
  remote: string | null;
  /** Above the path field. */
  children: ReactNode;
};

/** The folder that holds `root`, with a trailing separator, so the user types only the new name. */
export function parentFolder(root: string | null | undefined): string {
  const trimmed = (root ?? "").replace(/[\\/]+$/, "");
  const cut = Math.max(trimmed.lastIndexOf("/"), trimmed.lastIndexOf("\\"));
  return cut > 0 ? trimmed.slice(0, cut + 1) : "~/";
}

/**
 * Searches the folders of the plugin's host or takes a full path, and adds the chosen folder as a
 * project, like Paseo's own Open project field. On another host it takes a full path only. The
 * dialog starts with the host that has all of the group's projects, and the field with the parent
 * folder of one of them.
 */
export function AddFolderDialog({
  projects,
  hosts,
  pluginHost,
  ...props
}: AddFolderProps & {
  /** The group's projects. */
  projects: readonly ProjectRef[];
  /** The hosts that can take a folder now. */
  hosts: readonly FolderHost[];
  /** Null until it is known. */
  pluginHost: string | null;
}) {
  const [picked, setPicked] = useState<string | null>(null);
  const choices = pluginHost !== null && hosts.length > 1 ? hosts : [];
  const only = projects.every((project) => project.hostId === projects[0].hostId) ? projects[0]?.hostId : undefined;
  const wanted = choices.find((host) => host.serverId === (picked ?? only));
  const hostId = wanted?.serverId ?? pluginHost;
  const sample = projects.find((project) => project.hostId === (hostId ?? only));
  const form = {
    ...props,
    hostId,
    remote: wanted && hostId !== pluginHost ? wanted.label : null,
    children: choices.length > 0 ? (
      <HostPicker hosts={choices} value={hostId} theme={props.theme} onChange={setPicked} />
    ) : null,
  };
  // Another host has other folders, so its form starts anew.
  const key = form.remote === null ? "own" : hostId;
  return sample
    ? <SampleFolder key={key} sample={sample} {...form} />
    : <AddFolderForm key={key} {...form} initialPath="~/" />;
}

function HostPicker({ hosts, value, theme, onChange }: {
  hosts: readonly FolderHost[];
  value: string | null;
  theme: Theme;
  onChange: (serverId: string) => void;
}) {
  const title = useT()("folder.hostLabel");
  return (
    <View accessibilityRole="radiogroup" accessibilityLabel={title} style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
      {hosts.map(({ serverId, label }) => {
        const selected = serverId === value;
        return (
          <Pressable
            key={serverId}
            accessibilityRole="radio"
            accessibilityLabel={label}
            accessibilityState={{ checked: selected }}
            aria-checked={selected}
            onPress={() => { if (!selected) onChange(serverId); }}
            style={({ hovered }: PressState) => ({
              flexDirection: "row", alignItems: "center", gap: 6, maxWidth: "100%",
              paddingHorizontal: 12, paddingVertical: DIALOG.buttonPadding - 1, borderRadius: 999, borderWidth: 1,
              borderColor: selected ? theme.colors.accent : theme.colors.border,
              backgroundColor: selected || hovered ? theme.colors.surface2 : undefined,
            })}
          >
            <Icon name={selected ? "Check" : "Server"} size={14} color={selected ? theme.colors.accent : theme.colors.foregroundMuted} />
            <Text numberOfLines={1} style={{ flexShrink: 1, color: theme.colors.foreground, fontSize: 13 }}>{label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

function SampleFolder({ sample, ...props }: AddFolderFormProps & { sample: ProjectRef }) {
  const root = useProject(sample, (item) => item.rootPath);
  return <AddFolderForm {...props} initialPath={parentFolder(root)} />;
}

/** Paseo's own wait after the last key before it searches, so typing does not search per key. */
const FOLDER_SEARCH_DELAY_MS = 250;

function folderName(path: string): string {
  const trimmed = path.replace(/[\\/]+$/, "");
  return trimmed.slice(Math.max(trimmed.lastIndexOf("/"), trimmed.lastIndexOf("\\")) + 1) || path;
}

/** `inside` is the text that lists the folder's own folders; the typed path has none. */
type FolderChoice = { path: string; title: string; detail: string; inside: string | null };

/** The answer for one query. `folders` is null on a daemon that cannot search. */
type FolderSearch = { query: string; folders: FolderChoice[] | null; error: string | null };

function FolderRow({
  choice,
  selected,
  theme,
  onPress,
  onOpen,
}: {
  choice: FolderChoice;
  selected: boolean;
  theme: Theme;
  onPress: () => void;
  /** Lists the folders inside this one, so a long name never has to be typed. */
  onOpen: (() => void) | null;
}) {
  const t = useT();
  return (
    <View
      style={{
        flexDirection: "row",
        alignItems: "center",
        borderRadius: 6,
        backgroundColor: selected ? theme.colors.surface2 : undefined,
      }}
    >
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${choice.title}, ${choice.detail}`}
        accessibilityState={{ selected }}
        {...currentProps(selected)}
        onPress={onPress}
        style={({ hovered }: PressState) => ({
          flex: 1, minWidth: 0, flexDirection: "row", alignItems: "center", gap: 8, paddingVertical: 6, paddingLeft: 10,
          borderRadius: 6, backgroundColor: hovered ? theme.colors.surface2 : undefined,
        })}
      >
        <Icon name="Folder" size={15} color={theme.colors.foregroundMuted} />
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text numberOfLines={1} style={{ color: theme.colors.foreground, fontSize: 13 }}>
            {choice.title}
          </Text>
          <Text numberOfLines={1} style={{ color: theme.colors.foregroundMuted, fontSize: 11 }}>
            {choice.detail}
          </Text>
        </View>
      </Pressable>
      {onOpen ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t("folder.inside", { name: choice.title })}
          hitSlop={6}
          onPress={onOpen}
          style={{ padding: 6, marginRight: 4 }}
        >
          <Icon name="ChevronRight" size={15} color={theme.colors.foregroundMuted} />
        </Pressable>
      ) : null}
    </View>
  );
}

function AddFolderForm({
  title,
  hostId,
  host,
  remote,
  children,
  theme,
  initialPath,
  addFolder,
  searchFolders,
  onAdded,
  onClose,
}: AddFolderFormProps & { initialPath: string }) {
  const t = useT();
  // The field stays uncontrolled so typing with an input method is never cut short. Opening a
  // folder from the list mounts a new field that starts with that folder's path.
  const [field, setField] = useState({ key: 0, start: initialPath });
  const [query, setQuery] = useState(initialPath);
  const [search, setSearch] = useState<FolderSearch | null>(null);
  // The row the user picked; until then the first row counts, as in Paseo.
  const [picked, setPicked] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // A missing folder is created only after a second, explicit press.
  const [missing, setMissing] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [folderWindow, setFolderWindow] = useState<FolderWindow | null>(null);
  const [browsing, setBrowsing] = useState(false);
  const text = query.trim();

  useEffect(() => {
    if (hostId === null) return;
    let current = true;
    void findFolderWindow(hostId).then((found) => current && setFolderWindow(() => found));
    return () => {
      current = false;
    };
  }, [hostId]);

  useEffect(() => {
    if (!text || remote !== null) {
      setSearch(null);
      return;
    }
    let current = true;
    const timer = setTimeout(() => {
      const answer = (result: FolderSearch) => current && setSearch(result);
      searchFolders({ query: text }).then(
        (result) =>
          answer({
            query: text,
            folders: result.supported
              ? result.folders.map((folder) => ({
                  path: folder.path,
                  title: folderName(folder.path),
                  detail: folder.shown,
                  inside: `${folder.shown}/`,
                }))
              : null,
            error: result.error,
          }),
        (reason: unknown) => answer({ query: text, folders: [], error: errorText(reason) }),
      );
    }, FOLDER_SEARCH_DELAY_MS);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [remote, text, searchFolders]);

  // Earlier results stay on screen while a new search runs, but only a picked row or the typed
  // path counts until it answers, so Return never adds a folder from an older search.
  const waiting = remote === null && text.length > 0 && search?.query !== text;
  const found = search?.folders ?? [];
  const typed: FolderChoice[] =
    (isFullPath(text) || (remote !== null && /^[a-z]:[\\/]/i.test(text))) && !found.some((folder) => folder.path === text || folder.detail === text)
      ? [{ path: text, title: text, detail: t("folder.thisPath"), inside: null }]
      : [];
  const rows = [...typed, ...found];
  const chosen =
    rows.find((row) => row.path === picked) ?? (waiting && typed.length === 0 ? undefined : rows[0]);
  // Like Paseo, a notice stands in for an empty list only: a typed path that finds no folder still
  // has its own row.
  const notice =
    rows.length > 0 || search === null || search.folders === null
      ? null
      : waiting
        ? t("folder.searching")
        : search.error === null
          ? t("folder.noMatches")
          : null;

  const run = (path: string, create: boolean) => {
    if (busy) return;
    setBusy(true);
    setError(null);
    const adding: Promise<AddFolderResult & { workspaceId?: string }> =
      remote !== null && hostId !== null ? openFolderOn(hostId, path) : addFolder({ path, create });
    adding.then(
      (result) => {
        setBusy(false);
        if (result.status === "added") return onAdded(result.serverId, result.projectId, result.workspaceId);
        if (result.status === "missing") return setMissing(result.path);
        setMissing(null);
        setError(
          result.code === "relative"
            ? t("folder.relative")
            : result.code === "unsupported"
              ? t("folder.unsupported")
              : t("folder.failed", { reason: result.message ?? "" }),
        );
      },
      (reason: unknown) => {
        setBusy(false);
        setError(t("folder.failed", { reason: errorText(reason) }));
      },
    );
  };
  const browse = (open: FolderWindow) => {
    setBrowsing(true);
    setMissing(null);
    setError(null);
    // The window knows no `~`; without a start it opens where it was last.
    open(text.startsWith("/") ? text.slice(0, text.lastIndexOf("/") + 1) : undefined)
      .then(
        (path) => (path ? run(path, false) : undefined),
        (reason: unknown) => setError(t("folder.failed", { reason: errorText(reason) })),
      )
      .finally(() => setBrowsing(false));
  };
  const edited = (next: string) => {
    setQuery(next);
    setPicked(null);
    setMissing(null);
    setError(null);
  };
  const pick = (path: string) => {
    setPicked(path);
    setMissing(null);
    setError(null);
  };
  const openFolder = (inside: string) => {
    setField((before) => ({ key: before.key + 1, start: inside }));
    edited(inside);
  };
  const hint = (line: string) => (
    <Text style={{ color: theme.colors.foregroundMuted, fontSize: 12, lineHeight: 17 }}>{line}</Text>
  );
  return (
    <Modal title={title} open onOpenChange={closeOnDismiss(onClose)}>
      <Modal.Content>
        {children}
        <View style={{ flexDirection: "row", gap: 10 }}>
          <TextInput
            key={field.key}
            accessibilityLabel={t("folder.pathLabel")}
            autoFocus
            autoCapitalize="none"
            autoCorrect={false}
            defaultValue={field.start}
            onChangeText={edited}
            // Return only adds; creating a missing folder takes the button.
            onSubmitEditing={() => (chosen ? run(chosen.path, false) : undefined)}
            blurOnSubmit={BLUR_ON_RETURN}
            editable={!busy}
            placeholder={t(remote === null ? "folder.search" : "folder.pathLabel")}
            placeholderTextColor={theme.colors.foregroundMuted}
            style={{
              flex: 1,
              minWidth: 0,
              color: theme.colors.foreground,
              fontSize: 13,
              paddingVertical: 8,
              paddingHorizontal: 10,
              borderRadius: 6,
              borderWidth: 1,
              borderColor: theme.colors.border,
              backgroundColor: theme.colors.surface1,
            }}
          />
          {folderWindow ? (
            <DialogButton
              icon="FolderOpen"
              label={t("folder.browse")}
              theme={theme}
              onPress={() => browse(folderWindow)}
              disabled={busy || browsing}
            />
          ) : null}
        </View>
        {rows.length > 0 ? (
          <ScrollView style={{ maxHeight: 240, flexGrow: 0 }} nestedScrollEnabled keyboardShouldPersistTaps="handled">
            {rows.map((row) => (
              <FolderRow
                key={row.path}
                choice={row}
                selected={row === chosen}
                theme={theme}
                onPress={() => pick(row.path)}
                onOpen={row.inside === null ? null : () => openFolder(row.inside!)}
              />
            ))}
          </ScrollView>
        ) : null}
        {notice !== null ? hint(notice) : null}
        {search?.error ? <Body theme={theme} tone="warning">{t("folder.searchFailed", { reason: search.error })}</Body> : null}
        {hint(remote === null ? t("folder.hint") : t("folder.hintOther", { host: remote }))}
        {host && !children ? hint(t("folder.host", { host })) : null}
        {missing !== null ? <Body theme={theme}>{t("folder.missing", { path: missing })}</Body> : null}
        {error !== null ? <Body theme={theme} tone="warning">{error}</Body> : null}
        <Buttons>
          <DialogButton label={t("common.cancel")} theme={theme} onPress={onClose} disabled={busy} />
          <DialogButton
            label={busy ? t("folder.adding") : missing !== null ? t("folder.create") : t("folder.submit")}
            theme={theme}
            kind="primary"
            disabled={busy || (missing === null && !chosen)}
            onPress={() => (missing !== null ? run(missing, true) : chosen ? run(chosen.path, false) : undefined)}
          />
        </Buttons>
      </Modal.Content>
    </Modal>
  );
}

export function RemoveProjectDialog({
  reference,
  theme,
  busy,
  onConfirm,
  onClose,
}: {
  reference: ProjectRef;
  theme: Theme;
  busy: boolean;
  /** Receives the keys of the workspaces Paseo will archive with the project. */
  onConfirm: (workspaceKeys: string[]) => void;
  onClose: () => void;
}) {
  const t = useT();
  const name = useProject(reference, (item) => ({ name: item.displayName }))?.name ?? reference.id;
  const kinds = useWorkspaces({
    where: (item) => projectKeyOf(item) === reference.key && !item.archivingAt,
    groupBy: (item) => item.kind,
  });
  const total = kinds.reduce((sum, group) => sum + group.items.length, 0);
  const worktrees = kinds.find((group) => group.key === "worktree")?.items.length ?? 0;
  return (
    <Modal
      title={t("project.removeTitle", { name })}
      open
      onOpenChange={closeOnDismiss(busy ? () => {} : onClose)}
    >
      <Modal.Content>
        {worktrees > 0 ? (
          <Body theme={theme} tone="warning">
            {t("project.removeWorktreeWarning", { count: worktrees })}
          </Body>
        ) : null}
        <Body theme={theme}>{t("project.removeBody", { count: total })}</Body>
        <Buttons>
          <DialogButton label={t("common.cancel")} theme={theme} onPress={onClose} disabled={busy} />
          <DialogButton
            label={busy ? t("project.removing") : t("project.removeConfirm")}
            theme={theme}
            kind="danger"
            onPress={() => onConfirm(kinds.flatMap((group) => group.items.map((item) => item.key)))}
            disabled={busy}
          />
        </Buttons>
      </Modal.Content>
    </Modal>
  );
}

export function WorkspaceMenuDialog({
  reference,
  order,
  theme,
  initialStep = "menu",
  onDecorate,
  onArchived,
  onClose,
}: {
  reference: WorkspaceRef;
  /** Its place in its project. */
  order?: MenuOrder;
  theme: Theme;
  /** The row's Archive button opens the confirmation directly. */
  initialStep?: "menu" | "archive";
  onDecorate: (name: string) => void;
  onArchived: () => void;
  onClose: () => void;
}) {
  const t = useT();
  const paseo = usePaseo();
  const toast = useToast();
  const workspace = useWorkspace(reference, (item) => ({
    title: item.title ?? item.name,
    customTitle: item.title,
    pinned: !!item.pinnedAt,
    directory: item.directory,
    branch: item.branch,
    worktree: item.kind === "worktree",
    labels: item.labels,
    status: item.status,
    busy: isBusyIndicator(item.indicator),
  }));
  const [step, setStep] = useState<"menu" | "rename" | "archive" | "labels">(initialStep);
  const mark = useRpc(markWorkspaceRpc);
  const [initialName, setInitialName] = useState("");
  const draftName = useRef("");
  const [busy, setBusy] = useState(false);

  if (!workspace) return null;
  const handle = () => paseo.workspaces.ref(reference);
  const run = async (action: () => Promise<unknown>, done: string, failed: string) => {
    setBusy(true);
    try {
      await action();
      onClose();
      toast.show(done);
    } catch (error) {
      setBusy(false);
      toast.error(`${failed} ${errorText(error)}`);
    }
  };
  const copy = (text: string, done: string) => {
    onClose();
    copyText(text).then(
      () => toast.show(done),
      (error: unknown) => toast.error(t("toast.copyFailed", { reason: errorText(error) })),
    );
  };

  if (step === "rename") {
    const submit = () => {
      const next = draftName.current.trim() || null;
      // Saving the name unchanged would pin an automatic name as a fixed title.
      if (next === (initialName.trim() || null)) return onClose();
      void run(() => handle().setTitle(next), t("workspace.renamed"), t("workspace.renameFailed"));
    };
    return (
      <Modal title={t("workspace.renameTitle")} open onOpenChange={closeOnDismiss(onClose)}>
        <Modal.Content>
          <TextInput
            accessibilityLabel={t("workspace.nameLabel")}
            autoFocus
            selectTextOnFocus
            autoCapitalize="none"
            autoCorrect={false}
            // Keep the native IME in charge of composing text; only seed the input on mount.
            defaultValue={initialName}
            onChangeText={(text) => {
              draftName.current = text;
            }}
            onSubmitEditing={submit}
            blurOnSubmit={BLUR_ON_RETURN}
            editable={!busy}
            placeholder={t("workspace.namePlaceholder")}
            placeholderTextColor={theme.colors.foregroundMuted}
            style={{
              color: theme.colors.foreground,
              fontSize: 13,
              paddingVertical: 8,
              paddingHorizontal: 10,
              borderRadius: 6,
              borderWidth: 1,
              borderColor: theme.colors.border,
              backgroundColor: theme.colors.surface1,
            }}
          />
          <Buttons>
            <DialogButton label={t("common.cancel")} theme={theme} onPress={onClose} disabled={busy} />
            <DialogButton
              label={t("common.save")}
              theme={theme}
              kind="primary"
              onPress={submit}
              disabled={busy}
            />
          </Buttons>
        </Modal.Content>
      </Modal>
    );
  }

  if (step === "labels") {
    return (
      <WorkspaceLabelsDialog
        reference={reference}
        name={workspace.title}
        assigned={workspace.labels}
        theme={theme}
        onClose={onClose}
      />
    );
  }

  if (step === "archive") {
    return (
      <Modal
        title={t("workspace.archiveTitle", { name: workspace.title })}
        open
        onOpenChange={closeOnDismiss(onClose)}
      >
        <Modal.Content>
          {workspace.worktree ? (
            <Body theme={theme} tone="warning">
              {t("workspace.archiveWorktreeWarning")}
            </Body>
          ) : null}
          {workspace.busy ? (
            <Body theme={theme} tone="warning">
              {t("workspace.archiveRunningWarning")}
            </Body>
          ) : null}
          <Body theme={theme}>{t("workspace.archiveBody")}</Body>
          <Buttons>
            <DialogButton label={t("common.cancel")} theme={theme} onPress={onClose} disabled={busy} />
            <DialogButton
              label={busy ? t("workspace.archiving") : t("workspace.archive")}
              theme={theme}
              kind="danger"
              disabled={busy}
              onPress={() =>
                void run(
                  async () => {
                    await handle().archive();
                    onArchived();
                  },
                  t("workspace.archived"),
                  t("workspace.archiveFailed"),
                )
              }
            />
          </Buttons>
        </Modal.Content>
      </Modal>
    );
  }

  return (
    <Modal title={workspace.title} open onOpenChange={closeOnDismiss(onClose)}>
      <Modal.Content contentContainerStyle={{ padding: 8, gap: 2 }}>
        <MenuRow
          label={t("workspace.rename")}
          icon="Pencil"
          theme={theme}
          onPress={() => {
            const name = workspace.customTitle ?? workspace.title;
            draftName.current = name;
            setInitialName(name);
            setStep("rename");
          }}
        />
        {workspace.status === "attention" || workspace.status === "failed" || workspace.status === "done" ? (
          <MenuRow
            label={workspace.status === "done" ? t("workspace.markUnread") : t("workspace.markRead")}
            icon={workspace.status === "done" ? "CircleDot" : "CircleCheck"}
            theme={theme}
            disabled={busy}
            onPress={() =>
              void run(
                async () => {
                  const result = await mark({
                    hostId: reference.hostId,
                    workspaceId: reference.id,
                    read: workspace.status !== "done",
                  });
                  if (!result.done) throw new Error(t("workspace.markOtherHost"));
                },
                workspace.status === "done" ? t("workspace.markedUnread") : t("workspace.markedRead"),
                t("workspace.markFailed"),
              )
            }
          />
        ) : null}
        <MenuRow
          label={t("workspace.color")}
          icon="Palette"
          theme={theme}
          onPress={() => onDecorate(workspace.title)}
        />
        <MenuRow
          label={workspace.pinned ? t("workspace.unpin") : t("workspace.pin")}
          icon={workspace.pinned ? "PinOff" : "Pin"}
          theme={theme}
          disabled={busy}
          onPress={() =>
            void run(
              () => handle().setPinned(!workspace.pinned),
              workspace.pinned ? t("workspace.unpinned") : t("workspace.pinned"),
              t("workspace.pinFailed"),
            )
          }
        />
        <OrderRow order={order} theme={theme} />
        <MenuRow label={t("workspace.labels")} icon="Tag" theme={theme} onPress={() => setStep("labels")} />
        <MenuRow
          label={t("workspace.copyPath")}
          icon="Copy"
          theme={theme}
          onPress={() => copy(workspace.directory, t("toast.pathCopied"))}
        />
        {workspace.branch ? (
          <MenuRow
            label={t("workspace.copyBranch")}
            icon="GitBranch"
            theme={theme}
            onPress={() => copy(workspace.branch ?? "", t("toast.branchCopied"))}
          />
        ) : null}
        <MenuRow
          label={t("workspace.archive")}
          icon="Archive"
          theme={theme}
          danger
          onPress={() => setStep("archive")}
        />
      </Modal.Content>
    </Modal>
  );
}

/**
 * Ticks the workspace's labels on and off, like the app's Labels submenu. Lists the host's labels
 * with their colors, plus any name seen on a workspace when the host's list is unavailable.
 */
function WorkspaceLabelsDialog({
  reference,
  name,
  assigned,
  theme,
  onClose,
}: {
  reference: WorkspaceRef;
  name: string;
  assigned: readonly string[];
  theme: Theme;
  onClose: () => void;
}) {
  const t = useT();
  const paseo = usePaseo();
  const toast = useToast();
  const catalog = useLabelCatalog(reference.hostId);
  // Grouping by label yields one group per label name in use on this host.
  const seenNames = useWorkspaces({
    where: (item) => item.hostId === reference.hostId,
    groupBy: (item) => item.labels,
  }).map((group) => group.key);
  const [busy, setBusy] = useState(false);
  const [draft, setDraft] = useState("");
  const assignedKeys = new Set(assigned.map(labelKey));
  const colors = new Map((catalog.labels ?? []).map((label) => [labelKey(label.name), label.color]));
  const names = new Map<string, string>();
  for (const label of catalog.labels ?? []) names.set(labelKey(label.name), label.name);
  for (const label of [...seenNames, ...assigned]) if (!names.has(labelKey(label))) names.set(labelKey(label), label);
  const list = [...names.values()].sort((a, b) => a.localeCompare(b, undefined, { sensitivity: "base" }));

  const toggle = async (label: string, on: boolean) => {
    setBusy(true);
    try {
      await paseo.workspaces.ref(reference).setLabel(label, { assigned: on });
      await catalog.refresh();
    } catch (error) {
      toast.error(`${t("workspace.labelsFailed")} ${errorText(error)}`);
    } finally {
      setBusy(false);
    }
  };
  const add = () => {
    const label = draft.replace(/\s+/g, " ").trim();
    if (!label) return;
    setDraft("");
    void toggle(label, true);
  };

  return (
    <Modal title={t("workspace.labelsTitle", { name })} open onOpenChange={closeOnDismiss(onClose)}>
      <Modal.Content contentContainerStyle={{ padding: 8, gap: 8 }}>
        <View style={{ gap: 2 }}>
          {list.length === 0 ? <MenuHint text={t("workspace.labelsEmpty")} theme={theme} /> : null}
          {list.map((label) => {
            const on = assignedKeys.has(labelKey(label));
            return (
              <Pressable
                key={labelKey(label)}
                accessibilityRole="checkbox"
                accessibilityLabel={label}
                accessibilityState={{ checked: on, disabled: busy }}
                aria-checked={on}
                disabled={busy}
                onPress={() => void toggle(label, !on)}
                style={({ hovered }: PressState) => ({
                  flexDirection: "row",
                  alignItems: "center",
                  gap: 8,
                  minHeight: DIALOG.row,
                  paddingHorizontal: 10,
                  borderRadius: 6,
                  opacity: busy ? 0.6 : 1,
                  backgroundColor: hovered && !busy ? theme.colors.surface2 : undefined,
                })}
              >
                <View
                  style={{
                    width: 10,
                    height: 10,
                    borderRadius: 5,
                    backgroundColor: labelColors(colors.get(labelKey(label)), theme).text,
                  }}
                />
                <Text numberOfLines={1} style={{ flex: 1, color: theme.colors.foreground, fontSize: 13 }}>
                  {label}
                </Text>
                {on ? <Icon name="Check" size={15} color={theme.colors.accent} /> : null}
              </Pressable>
            );
          })}
        </View>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
          <TextInput
            accessibilityLabel={t("workspace.newLabel")}
            autoCapitalize="none"
            autoCorrect={false}
            value={draft}
            onChangeText={setDraft}
            onSubmitEditing={add}
            blurOnSubmit={BLUR_ON_RETURN}
            editable={!busy}
            placeholder={t("workspace.newLabelPlaceholder")}
            placeholderTextColor={theme.colors.foregroundMuted}
            style={{
              flex: 1,
              color: theme.colors.foreground,
              fontSize: 13,
              paddingVertical: 8,
              paddingHorizontal: 10,
              borderRadius: 6,
              borderWidth: 1,
              borderColor: theme.colors.border,
              backgroundColor: theme.colors.surface1,
            }}
          />
          <DialogButton label={t("workspace.addLabel")} theme={theme} onPress={add} disabled={busy || !draft.trim()} />
        </View>
        <Buttons>
          <DialogButton label={t("workspace.labelsDone")} theme={theme} kind="primary" onPress={onClose} />
        </Buttons>
      </Modal.Content>
    </Modal>
  );
}

/** Asks before archiving a running agent from its By relation row, because archiving stops it. */
export function ArchiveAgentDialog({
  name,
  theme,
  onConfirm,
  onClose,
}: {
  name: string;
  theme: Theme;
  /** Archives and reports the result itself; the dialog only waits for it. */
  onConfirm: () => Promise<void>;
  onClose: () => void;
}) {
  const t = useT();
  const [busy, setBusy] = useState(false);
  return (
    <Modal title={t("relation.archiveTitle")} open onOpenChange={closeOnDismiss(onClose)}>
      <Modal.Content>
        <Body theme={theme} tone="warning">
          {t("relation.archiveRunningBody", { name })}
        </Body>
        <Buttons>
          <DialogButton label={t("common.cancel")} theme={theme} onPress={onClose} disabled={busy} />
          <DialogButton
            label={busy ? t("workspace.archiving") : t("workspace.archive")}
            theme={theme}
            kind="danger"
            disabled={busy}
            onPress={() => {
              setBusy(true);
              void onConfirm().then(onClose);
            }}
          />
        </Buttons>
      </Modal.Content>
    </Modal>
  );
}

/** A group's ⋯ menu. The heading itself shows only + and ⋯. */
export function GroupMenuDialog({
  name,
  order,
  theme,
  onDecorate,
  onRename,
  onDelete,
  onClose,
}: {
  name: string;
  order?: MenuOrder;
  theme: Theme;
  onDecorate: () => void;
  onRename: () => void;
  onDelete: () => void;
  onClose: () => void;
}) {
  const t = useT();
  return (
    <Modal title={name} open onOpenChange={closeOnDismiss(onClose)}>
      <Modal.Content contentContainerStyle={{ padding: 8, gap: 2 }}>
        <MenuRow label={t("project.rename")} icon="Pencil" theme={theme} onPress={onRename} />
        <MenuRow label={t("project.decorateItem")} icon="Palette" theme={theme} onPress={onDecorate} />
        <OrderRow order={order} theme={theme} />
        <MenuRow label={t("group.deleteItem")} icon="Trash2" theme={theme} onPress={onDelete} danger />
      </Modal.Content>
    </Modal>
  );
}

/** Asks before a folder added to one group takes its project out of another. */
export function MoveProjectDialog({ from, to, theme, onConfirm, onClose }: {
  from: string;
  to: string;
  theme: Theme;
  onConfirm: () => void;
  onClose: () => void;
}) {
  const t = useT();
  return (
    <Modal title={t("folder.takenTitle")} open onOpenChange={closeOnDismiss(onClose)}>
      <Modal.Content>
        <Body theme={theme}>{t("folder.takenBody", { from, to })}</Body>
        <Buttons>
          <DialogButton label={t("common.cancel")} theme={theme} onPress={onClose} />
          <DialogButton label={t("folder.takenConfirm")} theme={theme} kind="primary" onPress={onConfirm} />
        </Buttons>
      </Modal.Content>
    </Modal>
  );
}

export function DeleteGroupDialog({
  group,
  theme,
  onConfirm,
  onClose,
}: {
  group: ProjectGroup;
  theme: Theme;
  onConfirm: () => void;
  onClose: () => void;
}) {
  const t = useT();
  return (
    <Modal title={t("group.deleteTitle", { name: group.name })} open onOpenChange={closeOnDismiss(onClose)}>
      <Modal.Content>
        <Body theme={theme}>{t("group.deleteBody", { count: group.projects.length })}</Body>
        <Buttons>
          <DialogButton label={t("common.cancel")} theme={theme} onPress={onClose} />
          <DialogButton label={t("group.deleteConfirm")} theme={theme} kind="danger" onPress={onConfirm} />
        </Buttons>
      </Modal.Content>
    </Modal>
  );
}

/** Asks before the look settings of this device go back to their defaults, which cannot be undone. */
export function ResetAppearanceDialog({ theme, onConfirm, onClose }: {
  theme: Theme;
  onConfirm: () => void;
  onClose: () => void;
}) {
  const t = useT();
  return (
    <Modal title={t("settings.resetTitle")} open onOpenChange={closeOnDismiss(onClose)}>
      <Modal.Content>
        <Body theme={theme}>{t("settings.resetBody")}</Body>
        <Buttons>
          <DialogButton label={t("common.cancel")} theme={theme} onPress={onClose} />
          <DialogButton label={t("settings.resetAction")} theme={theme} kind="danger" onPress={onConfirm} />
        </Buttons>
      </Modal.Content>
    </Modal>
  );
}
