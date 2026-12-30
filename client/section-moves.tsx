import { Component, createContext, createRef, useCallback, useContext, type ReactNode } from "react";
import { View } from "react-native";
import { focusedRowOnWeb, focusRowOnWeb, slideOnWeb, topOnWeb } from "./web";

const Rows = createContext<Map<string, View>>(new Map());

/** A workspace's row in By status. `id` is its ref key. */
export function MovingRow({ id, children }: { id: string; children: ReactNode }) {
  const rows = useContext(Rows);
  const ref = useCallback((node: View | null) => void (node ? rows.set(id, node) : rows.delete(id)), [id, rows]);
  return <View ref={ref}>{children}</View>;
}

interface SectionMovesProps {
  /** Workspace ref key -> the section it is in. */
  places: ReadonlyMap<string, string>;
  /** The system asks for less motion. */
  still: boolean;
  /** Behind a row while it passes over others. */
  ground: string;
  children: ReactNode;
}

/** What a change of sections takes away with the old rows. */
interface Before {
  tops: ReadonlyMap<string, number>;
  focus?: { workspace: string; row: number };
}

/**
 * Slides the row of a workspace to its new section when its status changes, and keeps the keyboard on
 * it. The other rows take their places at once. A class, because the row is drawn anew in the other
 * section: only `getSnapshotBeforeUpdate` can still see where it was. In the phone apps rows change
 * place without moving, as they cannot be measured at that moment.
 */
export class SectionMoves extends Component<SectionMovesProps> {
  private readonly rows = new Map<string, View>();
  private readonly list = createRef<View>();

  getSnapshotBeforeUpdate({ places }: SectionMovesProps): Before {
    const tops = new Map<string, number>();
    let focus: Before["focus"];
    if (places === this.props.places) return { tops };
    for (const [workspace, section] of this.props.places) {
      const before = places.get(workspace);
      if (before === undefined || before === section) continue;
      const view = this.rows.get(workspace);
      const row = focusedRowOnWeb(view);
      if (row !== null) focus = { workspace, row };
      const top = this.props.still ? null : topOnWeb(view);
      if (top !== null) tops.set(workspace, top);
    }
    return { tops, focus };
  }

  componentDidUpdate(_props: SectionMovesProps, _state: unknown, { tops, focus }: Before) {
    for (const [key, top] of tops) slideOnWeb(this.rows.get(key), this.list.current, top, this.props.ground);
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
