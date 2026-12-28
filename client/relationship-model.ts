import type { AgentRef, WorkspaceRef } from "@getpaseo/plugin/client";
import type { SidebarSubagent } from "./provider-subagents";

interface AgentGroup {
  readonly key: string;
  readonly items: readonly AgentRef[];
}

/** Compare two host-scoped workspace refs or keys so same-ID workspaces on different hosts stay distinct. */
export function sameWorkspaceRef(
  left: Pick<WorkspaceRef, "hostId" | "id" | "key"> | string | undefined,
  right: Pick<WorkspaceRef, "hostId" | "id" | "key"> | string | undefined,
): boolean {
  if (!left || !right) return false;
  if (typeof left === "string" || typeof right === "string") return left === right;
  if (left.key && right.key) return left.key === right.key;
  return left.hostId === right.hostId && left.id === right.id;
}

/**
 * Build sidebar agent relationships from host-scoped workspace (`w:<workspaceRef.key>`) and
 * parent (`a:<agentRef.key>`) groups.
 *
 * The project view draws a rail between workspace rows and keeps local children
 * in a separate list under their workspace. The relation view follows the actual
 * agent tree, including parents that are themselves tabs in the same workspace.
 */
export function agentRelationships(
  groups: readonly AgentGroup[],
  mode: "project" | "relation" = "project",
  providerRows: readonly SidebarSubagent[] = [],
) {
  const rawAgents = new Map<string, AgentRef>();
  const workspaces = new Map<string, string>();
  const rawByWorkspace = new Map<string, readonly AgentRef[]>();
  for (const group of groups) {
    if (!group.key.startsWith("w:")) continue;
    const key = group.key.slice(2);
    rawByWorkspace.set(key, group.items);
    for (const agent of group.items) {
      rawAgents.set(agent.key, agent);
      workspaces.set(agent.key, key);
    }
  }

  const rawParents = new Map<string, AgentRef>();
  for (const group of groups) {
    if (!group.key.startsWith("a:")) continue;
    const parent = rawAgents.get(group.key.slice(2));
    if (!parent) continue;
    for (const child of group.items) {
      if (child.key === parent.key || !rawAgents.has(child.key)) continue;
      rawParents.set(child.key, parent);
    }
  }

  // Provider ids are scoped to a real Paseo parent. These local row references
  // never go to useAgent or navigation.openAgent; only their owner can open.
  const providers = new Map<string, SidebarSubagent & { owner: AgentRef }>();
  if (providerRows.length) {
    const parentKey = (host: string, id: string) => JSON.stringify([host, id]);
    const owners = new Map([...rawAgents.values()].map((agent) => [parentKey(agent.hostId, agent.id), agent]));
    const extra = new Map<string, AgentRef[]>();
    const rowKey = (owner: AgentRef, id: string) => `provider:${JSON.stringify([owner.key, id])}`;
    for (const item of providerRows) {
      if (item.status !== "running") continue;
      const owner = owners.get(parentKey(item.hostId, item.parentAgentId));
      if (!owner || owners.has(parentKey(item.hostId, item.id))) continue;
      const key = rowKey(owner, item.id);
      if (providers.has(key)) continue;
      const workspace = workspaces.get(owner.key)!;
      const ref: AgentRef = { kind: "agent", id: item.id, hostId: owner.hostId, key };
      providers.set(key, { ...item, owner });
      rawAgents.set(key, ref);
      workspaces.set(key, workspace);
      const local = extra.get(workspace) ?? [];
      local.push(ref);
      extra.set(workspace, local);
    }
    for (const [workspace, local] of extra) {
      rawByWorkspace.set(workspace, [...rawByWorkspace.get(workspace)!, ...local]);
    }
    for (const [key, { owner, parentSubagentId }] of providers) {
      const parent = parentSubagentId ? rawAgents.get(rowKey(owner, parentSubagentId)) : undefined;
      rawParents.set(key, parent && parent.key !== key ? parent : owner);
    }
  }

  // Keep independent workspace roots and cross-workspace rails. Skip inactive
  // local tabs before building either view, moving any live descendants up.
  const hidden = new Set<string>();
  const idle = groups.find((group) => group.key === "idle")?.items ?? [];
  for (const agent of idle) {
    const parent = rawParents.get(agent.key);
    if (parent && sameWorkspaceRef(workspaces.get(agent.key), workspaces.get(parent.key))) {
      hidden.add(agent.key);
    }
  }
  const aliases = new Map<string, AgentRef>();
  for (const key of hidden) {
    if (aliases.has(key)) continue;
    let current = rawAgents.get(key)!;
    const path = new Set<string>();
    while (hidden.has(current.key) && !path.has(current.key)) {
      path.add(current.key);
      current = aliases.get(current.key) ?? rawParents.get(current.key)!;
    }
    // Do not invent a parent for a cyclic chain.
    if (!path.has(current.key)) {
      for (const tab of path) aliases.set(tab, current);
    }
  }
  for (const key of aliases.keys()) {
    rawAgents.delete(key);
    rawParents.delete(key);
    workspaces.delete(key);
  }
  if (aliases.size) {
    for (const [key, parent] of rawParents) {
      const visible = aliases.get(parent.key);
      if (visible) rawParents.set(key, visible);
    }
  }

  // Only collapse same-workspace ancestry for the project rail, never in the full tree.
  const tabs = new Set<string>();
  const rootOf = new Map<string, AgentRef>();
  const resolveWorkspaceRoot = (startKey: string): AgentRef => {
    const cached = rootOf.get(startKey);
    if (cached) return cached;
    const ws = workspaces.get(startKey);
    const visited = new Set<string>([startKey]);
    let curKey = startKey;
    let cyclic = false;
    while (true) {
      const parent = rawParents.get(curKey);
      if (!parent || !sameWorkspaceRef(ws, workspaces.get(parent.key))) break;
      if (visited.has(parent.key)) {
        cyclic = true;
        break;
      }
      visited.add(parent.key);
      curKey = parent.key;
    }
    const root = rawAgents.get(cyclic ? startKey : curKey)!;
    rootOf.set(startKey, root);
    if (!cyclic && root.key !== startKey) tabs.add(startKey);
    return root;
  };
  for (const [agentKey, agent] of rawAgents) {
    if (mode === "relation") rootOf.set(agentKey, agent);
    else resolveWorkspaceRoot(agentKey);
  }

  // A finished tab may still be open. Keep its workspace highlight.
  for (const [key, parent] of aliases) rootOf.set(key, rootOf.get(parent.key) ?? parent);

  const agents = new Map<string, AgentRef>();
  const byWorkspace = new Map<string, readonly AgentRef[]>();
  for (const [workspaceKey, items] of rawByWorkspace) {
    const roots = items.filter((agent) => !tabs.has(agent.key) && !aliases.has(agent.key));
    if (roots.length) byWorkspace.set(workspaceKey, roots);
    for (const agent of roots) {
      agents.set(agent.key, agent);
    }
  }

  const tabParents = new Map<string, AgentRef>();
  const tabChildren = new Map<string, AgentRef[]>();
  const parents = new Map<string, AgentRef>();
  const children = new Map<string, AgentRef[]>();
  for (const [childKey, rawParent] of rawParents) {
    if (tabs.has(childKey)) {
      tabParents.set(childKey, rawParent);
      const siblings = tabChildren.get(rawParent.key) ?? [];
      siblings.push(rawAgents.get(childKey)!);
      tabChildren.set(rawParent.key, siblings);
      continue;
    }
    const child = agents.get(childKey);
    if (!child) continue;
    // In the project view a child of a tab joins the workspace rail.
    const parent = rootOf.get(rawParent.key) ?? rawParent;
    if (parent.key === childKey || !agents.has(parent.key)) continue;
    parents.set(childKey, parent);
    const siblings = children.get(parent.key);
    if (siblings) siblings.push(child);
    else children.set(parent.key, [child]);
  }

  // Several agents that other workspaces started in one workspace would all hide behind its row
  // in the project view. List the running ones under it, like local tabs. A workspace with one
  // agent keeps its single row, which already stands for that agent.
  const listedRoots = new Set<string>();
  if (mode === "project") {
    const finished = new Set(idle.map((agent) => agent.key));
    for (const roots of byWorkspace.values()) {
      if (roots.length < 2) continue;
      for (const root of roots) {
        if (parents.has(root.key) && !finished.has(root.key)) listedRoots.add(root.key);
      }
    }
  }

  const tabRows = new Map<string, RelationshipRow[]>();
  if (tabs.size || listedRoots.size) {
    for (const [key, roots] of byWorkspace) {
      const first = roots.flatMap((root) => (listedRoots.has(root.key) ? [root] : tabChildren.get(root.key) ?? []));
      if (first.length) tabRows.set(key, flattenRows(first, tabChildren, 1));
    }
  }
  return {
    agents, workspaces, byWorkspace, parents, children, rootOf, tabRows, tabParents, tabChildren, listedRoots, providers,
  };
}

