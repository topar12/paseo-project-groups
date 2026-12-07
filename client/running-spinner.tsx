import { Icon } from "@getpaseo/plugin/client/ui";
import { useEffect, useLayoutEffect, useRef, type ReactNode } from "react";
import { Animated, Easing, Platform, View, type ViewStyle } from "react-native";
import type { RunningIndicator } from "../shared/settings";
import { animateOnWeb, type TransformKeyframe } from "./web";

type MotionName = "spin" | "hop" | "wiggle";

/** How an indicator moves: one transform, with its values at evenly spaced points of a loop. */
interface Motion {
  duration: number;
  property: "rotate" | "translateY";
  steps: (size: number) => (string | number)[];
  /** Easing between steps on web. Native loops stay linear, like the spinner always was. */
  easing?: string;
}

const MOTIONS: Record<MotionName, Motion> = {
  spin: { duration: 800, property: "rotate", steps: () => ["0deg", "360deg"] },
  // A hop of about a sixth of the icon: 2px in a 12px row.
  hop: {
    duration: 520,
    property: "translateY",
    steps: (size) => [0, -Math.max(1, Math.round(size / 6)), 0],
    easing: "ease-in-out",
  },
  wiggle: { duration: 360, property: "rotate", steps: () => ["-12deg", "12deg", "-12deg"], easing: "ease-in-out" },
};

/** What each choice draws. The spinner is the ring the sidebar always had. */
const INDICATORS: Record<RunningIndicator, { icon: string | null; motion: MotionName }> = {
  spinner: { icon: null, motion: "spin" },
  cat: { icon: "Cat", motion: "hop" },
  dog: { icon: "Dog", motion: "hop" },
  rabbit: { icon: "Rabbit", motion: "hop" },
  rocket: { icon: "Rocket", motion: "wiggle" },
};

/**
 * One native loop per motion, shared by every indicator that uses it, so a row mounted later moves
 * in step and many running workspaces still cost one animation.
 */
const clocks = new Map<
  MotionName,
  { progress: Animated.Value; users: number; loop: Animated.CompositeAnimation | null }
>();
const interpolations = new Map<string, ReturnType<Animated.Value["interpolate"]>>();

function clockOf(name: MotionName) {
  let clock = clocks.get(name);
  if (!clock) {
    clock = { progress: new Animated.Value(0), users: 0, loop: null };
    clocks.set(name, clock);
  }
  return clock;
}

/** Indicators with the same steps share one interpolation, such as rings of any size. */
function interpolationOf(name: MotionName, size: number) {
  const steps = MOTIONS[name].steps(size);
  const key = `${name}:${steps.join(",")}`;
  let value = interpolations.get(key);
  if (!value) {
    const inputRange = steps.map((_, index) => index / (steps.length - 1));
    value = clockOf(name).progress.interpolate({ inputRange, outputRange: steps as string[] });
    interpolations.set(key, value);
  }
  return value;
}

function NativeMover({ motion, size, style, children }: MoverProps) {
  useEffect(() => {
    const clock = clockOf(motion);
    clock.users += 1;
    if (clock.users === 1) {
      clock.progress.setValue(0);
      clock.loop = Animated.loop(
        Animated.timing(clock.progress, {
          toValue: 1,
          duration: MOTIONS[motion].duration,
          easing: Easing.linear,
          isInteraction: false,
          useNativeDriver: true,
        }),
      );
      clock.loop.start();
    }
    return () => {
      clock.users -= 1;
      if (clock.users === 0) {
        clock.loop?.stop();
        clock.loop = null;
      }
    };
  }, [motion]);
  const value = interpolationOf(motion, size);
  const transform = MOTIONS[motion].property === "rotate" ? { rotate: value } : { translateY: value };
  return <Animated.View style={[style, { transform: [transform] } as ViewStyle]}>{children}</Animated.View>;
}

function WebMover({ motion, size, style, children }: MoverProps) {
  const ref = useRef<View>(null);
  useLayoutEffect(() => {
    const { duration, property, steps, easing } = MOTIONS[motion];
    const keyframes: TransformKeyframe[] = steps(size).map((step) => ({
      transform: `${property}(${typeof step === "number" ? `${step}px` : step})`,
      ...(easing ? { easing } : {}),
    }));
    return animateOnWeb(ref.current, keyframes, duration);
  }, [motion, size]);
  return (
    <View ref={ref} style={style}>
      {children}
    </View>
  );
}

interface MoverProps {
  motion: MotionName;
  size: number;
  style: ViewStyle;
  children?: ReactNode;
}

const Mover = Platform.OS === "web" ? WebMover : NativeMover;

/**
 * The running mark of a workspace row or a folded row's badge: the spinning ring, or an animal or
 * rocket that moves in place, as chosen in the settings.
 */
export function RunningSpinner({
  color,
  size,
  kind = "spinner",
}: {
  color: string;
  size: number;
  kind?: RunningIndicator;
}) {
  const { icon, motion } = INDICATORS[kind] ?? INDICATORS.spinner;
  if (icon) {
    return (
      <View accessible={false} pointerEvents="none" style={{ width: size, height: size }}>
        <Mover motion={motion} size={size} style={{ width: size, height: size }}>
          <Icon name={icon} size={size} color={color} />
        </Mover>
      </View>
    );
  }
  const ring = { width: size, height: size, borderRadius: size / 2, borderWidth: size / 8 };
  return (
    <View accessible={false} pointerEvents="none" style={{ width: size, height: size }}>
      <View style={{ ...ring, position: "absolute", borderColor: color, opacity: 0.2 }} />
      <Mover motion={motion} size={size} style={{ ...ring, borderColor: "transparent", borderTopColor: color }} />
    </View>
  );
}
