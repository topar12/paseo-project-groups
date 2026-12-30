import { useHosts, useSettings, type PluginSurfaceProps } from "@getpaseo/plugin/client";
import {
  Icon,
  SettingsAction,
  SettingsCard,
  SettingsRow,
  SettingsSection,
  SettingsSelect,
  SettingsSwitch,
} from "@getpaseo/plugin/client/ui";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { Pressable, Text, View } from "react-native";
import {
  appearanceDocument,
  DENSITIES,
  GROUP_SPACINGS,
  INDENTS,
  LANGUAGES,
  PASEO_WORKSPACE_LIMIT,
  RELATION_WIDTHS,
  ROW_TRAILINGS,
  RUNNING_INDICATORS,
  STATUS_TITLE_SIZES,
  TEXT_SIZES,
  WORKSPACE_LIMIT_CHOICES,
  WORKSPACE_SORTS,
  WORKSPACE_TITLES,
  type AppearanceValues,
  type RunningIndicator,
} from "../shared/settings";
import { PALETTE, Swatch } from "./decor";
import { ResetAppearanceDialog } from "./dialogs";
import { useT } from "./i18n";
import { FAMILY_PALETTE, LANE_STEP, RAIL_CONTENT_INSET, RelationshipRail } from "./relationship-rail";
import { appFontSize, DEFAULT_APPEARANCE, LookContext, lookFrom, useLook } from "./look";
import { SubagentLine } from "./relationships";
import {
  Badged, canHover, indicatorColor, ProjectName, PullRequestDetails, rowStyles, StatusDot, StatusTitle, TabDisclosure, workspaceRowHeight,
} from "./rows";
import { isPet, RunningSpinner } from "./running-spinner";
import { LabelChip } from "./labels";
import { useSettingsSaver } from "./save";

/** Each language is named in its own language so it can be found in any locale. */
const LANGUAGE_NAMES = { en: "English", es: "Español", ko: "한국어", "zh-CN": "简体中文" } as const;

type Theme = PluginSurfaceProps["theme"];
const TABS = [
  { key: "show", icon: "Eye" },
  { key: "colors", icon: "Palette" },
  { key: "sizes", icon: "Type" },
  { key: "list", icon: "ArrowDownUp" },
] as const;
type Tab = (typeof TABS)[number]["key"];