export type AgentRelationships = ReturnType<typeof agentRelationships>;

export interface RelationshipFamily {
  readonly parent: AgentRef;
  readonly children: readonly AgentRef[];
}

/** All visible cross-workspace parent-child families in deterministic order. */
export function relationshipFamilies(relationships: AgentRelationships): RelationshipFamily[] {
  const families: RelationshipFamily[] = [];
  for (const [parentKey, children] of relationships.children) {
    if (!children.length) continue;
    const parent = relationships.agents.get(parentKey);
    if (parent) families.push({ parent, children });
  }
  return families;
}

/**
 * The families whose lines show while some rows are folded. `rowOf` names the row that shows an
 * agent: its own key, the key of the folded row that hides it, or undefined when it is not listed.
 * Children on one folded row share one line, and a child on its parent's row gets none.
 * `foldedAgents` lists the agents that each folded row stands in for, and `foldedFamilies` the
 * families whose lines end there. An agent can be in two families, so neither follows from the other.
 */
export function foldFamilies(
  families: readonly RelationshipFamily[],
  rowOf: (agentKey: string) => string | undefined,
) {
  const foldedAgents = new Map<string, string[]>();
  const foldedFamilies = new Map<string, RelationshipFamily[]>();
  const shown: RelationshipFamily[] = [];
  for (const family of families) {
    const { parent, children } = family;
    const parentRow = rowOf(parent.key);
    if (parentRow === undefined) continue;
    const ends = new Map([[parentRow, parent]]);
    for (const child of children) {
      const row = rowOf(child.key);
      if (row !== undefined && !ends.has(row)) ends.set(row, child);
    }
    if (ends.size === 1) continue;
    shown.push({ parent, children: [...ends.values()].slice(1) });
    for (const [row, { key }] of ends) {
      if (row === key) continue;
      foldedFamilies.set(row, [...(foldedFamilies.get(row) ?? []), family]);
      const agents = foldedAgents.get(row);
      if (!agents) foldedAgents.set(row, [key]);
      else if (!agents.includes(key)) agents.push(key);
    }
  }
  return { families: shown, foldedAgents, foldedFamilies };
}

