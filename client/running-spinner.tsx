import { Icon } from "@getpaseo/plugin/client/ui";
import { useEffect, useLayoutEffect, useRef, useSyncExternalStore, type ReactNode } from "react";
import { AccessibilityInfo, Animated, Easing, Platform, View, type ViewStyle } from "react-native";
import type { RunningIndicator } from "../shared/settings";
import { PETS, STRIDE, type Pet } from "./running-pets";
import { animateOnWeb } from "./web";

// A bright head and a fading, tapered tail. The gap keeps the direction legible at 10px.
const ORBIT = {
  svg: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round">
    <circle cx="12" cy="12" r="9" stroke-width="2" opacity=".15"/>
    <path d="M19.79 16.5 A9 9 0 0 1 7.5 19.79" stroke-width="2.4" opacity=".32"/>
    <path d="M7.5 19.79 A9 9 0 0 1 3.31 9.67" stroke-width="2.8" opacity=".6"/>
    <path d="M3.31 9.67 A9 9 0 0 1 12 3" stroke-width="3.2"/>
    <circle cx="12" cy="3" r="2.8" stroke="none" fill="currentColor"/>
  </svg>`,
};

export function isPet(kind: RunningIndicator): kind is Pet {
  return kind === "cat" || kind === "dog" || kind === "rabbit";
}

const durationOf = (kind: RunningIndicator) => ({
  spinner: 900, rocket: 1200, cat: 560, dog: 480, rabbit: 640,
})[kind];

type Frame = [offset: number, x: number, y: number, degrees: number];

function frames(kind: RunningIndicator, size: number): Frame[] {
  if (kind === "spinner") return [[0, 0, 0, 0], [1, 0, 0, 360]];
  if (kind === "rocket") {
    const step = size < 12 ? 0.5 : size / 12;
    return [
      [0, 0, 0, 0], [0.13, -step, step, -6], [0.2, -0.7 * step, 0.7 * step, 3],
      [0.39, 2 * step, -2 * step, -5], [0.53, 2.3 * step, -2.3 * step, 2],
      [0.68, 1.6 * step, -1.6 * step, 4], [1, 0, 0, 0],
    ];
  }
  // Hold each cell until the next step. The native driver only interpolates
  // linearly, so put the two sides of each cut less than a microsecond apart.
  const result: Frame[] = [];
  STRIDE.forEach(([column, row], index) => {
    const x = -column * size;
    const y = -row * size;
    result.push([index / STRIDE.length, x, y, 0]);
    if (Platform.OS !== "web") result.push([(index + 1) / STRIDE.length - 0.000001, x, y, 0]);
  });
  result.push([1, 0, 0, 0]);
  return result;
}

// Every native row with the same period shares a single clock, even across different icons.
const clocks = new Map<number, { progress: Animated.Value; users: number; loop: Animated.CompositeAnimation | null }>();
function clockOf(duration: number) {
  let clock = clocks.get(duration);
  if (!clock) {
    clock = { progress: new Animated.Value(0), users: 0, loop: null };
    clocks.set(duration, clock);
  }
  return clock;
}

const transforms = new Map<string, ViewStyle>();
function nativeStyle(kind: RunningIndicator, size: number) {
  const key = kind === "spinner" ? kind : `${kind}:${size}`;
  let style = transforms.get(key);
  if (!style) {
    const poses = frames(kind, size);
    const inputRange = poses.map(([offset]) => offset);
    const { progress } = clockOf(durationOf(kind));
    const value = (outputRange: number[] | string[]) => progress.interpolate({ inputRange, outputRange });
    const translate = kind === "spinner" ? [] : [
      { translateX: value(poses.map((pose) => pose[1])) },
      { translateY: value(poses.map((pose) => pose[2])) },
    ];
    const rotation = isPet(kind) ? [] : [{ rotate: value(poses.map((pose) => `${pose[3]}deg`)) }];
    style = { transform: [...translate, ...rotation] } as ViewStyle;
    transforms.set(key, style);
  }
  return style;
}

type MoverProps = { kind: RunningIndicator; size: number; children: ReactNode };

function layerStyle(kind: RunningIndicator, size: number): ViewStyle {
  const side = isPet(kind) ? size * 3 : size;
  return { position: "absolute", left: 0, top: 0, width: side, height: side };
}

function NativeMover({ kind, size, children }: MoverProps) {
  const duration = durationOf(kind);
  useEffect(() => {
    const clock = clockOf(duration);
    clock.users += 1;
    if (clock.users === 1) {
      clock.progress.setValue(0);
      clock.loop = Animated.loop(
        Animated.timing(clock.progress, {
          toValue: 1, duration, easing: Easing.linear, isInteraction: false, useNativeDriver: true,
        }),
      );
      clock.loop.start();
    }
    return () => {
      if (--clock.users === 0) {
        clock.loop?.stop();
        clock.loop = null;
      }
    };
  }, [duration]);
  return <Animated.View style={[layerStyle(kind, size), nativeStyle(kind, size)]}>{children}</Animated.View>;
}

function WebMover({ kind, size, children }: MoverProps) {
  const ref = useRef<View>(null);
  useLayoutEffect(() => {
    const keyframes = frames(kind, size).map(([offset, x, y, angle]) => ({
      offset,
      transform: kind === "spinner" ? `rotate(${angle}deg)`
        : kind === "rocket" ? `translate(${x}px, ${y}px) rotate(${angle}deg)`
        : `translate(${x}px, ${y}px)`,
      ...(isPet(kind) ? { easing: "steps(1, end)" } : {}),
    }));
    return animateOnWeb(ref.current, keyframes, durationOf(kind));
  }, [kind, size]);
  return <View ref={ref} style={layerStyle(kind, size)}>{children}</View>;
}

const Mover = Platform.OS === "web" ? WebMover : NativeMover;

// One system preference listener for the sidebar, regardless of how many rows are running.
let reduced = false;
const listeners = new Set<() => void>();
let subscription: { remove(): void } | undefined;
function subscribeMotion(listener: () => void) {
  listeners.add(listener);
  if (listeners.size === 1 && AccessibilityInfo?.isReduceMotionEnabled) {
    const change = (value: boolean) => {
      reduced = value;
      for (const notify of listeners) notify();
    };
    const current = AccessibilityInfo.addEventListener("reduceMotionChanged", change);
    subscription = current;
    void AccessibilityInfo.isReduceMotionEnabled().then((value) => {
      if (current === subscription) change(value);
    }).catch(() => {});
  }
  return () => {
    listeners.delete(listener);
    if (!listeners.size) {
      subscription?.remove();
      subscription = undefined;
    }
  };
}
const motionReduced = () => reduced;

export function RunningSpinner({
  color, size, kind = "spinner", animate = true,
}: {
  color: string;
  size: number;
  kind?: RunningIndicator;
  animate?: boolean;
}) {
  const still = useSyncExternalStore(subscribeMotion, motionReduced);
  if (isPet(kind)) {
    // Use the existing row gutters for the silhouette without moving the title.
    const side = size === 10 ? 14 : size === 12 ? 22 : 40;
    const sheet = <Icon icon={PETS[kind]} size={side * 3} color={color} />;
    return (
      <View accessible={false} pointerEvents="none" style={{ width: side, height: side, overflow: "hidden", flexShrink: 0 }}>
        {animate && !still ? <Mover kind={kind} size={side}>{sheet}</Mover> : (
          <View style={{ position: "absolute", left: -side, top: -side }}>{sheet}</View>
        )}
      </View>
    );
  }
  const icon = kind === "spinner"
    ? <Icon icon={ORBIT} size={size} color={color} />
    : <Icon name="Rocket" size={size} color={color} />;
  return (
    <View accessible={false} pointerEvents="none" style={{ width: size, height: size }}>
      {animate && !still ? <Mover kind={kind} size={size}>{icon}</Mover> : icon}
    </View>
  );
}
