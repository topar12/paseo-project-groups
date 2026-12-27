import type { PluginSidebarViewProps } from "@getpaseo/plugin/client";
import { Pressable, Text } from "react-native";
import { buttonFill, textOn } from "./colors";
import { DIALOG } from "./look";

type Theme = PluginSidebarViewProps["theme"];

/** A button in a dialog, shaped like the app's own. `quiet` is text alone. */
export function DialogButton({
  label,
  theme,
  onPress,
  kind = "plain",
  disabled = false,
}: {
  label: string;
  theme: Theme;
  onPress: () => void;
  kind?: "plain" | "danger" | "primary" | "quiet";
  disabled?: boolean;
}) {
  const { accent, accentForeground, foreground, foregroundMuted, statusDanger } = theme.colors;
  const { background, color } = {
    plain: { background: buttonFill(theme), color: foreground },
    danger: { background: statusDanger, color: textOn(theme, statusDanger) },
    primary: { background: accent, color: accentForeground },
    quiet: { background: "transparent", color: foregroundMuted },
  }[kind];
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => ({
        paddingHorizontal: 16,
        paddingVertical: DIALOG.buttonPadding,
        borderRadius: 999,
        backgroundColor: background,
        opacity: disabled ? 0.6 : pressed ? 0.85 : 1,
      })}
    >
      <Text style={{ color, fontSize: 13, fontWeight: "500" }}>{label}</Text>
    </Pressable>
  );
}