/** Show the selected agent's parent and siblings, or its own children if it is a root. */
export function activeFamily(relationships: AgentRelationships, key: string | null): RelationshipFamily | null {
  if (!key) return null;
  const resolvedKey = relationships.rootOf.get(key)?.key ?? key;
  if (!relationships.agents.has(resolvedKey)) return null;
  const parent = relationships.parents.get(resolvedKey) ?? relationships.agents.get(resolvedKey);
  const children = parent && relationships.children.get(parent.key);
  return parent && children?.length ? { parent, children } : null;
}

/** Maximum ancestor guide slots actually rendered by `TreeGuides` (4 indent levels -> 3 guides). */
const MAX_GUIDE_LEVELS = 3;
const EMPTY_GUIDES: readonly boolean[] = [];

export interface RelationshipRow {
  readonly agent: AgentRef;
  readonly depth: number;
  readonly last: boolean;
  /** Up to `MAX_GUIDE_LEVELS` ancestor guide flags needed by `TreeGuides`. */
  readonly guides: readonly boolean[];
}

/**
 * Flatten the tree for rendering with an explicit iterative stack, surviving stale/cyclic links
 * and arbitrarily deep chains without stack overflow or quadratic guide array copying. `compare`
 * orders the roots and each family's children alike; without it, the model's order is kept.
 */
export function relationshipRows(
  relationships: AgentRelationships,
  compare?: (left: AgentRef, right: AgentRef) => number,
): RelationshipRow[] {
  const all = [...relationships.agents.values()];
  const roots = all.filter((agent) => !relationships.parents.has(agent.key));
  return flattenRows(roots, relationships.children, 0, compare, all);
}

function flattenRows(
  roots: readonly AgentRef[],
  childrenByParent: ReadonlyMap<string, readonly AgentRef[]>,
  depth: 0 | 1,
  compare?: (left: AgentRef, right: AgentRef) => number,
  fallback: readonly AgentRef[] = [],
): RelationshipRow[] {
  const sorted = (agents: readonly AgentRef[]) => (compare ? [...agents].sort(compare) : agents);
  const rows: RelationshipRow[] = [];
  const seen = new Set<string>();

  const visitAll = (starts: readonly AgentRef[]) => {
    for (const [index, start] of starts.entries()) {
      if (seen.has(start.key)) continue;
      const stack: RelationshipRow[] = [{
        agent: start, depth, last: depth === 0 || index === starts.length - 1, guides: EMPTY_GUIDES,
      }];
      while (stack.length > 0) {
        const frame = stack.pop()!;
        if (seen.has(frame.agent.key)) continue;
        seen.add(frame.agent.key);
        rows.push(frame);
        const rawChildren = childrenByParent.get(frame.agent.key);
        if (!rawChildren?.length) continue;
        const children = sorted(rawChildren);
        const nextGuides =
          frame.depth === 0 || frame.guides.length >= MAX_GUIDE_LEVELS
            ? frame.guides
            : [...frame.guides, !frame.last];
        for (let index = children.length - 1; index >= 0; index--) {
          const child = children[index]!;
          if (seen.has(child.key)) continue;
          stack.push({
            agent: child,
            depth: frame.depth + 1,
            last: index === children.length - 1,
            guides: nextGuides,
          });
        }
      }
    }
  };

  visitAll(sorted(roots));
  // Stale or inconsistent parent links must not hide an agent or loop forever.
  visitAll(fallback);
  return rows;
}
