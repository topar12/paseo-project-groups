import { Icon } from "@getpaseo/plugin/client/ui";
import { useLayoutEffect, useState, type ReactNode } from "react";
import { Animated, Pressable, Text, View } from "react-native";
import { openFill, relatedFill } from "./colors";
import { useT } from "./i18n";
import { useLook } from "./look";
import { ClippedRows, FoldAnchor, type RelationshipActions } from "./relationships";
import { useRowStyles } from "./rows";
import { useReducedMotion } from "./running-spinner";
import { sidebarNavProps } from "./web";

export function WorkspaceOverflow({ project, count, expanded, onChange, sidebar, indent, children }: {
  project: string;
  count: number;
  expanded: boolean;
  onChange: (project: string, expanded: boolean) => void;
  sidebar: RelationshipActions;
  indent: number;
  children: () => ReactNode;
}) {
  const { theme } = sidebar.view;
  const styles = useRowStyles(theme);
  const look = useLook();
  const t = useT();
  const reduced = useReducedMotion();
  const [progress] = useState(() => new Animated.Value(expanded ? 1 : 0));
  const [height, setHeight] = useState(0);
  const [motion, setMotion] = useState<"opening" | "closing" | null>(null);
  const open = expanded || motion === "opening";
  const label = open ? t("project.showLess") : t("project.showMore", { count });

  const toggle = () => {
    if (reduced) return onChange(project, !expanded);
    if (!motion) {
      progress.setValue(expanded ? 1 : 0);
      if (!expanded) setHeight(0);
    }
    if (expanded) onChange(project, false);
    setMotion(open ? "closing" : "opening");
  };

  // Until the full list is visible, the button owns the clipped rows' rail endpoints.
  useLayoutEffect(() => {
    if (!motion) return;
    if (expanded) {
      setMotion(null);
      return;
    }
    const finish = () => {
      setMotion(null);
      if (open) onChange(project, true);
    };
    if (reduced || (!open && !height)) {
      finish();
      return;
    }
    if (!height) return;
    const animation = Animated.timing(progress, {
      toValue: open ? 1 : 0, duration: open ? 220 : 170, useNativeDriver: false,
    });
    animation.start(({ finished }) => { if (finished) finish(); });
    return () => animation.stop();
  }, [expanded, height, motion, onChange, open, progress, project, reduced]);

  return (
    <>
      {(expanded || motion) && (
        <Animated.View
          pointerEvents={expanded ? "auto" : "none"}
          accessibilityElementsHidden={!expanded}
          importantForAccessibility={expanded ? "auto" : "no-hide-descendants"}
          aria-hidden={!expanded}
          style={!motion || reduced ? undefined : {
            overflow: "hidden", opacity: progress,
            height: progress.interpolate({ inputRange: [0, 1], outputRange: [0, height] }),
          }}
        >
          <View
            ref={(node) => { if (node && "inert" in node) node.inert = !expanded; }}
            // Phones measure what is inside a height of 0 as 0, so the rows are taken out of the flow
            // while the list moves.
            style={motion ? { position: "absolute", top: 0, left: 0, right: 0 } : undefined}
            onLayout={(event) => setHeight(event.nativeEvent.layout.height)}
          >
            <ClippedRows.Provider value={!expanded}>{children()}</ClippedRows.Provider>
          </View>
        </Animated.View>
      )}
      <FoldAnchor foldKey={`more:${project}`} sidebar={sidebar}>
        {({ highlighted, onHover }) => (
          <Pressable
            {...sidebarNavProps({ pgNav: "" })}
            accessibilityRole="button"
            accessibilityLabel={label}
            accessibilityState={{ expanded: open }}
            aria-expanded={open}
            onHoverIn={() => onHover(true)}
            onHoverOut={() => onHover(false)}
            onPress={toggle}
            style={({ pressed }) => [styles.row, styles.rounded, {
              paddingLeft: indent,
              backgroundColor: pressed ? openFill(theme) : highlighted ? relatedFill(theme) : undefined,
            }]}
          >
            <Icon name={open ? "ChevronUp" : "ChevronDown"} size={look.icon} color={theme.colors.foregroundMuted} />
            <Text selectable={false} numberOfLines={1} style={[styles.detail, { flexShrink: 1 }]}>{label}</Text>
          </Pressable>
        )}
      </FoldAnchor>
    </>
  );
}