function SettingsTabs({ theme, tab, select, compact }: {
  theme: Theme;
  tab: Tab;
  select: (tab: Tab) => void;
  compact: boolean;
}) {
  const t = useT();
  const { colors } = theme;
  return (
    <View accessibilityRole="tablist" style={{ flexDirection: "row", flexWrap: "wrap", gap: 4, padding: 4, borderRadius: 10, backgroundColor: colors.surface1 }}>
      {TABS.map(({ key, icon }) => {
        const selected = tab === key;
        const color = selected ? colors.foreground : colors.foregroundMuted;
        return (
          <Pressable
            key={key}
            accessibilityRole="tab"
            accessibilityState={{ selected }}
            aria-selected={selected}
            accessibilityLabel={t(`settings.tabs.${key}`)}
            onPress={() => select(key)}
            style={({ pressed }) => ({
              flexGrow: 1, flexBasis: compact ? "45%" : 0, minWidth: 0, minHeight: compact ? 44 : 36, paddingVertical: 6,
              flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6,
              borderRadius: 7, backgroundColor: selected || pressed ? colors.surface2 : undefined,
            })}
          >
            {!compact && <Icon name={icon} color={selected ? colors.accent : color} size={16} />}
            <Text style={{ color, fontSize: 13, fontWeight: selected ? "600" : "400", textAlign: "center", flexShrink: 1 }}>
              {t(`settings.tabs.${key}`)}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

function IndicatorPicker({ theme, values, onChange }: {
  theme: Theme;
  values: AppearanceValues;
  onChange: (kind: RunningIndicator) => void;
}) {
  const t = useT();
  const { colors } = theme;
  const [hover, setHover] = useState<RunningIndicator | null>(null);
  const [focus, setFocus] = useState<RunningIndicator | null>(null);
  const visible = values.showStatusDots || values.showFoldedStatus;
  const title = t("settings.runningIndicator");
  const name = (kind: RunningIndicator) => t(`settings.runningIndicators.${kind}`);
  return (
    <SettingsSection title={title} trailing={
      <Text style={{ fontSize: 13, color: colors.foreground, flexShrink: 1 }}>{name(values.runningIndicator)}</Text>
    }>
      <View style={{ gap: 10 }}>
        <View accessibilityRole="radiogroup" accessibilityLabel={title} style={{ flexDirection: "row", gap: 6, flexWrap: "wrap" }}>
          {RUNNING_INDICATORS.map((kind) => {
            const selected = values.runningIndicator === kind;
            const previewing = (hover ?? focus) === kind;
            return (
              <Pressable
                key={kind}
                accessibilityRole="radio"
                accessibilityLabel={name(kind)}
                accessibilityState={{ checked: selected }}
                aria-checked={selected}
                onPress={() => { if (!selected) onChange(kind); }}
                onHoverIn={() => setHover(kind)}
                onHoverOut={() => setHover(null)}
                onFocus={() => setFocus(kind)}
                onBlur={() => setFocus(null)}
                style={({ pressed }) => ({
                  flexGrow: 1, flexBasis: 44, height: 60, alignItems: "center", justifyContent: "center",
                  borderRadius: 10, borderWidth: 1.5, borderColor: selected ? colors.accent : colors.border,
                  backgroundColor: selected || pressed || previewing ? colors.surface2 : colors.surface1,
                })}
              >
                <RunningSpinner
                  kind={kind}
                  size={24}
                  color={values.runningColor ?? (isPet(kind) ? colors.foreground : colors.accent)}
                  animate={selected || previewing}
                />
                {selected && (
                  <View style={{ position: "absolute", right: 3, bottom: 3 }}>
                    <Icon name="Check" size={13} color={colors.accent} />
                  </View>
                )}
              </Pressable>
            );
          })}
        </View>
        {!visible && <Text style={{ color: colors.foreground, fontSize: 13, lineHeight: 19 }}>{t("settings.indicatorHidden")}</Text>}
      </View>
    </SettingsSection>
  );
}

/** A few choices side by side: all in sight, and one press to change. */
function Segments<Value extends string>({ label, value, options, onChange, theme, touch }: {
  label: string;
  value: Value;
  options: readonly { value: Value; label: string; mark?: ReactNode }[];
  onChange: (value: Value) => void;
  theme: Theme;
  touch: boolean;
}) {
  const { colors } = theme;
  return (
    <View accessibilityRole="radiogroup" accessibilityLabel={label} style={{
      flexDirection: "row", flexWrap: "wrap", flexShrink: 1, gap: 2, padding: 2, borderRadius: 8, backgroundColor: colors.surface2,
    }}>
      {options.map((option) => {
        const selected = option.value === value;
        return (
          <Pressable
            key={option.value}
            accessibilityRole="radio"
            accessibilityLabel={option.label}
            accessibilityState={{ checked: selected }}
            aria-checked={selected}
            onPress={() => { if (!selected) onChange(option.value); }}
            style={({ pressed }) => ({
              minHeight: touch ? 38 : 28, minWidth: 40, paddingHorizontal: 10, alignItems: "center", justifyContent: "center",
              borderRadius: 6, backgroundColor: selected || pressed ? colors.surface0 : undefined,
            })}
          >
            {option.mark ?? (
              <Text style={{ fontSize: 13, color: selected ? colors.foreground : colors.foregroundMuted, fontWeight: selected ? "600" : "400" }}>
                {option.label}
              </Text>
            )}
          </Pressable>
        );
      })}
    </View>
  );
}

/** A settings row with its choices side by side. */
function Choices<Value extends string>({ hint, ...segments }: Parameters<typeof Segments<Value>>[0] & { hint?: string }) {
  return (
    <SettingsRow label={segments.label} hint={hint}>
      <Segments {...segments} />
    </SettingsRow>
  );
}

/** What can have a color of its own. Done has no mark. */
const COLORS = [
  { status: "running", key: "runningColor" },
  { status: "needs_input", key: "needsInputColor" },
  { status: "failed", key: "failedColor" },
  { status: "attention", key: "attentionColor" },
  { status: null, key: "relationColor" },
] as const;

/** One row for each color. A press opens the choices right under it. */
function ColorRows({ theme, values, onChange }: {
  theme: Theme;
  values: AppearanceValues;
  onChange: (patch: Partial<AppearanceValues>) => void;
}) {
  const t = useT();
  const { colors } = theme;
  const { statusColors } = lookFrom(values);
  const [open, setOpen] = useState<(typeof COLORS)[number]["key"] | null>(null);
  const choices = [
    { color: null, label: t("decorate.defaultColor") },
    ...PALETTE.map(({ color, name }) => ({ color, label: t(`decorate.colors.${name}`) })),
  ];
  return (
    <SettingsCard>
      {COLORS.map(({ status, key }) => {
        const picked = values[key];
        const expanded = open === key;
        const name = t(status ? `status.${status}` : "settings.lines");
        const colorName = !picked && !status ? t("settings.lineAuto") : choices.find(({ color }) => color === picked)?.label ?? picked;
        // Lines without a picked color have one for each parent.
        const shown = status ? [indicatorColor(status, theme, statusColors)] : picked ? [picked] : FAMILY_PALETTE.slice(0, 3);
        return (
          <View key={key}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`${name}, ${colorName}`}
              accessibilityState={{ expanded }}
              aria-expanded={expanded}
              onPress={() => setOpen(expanded ? null : key)}
              style={({ pressed }) => ({
                flexDirection: "row", alignItems: "center", gap: 10, minHeight: 46, paddingHorizontal: 16,
                backgroundColor: pressed ? colors.surface2 : undefined,
              })}
            >
              <View style={{ width: 14, height: 14, borderRadius: 7, overflow: "hidden", flexDirection: "row" }}>
                {shown.map((color) => <View key={color} style={{ flex: 1, backgroundColor: color }} />)}
              </View>
              <Text style={{ flex: 1, fontSize: 14, color: colors.foreground }}>{name}</Text>
              <Text style={{ fontSize: 13, color: colors.foregroundMuted }}>{colorName}</Text>
              <Icon name={expanded ? "ChevronUp" : "ChevronDown"} size={14} color={colors.foregroundMuted} />
            </Pressable>
            {expanded && (
              <View style={{ gap: 6, paddingHorizontal: 9, paddingBottom: 12 }}>
                <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 4 }}>
                  {choices.map(({ color, label }) => (
                    <Swatch key={color ?? "default"} theme={theme} color={color} label={label}
                      selected={picked === color} onPress={() => onChange({ [key]: color })} />
                  ))}
                </View>
                {status === "running" && (
                  <Text style={{ paddingHorizontal: 7, fontSize: 13, lineHeight: 19, color: colors.foregroundMuted }}>
                    {t("settings.runningColorHint")}
                  </Text>
                )}
              </View>
            )}
          </View>
        );
      })}
    </SettingsCard>
  );
}

type Sample = "project" | "status";

/** Which sample shows a setting, when only one of them does. A change brings that one up. */
const SAMPLE_OF: Partial<Record<keyof AppearanceValues, Sample>> = {
  showStatusView: "status",
  statusTitleSize: "status",
  workspaceTitle: "project",
  rowTrailing: "project",
  showBranch: "project",
  showPullRequests: "project",
  showLabels: "project",
  showRelations: "project",
  relationColor: "project",
  relationWidth: "project",
  showProjectIcons: "project",
  showHostTags: "project",
  showFoldedStatus: "project",
  boldGroupNames: "project",
  groupSpacing: "project",
};

/** A sample of the sidebar, drawn with the chosen values by the parts the sidebar uses. */
function Preview({ sample, select, values, theme, compact, touch }: {
  sample: Sample;
  select: (sample: Sample) => void;
  values: AppearanceValues;
  theme: Theme;
  compact: boolean;
  touch: boolean;
}) {
  const t = useT();
  const look = useMemo(() => lookFrom(values, touch, appFontSize(theme)), [values, touch, theme]);
  // Rows read the look from context, so the sample uses the values being chosen.
  return (
    <LookContext.Provider value={look}>
      <View style={{
        paddingVertical: 6, borderRadius: 8, borderWidth: 1, borderColor: theme.colors.border, backgroundColor: theme.colors.surface1,
      }}>
        {values.showStatusView && (
          // Where the sidebar has its views.
          <View style={{ flexDirection: "row", paddingHorizontal: 6, paddingBottom: 6 }}>
            <Segments
              label={t("settings.preview")}
              value={sample}
              options={[{ value: "project", label: t("relation.projects") }, { value: "status", label: t("relation.statuses") }]}
              onChange={select}
              theme={theme}
              touch={touch}
            />
          </View>
        )}
        {sample === "status" && values.showStatusView ? <StatusSample theme={theme} /> : <ProjectSample theme={theme} compact={compact} showPullRequests={values.showPullRequests} />}
      </View>
    </LookContext.Provider>
  );
}

/** By status: a workspace under each status with a color. */
function StatusSample({ theme }: { theme: Theme }) {
  const t = useT();
  const look = useLook();
  const styles = rowStyles(theme, look);
  const workspaces = {
    needs_input: t("settings.sampleTest"), failed: t("settings.sampleReview"), attention: "main", running: t("settings.sampleWorkspace"),
  };
  return (["needs_input", "failed", "attention", "running"] as const).map((status) => (
    <View key={status}>
      <View style={[styles.header, { minHeight: look.statusTitle.row }]}>
        <Icon name="ChevronDown" size={look.icon - 1} color={theme.colors.foregroundMuted} />
        <StatusTitle status={status} count={1} theme={theme} />
      </View>
      <View style={[styles.row, { paddingLeft: look.workspaceIndent }]}>
        {look.showStatusDots && (
          <StatusDot theme={theme} color={indicatorColor(status, theme, look.statusColors)} running={status === "running"} />
        )}
        <Text numberOfLines={1} style={styles.workspaceName}>{workspaces[status]}</Text>
      </View>
    </View>
  ));
}

/** By project: groups, a folded project, and a workspace with subagents and a line to another workspace. */
function ProjectSample({ theme, compact, showPullRequests }: { theme: Theme; compact: boolean; showPullRequests: boolean }) {
  const [expanded, setExpanded] = useState(true);
  const t = useT();
  const look = useLook();
  const styles = useMemo(() => rowStyles(theme, look), [theme, look]);
  const muted = theme.colors.foregroundMuted;
  const branch = "fix/login";
  const title = look.workspaceTitle === "branch" ? branch : t("settings.sampleWorkspace");
  const showBranch = look.showBranch && look.workspaceTitle !== "branch";
  const hasDetails = showBranch || showPullRequests || look.showLabels;
  const folded = (status: "needs_input" | "running") => (look.showFoldedStatus ? status : "done");
  // As in the sidebar: the line's lane moves the rows over, and marks stay clear of its ends.
  const gutter = look.showRelations ? { paddingLeft: LANE_STEP } : null;
  const dot = (status: "attention" | "running") =>
    look.showStatusDots ? (
      <StatusDot
        theme={theme}
        color={indicatorColor(status, theme, look.statusColors)}
        running={status === "running"}
        leftRoom={look.showRelations ? look.workspaceIndent - RAIL_CONTENT_INSET : undefined}
      />
    ) : null;
  // Details make the first row taller by an amount only the screen knows.
  const [measured, setMeasured] = useState<number | null>(null);
  const first = measured ?? workspaceRowHeight(look, hasDetails);
  const bottom = first + (expanded ? 2 * look.tabRow : 0) + look.row / 2;
  return (
    <>
      <View style={gutter}>
        <View style={styles.header}>
          <Icon name="ChevronDown" size={look.icon - 1} color={muted} />
          <Text style={styles.groupName}>{t("settings.sampleGroup")}</Text>
          <Text style={styles.detail}>2</Text>
        </View>
        <View style={[styles.row, { paddingLeft: look.projectIndent }]}>
          <Icon name="ChevronDown" size={look.icon - 1} color={muted} />
          {look.showProjectIcons ? <Icon name="Folder" size={look.icon} color={muted} /> : null}
          <ProjectName name="my-app" host={look.showHostTags ? "Mac" : null} theme={theme} />
        </View>
      </View>
      <View style={gutter}>
        <View
          onLayout={({ nativeEvent }) => setMeasured(nativeEvent.layout.height)}
          style={[styles.row, { paddingLeft: look.workspaceIndent, minHeight: workspaceRowHeight(look, hasDetails) }]}
        >
          {dot("running")}
          <View style={{ flex: 1, minWidth: 0, paddingVertical: 3 }}>
            <Text numberOfLines={1} style={{ color: theme.colors.foreground, fontSize: look.text, lineHeight: look.line }}>
              {title}
            </Text>
            {hasDetails && (
              <View style={{ flexDirection: "row", alignItems: "center", gap: 4, minWidth: 0, overflow: "hidden" }}>
                {showBranch && <Icon name="GitBranch" size={look.small} color={muted} />}
                {showBranch && <Text numberOfLines={1} style={[styles.detail, { flexShrink: 1 }]}>{branch}</Text>}
                {showPullRequests && (
                  <PullRequestDetails theme={theme} pr={{ number: 42, state: "open", checks: { state: "passed" } }} />
                )}
                {look.showLabels && (
                  <LabelChip name="UI" color="sky" theme={theme} fontSize={look.small} lineHeight={look.smallLine} />
                )}
              </View>
            )}
          </View>
          <TabDisclosure tabs={{ count: 2, expanded, toggle: () => setExpanded((prev) => !prev) }} name={title} theme={theme} />
          {look.trailing === "diff" ? (
            <Text style={styles.detail}>
              <Text style={{ color: theme.colors.statusSuccess }}>+42</Text>{" "}
              <Text style={{ color: theme.colors.statusDanger }}>−7</Text>
            </Text>
          ) : look.trailing === "timestamp" ? (
            <Text style={styles.detail}>5m</Text>
          ) : null}
        </View>
        {expanded && [t("settings.sampleTest"), t("settings.sampleReview")].map((name, index) => (
          <SubagentLine key={name} row={{ depth: 1, last: index === 1, guides: [] }} indent={look.workspaceIndent - 4}
            compact={compact} theme={theme} title={name} indicator="running" />
        ))}
        <View style={[styles.row, { paddingLeft: look.workspaceIndent }]}>
          {dot("attention")}
          <Text numberOfLines={1} style={styles.workspaceName}>main</Text>
        </View>
        {look.showRelations && (
          <RelationshipRail theme={theme} rails={[{
            parentKey: "preview", parent: first / 2, top: first / 2, bottom, lane: 0, children: [{ key: "main", y: bottom }],
          }]} />
        )}
      </View>
      <View style={gutter}>
        <View style={[styles.row, { paddingLeft: look.projectIndent }]}>
          <Icon name="ChevronRight" size={look.icon - 1} color={muted} />
          <Badged status={folded("needs_input")} theme={theme} reserve={look.showFoldedStatus}>
            {look.showProjectIcons ? <Icon name="Folder" size={look.icon} color={muted} /> : null}
          </Badged>
          <ProjectName name="api-server" host={look.showHostTags ? "Linux" : null} theme={theme} />
          <Text style={styles.detail}>3</Text>
        </View>
        <View style={{ height: look.groupGap }} />
        <View style={styles.header}>
          <Icon name="ChevronRight" size={look.icon - 1} color={muted} />
          <Badged status={folded("running")} theme={theme} reserve={look.showFoldedStatus}>
            {null}
          </Badged>
          <Text style={styles.groupName}>{t("settings.sampleGroup2")}</Text>
          <Text style={styles.detail}>4</Text>
        </View>
      </View>
    </>
  );
}

export function AppearanceSettings({ theme, layout, host }: PluginSurfaceProps) {
  const [tab, setTab] = useState<Tab>("show");
  const [resetting, setResetting] = useState(false);
  const [sample, setSample] = useState<Sample>("project");
  const compact = layout.compact;
  // The preview shows the rows of the sidebar on this device.
  const touch = !canHover(layout);
  const appText = appFontSize(theme);
  const hosts = useHosts();
  const hostName =
    host?.label || (host?.id ? hosts.find((entry) => entry.serverId === host.id)?.label || host.id : null);
  const settings = useSettings(appearanceDocument);
  const saver = useSettingsSaver(settings);
  const t = useT();
  // Shows each change at once and lets a second quick change build on the first one.
  const [pending, setPending] = useState<AppearanceValues | null>(null);
  const revision = settings.status === "ready" ? settings.revision : null;
  useEffect(() => {
    if (!saver.busy()) setPending(null);
  }, [revision, saver]);

  if (settings.status === "loading") {
    return <Text style={{ color: theme.colors.foregroundMuted }}>{t("settings.loading")}</Text>;
  }
  if (settings.status !== "ready") {
    return (
      <SettingsSection title={t("plugin.settingsTitle")}>
        <SettingsCard>
          <SettingsAction
            label={t("settings.readFailed")}
            hint={settings.error}
            actionLabel={t("settings.resetDefaults")}
            onPress={() => void settings.reset()}
          />
        </SettingsCard>
      </SettingsSection>
    );
  }

  const values = pending ?? settings.values;
  const workspaceLimits = WORKSPACE_LIMIT_CHOICES.some((choice) => choice === values.workspaceLimit)
    ? WORKSPACE_LIMIT_CHOICES
    : [values.workspaceLimit, ...WORKSPACE_LIMIT_CHOICES];
  const update = (patch: Partial<AppearanceValues>) => {
    const next = { ...values, ...patch };
    const shown = (Object.keys(patch) as (keyof AppearanceValues)[]).map((key) => SAMPLE_OF[key]).find(Boolean);
    if (shown) setSample(shown);
    setPending(next);
    void saver.save(next).then((saved) => {
      if (!saved) setPending(null);
    });
  };

  const control = { theme, touch };

  return (
    <View style={{ gap: 24 }}>
      <SettingsTabs theme={theme} tab={tab} select={setTab} compact={compact} />
      <View style={compact ? { gap: 16 } : { flexDirection: "row", flexWrap: "wrap", gap: 24 }}>
        <View style={compact ? undefined : { flexBasis: 272, flexGrow: 1, flexShrink: 1, minWidth: 0 }}>
          <SettingsSection title={t("settings.preview")}>
            <Preview sample={sample} select={setSample} values={values} theme={theme} compact={compact} touch={touch} />
          </SettingsSection>
        </View>
        <View style={[{ gap: 20 }, !compact && { flexBasis: 430, flexGrow: 3, flexShrink: 1, minWidth: 0 }]}>
          {tab === "show" && (
            <>
              <SettingsSection title={t("settings.workspaceRows")}>
                <SettingsCard>
                  <Choices
                    {...control}
                    label={t("settings.workspaceTitle")}
                    hint={values.workspaceTitle === "branch" ? t("settings.workspaceTitleHint") : undefined}
                    value={values.workspaceTitle}
                    options={WORKSPACE_TITLES.map((title) => ({ value: title, label: t(`settings.workspaceTitles.${title}`) }))}
                    onChange={(workspaceTitle) => update({ workspaceTitle })}
                  />
                  <Choices
                    {...control}
                    label={t("settings.rowTrailing")}
                    value={values.rowTrailing ?? (values.showDiffStats ? "diff" : "none")}
                    options={ROW_TRAILINGS.map((trailing) => ({ value: trailing, label: t(`settings.rowTrailings.${trailing}`) }))}
                    onChange={(rowTrailing) => update({ rowTrailing })}
                  />
                  <SettingsSwitch
                    label={t("settings.statusDots")}
                    value={values.showStatusDots}
                    onValueChange={(showStatusDots) => update({ showStatusDots })}
                  />
                  <SettingsSwitch
                    label={t("display.branch")}
                    hint={values.workspaceTitle === "branch" ? t("settings.showBranchHint") : undefined}
                    value={values.showBranch}
                    onValueChange={(showBranch) => update({ showBranch })}
                  />
                  <SettingsSwitch
                    label={t("display.pullRequests")}
                    value={values.showPullRequests}
                    onValueChange={(showPullRequests) => update({ showPullRequests })}
                  />
                  <SettingsSwitch
                    label={t("display.labels")}
                    value={values.showLabels}
                    onValueChange={(showLabels) => update({ showLabels })}
                  />
                  <SettingsSwitch
                    label={t("settings.relations")}
                    hint={t("settings.relationsHint")}
                    value={values.showRelations}
                    onValueChange={(showRelations) => update({ showRelations })}
                  />
                </SettingsCard>
              </SettingsSection>
              <SettingsSection title={t("settings.projectRows")}>
                <SettingsCard>
                  <SettingsSwitch
                    label={t("settings.projectIcons")}
                    value={values.showProjectIcons}
                    onValueChange={(showProjectIcons) => update({ showProjectIcons })}
                  />
                  <SettingsSwitch
                    label={t("settings.hostTags")}
                    hint={t("settings.hostTagsHint")}
                    value={values.showHostTags}
                    onValueChange={(showHostTags) => update({ showHostTags })}
                  />
                  <SettingsSwitch
                    label={t("settings.foldedStatus")}
                    hint={t("settings.foldedStatusHint")}
                    value={values.showFoldedStatus}
                    onValueChange={(showFoldedStatus) => update({ showFoldedStatus })}
                  />
                </SettingsCard>
              </SettingsSection>
              <SettingsSection title={t("settings.views")}>
                <SettingsCard>
                  <SettingsSwitch
                    label={t("relation.relationships")}
                    hint={t("settings.relationViewHint")}
                    value={values.showRelationView}
                    onValueChange={(showRelationView) => update({ showRelationView })}
                  />
                  <SettingsSwitch
                    label={t("relation.statuses")}
                    hint={t("settings.statusViewHint")}
                    value={values.showStatusView}
                    onValueChange={(showStatusView) => update({ showStatusView })}
                  />
                </SettingsCard>
              </SettingsSection>
            </>
          )}
          {tab === "colors" && (
            <>
              <SettingsSection title={t("settings.colors")}>
                <ColorRows theme={theme} values={values} onChange={update} />
              </SettingsSection>
              <IndicatorPicker theme={theme} values={values} onChange={(runningIndicator) => update({ runningIndicator })} />
            </>
          )}
          {tab === "sizes" && (
            <>
              <SettingsSection title={t("settings.text")}>
                <SettingsCard>
                  <SettingsSelect
                    label={t("settings.textSize")}
                    value={values.appTextSize && appText ? "app" : String(values.textSize)}
                    options={[
                      ...(appText ? [{ value: "app", label: t("settings.textSizeApp", { size: appText.base }) }] : []),
                      ...TEXT_SIZES.map((size) => ({
                        value: String(size),
                        label:
                          size === 12
                            ? t("settings.textSizeDefault", { size })
                            : t("settings.textSizeOption", { size }),
                      })),
                    ]}
                    onValueChange={(value) =>
                      update(value === "app" ? { appTextSize: true } : { appTextSize: false, textSize: Number(value) })
                    }
                  />
                  {values.showStatusView && (
                    <Choices
                      {...control}
                      label={t("settings.statusTitleSize")}
                      value={values.statusTitleSize}
                      options={STATUS_TITLE_SIZES.map((size) => ({ value: size, label: t(`settings.statusTitleSizes.${size}`) }))}
                      onChange={(statusTitleSize) => update({ statusTitleSize })}
                    />
                  )}
                  <SettingsSwitch
                    label={t("settings.boldGroupNames")}
                    value={values.boldGroupNames}
                    onValueChange={(boldGroupNames) => update({ boldGroupNames })}
                  />
                </SettingsCard>
              </SettingsSection>
              <SettingsSection title={t("settings.spacing")}>
                <SettingsCard>
                  <Choices
                    {...control}
                    label={t("settings.density")}
                    value={values.density}
                    options={DENSITIES.map((density) => ({ value: density, label: t(`settings.densities.${density}`) }))}
                    onChange={(density) => update({ density })}
                  />
                  <Choices
                    {...control}
                    label={t("settings.groupSpacing")}
                    value={values.groupSpacing}
                    options={GROUP_SPACINGS.map((spacing) => ({ value: spacing, label: t(`settings.groupSpacings.${spacing}`) }))}
                    onChange={(groupSpacing) => update({ groupSpacing })}
                  />
                  <Choices
                    {...control}
                    label={t("settings.indent")}
                    value={values.indent}
                    options={INDENTS.map((indent) => ({ value: indent, label: t(`settings.indents.${indent}`) }))}
                    onChange={(indent) => update({ indent })}
                  />
                  <Choices
                    {...control}
                    label={t("settings.lineWidth")}
                    value={String(values.relationWidth)}
                    options={RELATION_WIDTHS.map((width) => ({
                      value: String(width),
                      label: t("settings.linePixels", { width }),
                      mark: <View style={{ width: 26, height: width, borderRadius: 2, backgroundColor: theme.colors.foreground }} />,
                    }))}
                    onChange={(value) => update({ relationWidth: RELATION_WIDTHS.find((width) => String(width) === value) })}
                  />
                </SettingsCard>
              </SettingsSection>
            </>
          )}
          {tab === "list" && (
            <>
              <SettingsSection title={t("settings.list")}>
                <SettingsCard>
                  <SettingsSelect
                    label={t("settings.workspaceSort")}
                    value={values.workspaceSort}
                    options={WORKSPACE_SORTS.map((sort) => ({ value: sort, label: t(`settings.workspaceSorts.${sort}`) }))}
                    onValueChange={(workspaceSort) => update({ workspaceSort })}
                  />
                  <SettingsSelect
                    label={t("settings.workspaceLimit")}
                    hint={values.workspaceLimit === "auto" ? t("settings.workspaceLimitHint", { count: PASEO_WORKSPACE_LIMIT })
                      : values.workspaceLimit === "all" ? undefined : t("settings.workspaceLimitFixedHint")}
                    value={values.workspaceLimit}
                    options={workspaceLimits.map((value) => ({
                      value,
                      label: value === "auto" ? t("settings.workspaceLimitAuto")
                        : value === "all" ? t("settings.workspaceLimitAll") : value,
                    }))}
                    onValueChange={(workspaceLimit) => update({ workspaceLimit })}
                  />
                  <SettingsSwitch
                    label={t("settings.pinnedSection")}
                    value={values.showPinned}
                    onValueChange={(showPinned) => update({ showPinned })}
                  />
                  <SettingsSwitch
                    label={t("settings.backgroundWorkspaces")}
                    hint={t("settings.backgroundWorkspacesHint")}
                    value={values.showBackground}
                    onValueChange={(showBackground) => update({ showBackground })}
                  />
                </SettingsCard>
              </SettingsSection>
              <SettingsSection title={t("settings.subagents")}>
                <SettingsCard>
                  <Choices
                    {...control}
                    label={t("settings.subagentPlace")}
                    hint={t("settings.subagentPlaceHint")}
                    value={values.openSubagentsInSidePanel ? "panel" : "tab"}
                    options={(["panel", "tab"] as const).map((place) => ({ value: place, label: t(`settings.subagentPlaces.${place}`) }))}
                    onChange={(place) => update({ openSubagentsInSidePanel: place === "panel" })}
                  />
                </SettingsCard>
              </SettingsSection>
            </>
          )}
        </View>
      </View>
      <SettingsSection title={t("settings.general")}>
        <SettingsCard>
          <SettingsSelect
            label={t("settings.language")}
            value={values.language}
            options={LANGUAGES.map((language) => ({
              value: language,
              label: language === "auto" ? t("settings.languageAuto") : LANGUAGE_NAMES[language],
            }))}
            onValueChange={(language) => update({ language })}
          />
          <SettingsAction
            label={t("settings.resetLabel")}
            actionLabel={t("settings.resetAction")}
            onPress={() => setResetting(true)}
          />
        </SettingsCard>
        {hosts.length > 1 && hostName ? (
          <Text style={{ color: theme.colors.foregroundMuted, fontSize: 13, lineHeight: 19 }}>
            {t("settings.groupsHostHint", { host: hostName })}
          </Text>
        ) : null}
      </SettingsSection>
      {resetting ? (
        <ResetAppearanceDialog
          theme={theme}
          onClose={() => setResetting(false)}
          onConfirm={() => {
            setResetting(false);
            // Keep the chosen language; reset only covers the look.
            update({ ...DEFAULT_APPEARANCE, language: values.language });
          }}
        />
      ) : null}
    </View>
  );
}
