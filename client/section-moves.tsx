import { Component, createContext, createRef, useCallback, useContext, type ReactNode } from "react";
import { View } from "react-native";
import { movedKeys } from "./model";
import { focusedRowOnWeb, focusRowOnWeb, slideOnWeb, topOnWeb } from "./web";

const Rows = createContext<Map<string, View>>(new Map());

/** A workspace's row in By project or By status. `id` is its ref key. */
export function MovingRow({ id, children }: { id: string; children: ReactNode }) {
  const rows = useContext(Rows);
  const ref = useCallback((node: View | null) => void (node ? rows.set(id, node) : rows.delete(id)), [id, rows]);
  return <View ref={ref}>{children}</View>;
}

interface SectionMovesProps {
  /** Workspace ref key -> the section of By status it is in. Empty in By project. */
  places: ReadonlyMap<string, string>;
  /** The workspaces of each project's list, from top to bottom. */
  lists: ReadonlyMap<string, readonly { readonly key: string }[]>;
  /** The workspace the user just dropped: it is already where the pointer is. */
  dropped: { current: string | null };
  /** The system asks for less motion. */
  still: boolean;
  /** Behind a row while it passes over others. */
  ground: string;
  children: ReactNode;
}

/** What a change of sections takes away with the old rows. */
interface Before {
  tops: ReadonlyMap<string, number>;
  /** The ones that pass over other rows. The rest only make room. */
  over: ReadonlySet<string>;
  focus?: { workspace: string; row: number };
}

/**
 * Slides the row of a workspace to its new section when its status changes, and keeps the keyboard on
 * it. The other rows take their places at once. When the order inside a project's list changes, all
 * rows between the old and the new place slide. A class, because the row is drawn anew in the other
 * section: only `getSnapshotBeforeUpdate` can still see where it was. In the phone apps rows change
 * place without moving, as they cannot be measured at that moment.
 */
export class SectionMoves extends Component<SectionMovesProps> {
  private readonly rows = new Map<string, View>();
  private readonly list = createRef<View>();

  getSnapshotBeforeUpdate({ places, lists }: SectionMovesProps): Before {
    const tops = new Map<string, number>();
    const over = new Set<string>();
    let focus: Before["focus"];
    if (lists !== this.props.lists && !this.props.still) this.reordered(lists, tops, over);
    if (places === this.props.places) return { tops, over };
    for (const [workspace, section] of this.props.places) {
      const before = places.get(workspace);
      if (before === undefined || before === section) continue;
      const view = this.rows.get(workspace);
      const row = focusedRowOnWeb(view);
      if (row !== null) focus = { workspace, row };
      const top = this.props.still ? null : topOnWeb(view);
      if (top !== null) tops.set(workspace, top);
      over.add(workspace);
    }
    return { tops, over, focus };
  }

  private reordered(before: SectionMovesProps["lists"], tops: Map<string, number>, over: Set<string>) {
    for (const [list, rows] of this.props.lists) {
      const old = before.get(list);
      if (!old || old === rows) continue;
      const keys = old.map((row) => row.key);
      const moved = movedKeys(keys, rows.map((row) => row.key));
      if (!moved.size) continue;
      const { dropped } = this.props;
      for (const key of keys) {
        const top = key === dropped.current ? null : topOnWeb(this.rows.get(key));
        if (top !== null) tops.set(key, top);
      }
      for (const key of moved) over.add(key);
      dropped.current = null;
    }
  }

  componentDidUpdate(_props: SectionMovesProps, _state: unknown, { tops, over, focus }: Before) {
    for (const [key, top] of tops) {
      slideOnWeb(this.rows.get(key), this.list.current, top, over.has(key) ? this.props.ground : null);
    }
    if (focus) focusRowOnWeb(this.rows.get(focus.workspace), focus.row);
  }

  render() {
    return (
      <Rows.Provider value={this.rows}>
        <View ref={this.list}>{this.props.children}</View>
      </Rows.Provider>
    );
  }
}
