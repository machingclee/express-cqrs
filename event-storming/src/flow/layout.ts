import { MarkerType, Position, type Edge, type Node } from "@xyflow/react";
import { laneOffsets, type EdgeSpan } from "./edgeLanes";
import { policyFlows, policyHandles, policyRouting, type PolicyFlowView } from "./policy";
import { flattenSchema } from "./schema";
import {
  ACTOR_EDGE_COLOR,
  ACTOR_NODE_WIDTH_PX,
  ACTOR_STYLE,
  ACTOR_X,
  COMMAND_BLOCK_GAP,
  COMMAND_STYLE,
  COMMAND_X,
  CONTEXT_GAP,
  EVENT_STACK_GAP,
  EVENT_STYLE,
  EVENT_X,
  FLOW_EDGE_COLOR,
  GROUP_PADDING,
  GROUP_TOP_PADDING,
  NODE_WIDTH_PX,
  POLICY_EDGE_COLOR,
  POLICY_NODE_WIDTH,
  POLICY_X,
  RESULT_STYLE,
  SUB_CONTEXT_GAP,
  VERTICAL_SPACING,
} from "./theme";
import type {
  CommandModel,
  ContextModel,
  DtoMap,
  EventModel,
  FieldMap,
  FlowGraph,
  PolicyModel,
  QueryModel,
} from "./types";

/**
 * Geometry and node styling of `echarge-event-storming-component`, applied to
 * this backend's graph.
 *
 * Dotted bounded context names such as `"A.B"` form a hierarchy: container `A`
 * encloses sub-context `B` via React Flow `parentId`, with `extent: "parent"`,
 * relative coordinates, and ascending `depth` z-index ordering. Groups are
 * emitted parent-before-child so React Flow resolves coordinates cleanly, and
 * dragging any node inside `B` cascades resize upward to keep `B` and `A`
 * enclosing their contents.
 */

export type LayoutTab = "commands" | "queries";

export interface LabelNodeData extends Record<string, unknown> {
  label: string;
  /** Set for ~1.5s after a double-click copied the label; the card shows "✓ Copied". */
  copied?: boolean;
  /** Active search query whose tokens should be highlighted inside this card. */
  highlightQuery?: string;
  summary?: string;
  httpMethod?: string;
  path?: string;
  /** `"person"` draws the actor glyph and left-aligns the label. */
  icon?: string;
  payload?: FieldMap;
  dtos?: DtoMap;
  schemaExpanded?: boolean;
  onToggleSchema?: (nodeId: string) => void;
}

export interface PolicyNodeData extends Record<string, unknown> {
  label: string;
  /** Set for ~1.5s after a double-click copied the label; the card shows "✓ Copied". */
  copied?: boolean;
  /** Active search query whose tokens should be highlighted inside this card. */
  highlightQuery?: string;
  flows: PolicyFlowView[];
}

export interface GroupNodeData extends Record<string, unknown> {
  label: string;
  fullName: string;
  depth: number;
  minTopPadding?: number;
  /** Active search query whose tokens should be highlighted inside this badge. */
  highlightQuery?: string;
}

export interface LayoutOptions {
  tab: LayoutTab;
  /** Draw an edge from every event to a policy that listens to `DomainEvent`. */
  showWildcard: boolean;
  expandedSchemas: Set<string>;
  onToggleSchema: (nodeId: string) => void;
}

export interface LayoutResult {
  nodes: Node[];
  edges: Edge[];
  width: number;
  height: number;
  stats: {
    commands: number;
    events: number;
    externalEvents: number;
    policies: number;
    queries: number;
    contexts: number;
  };
}

export const nodeId = {
  /** Actors are per bounded context, so the same principal can appear twice. */
  actor: (context: string, name: string) => `actor:${context}::${name}`,
  command: (name: string) => `command:${name}`,
  event: (name: string) => `event:${name}`,
  policy: (name: string) => `policy:${name}`,
  query: (name: string) => `query:${name}`,
  result: (name: string) => `result:${name}`,
  group: (name: string) => `group:${name}`,
};

const BASE_COMMAND_EVENT_GAP = EVENT_X - (COMMAND_X + NODE_WIDTH_PX);
const EVENT_POLICY_GAP = POLICY_X - (EVENT_X + NODE_WIDTH_PX);
const ACTOR_COMMAND_GAP = COMMAND_X - ACTOR_X - ACTOR_NODE_WIDTH_PX;

const LANE_STEP = 25;
const LANE_GROWTH = 18;
const LANE_PADDING = 14;
const HANDLE_INSET = 8;
const MAX_COMMAND_EVENT_GAP = 300;

const GROUP_X = ACTOR_X - GROUP_PADDING;
const REL_ACTOR_X = GROUP_PADDING;
const REL_COMMAND_X = COMMAND_X - ACTOR_X + GROUP_PADDING;

function laneRoom(gap: number): number {
  return Math.max(0, gap - 2 * (HANDLE_INSET + LANE_PADDING));
}

function laneGap(lanes: number, base: number): number {
  if (lanes <= 1) return base;
  return Math.max(base, 2 * (HANDLE_INSET + LANE_PADDING) + (lanes - 1) * LANE_GROWTH);
}

function commandEventLanes(graph: FlowGraph): number {
  const perEvent = new Map<string, number>();
  let perCommand = 0;
  for (const command of graph.commands) {
    const emits = new Set(command.emits);
    perCommand = Math.max(perCommand, emits.size);
    for (const event of emits) perEvent.set(event, (perEvent.get(event) ?? 0) + 1);
  }
  let lanes = perCommand;
  for (const count of perEvent.values()) lanes = Math.max(lanes, count);
  return Math.max(lanes, 1);
}

// ── Height estimates (the DOM sizes the cards; these keep the gaps honest) ──

const LABEL_LINE = 20;
const SUMMARY_LINE = 24;
const HTTP_ROW = 26;
const SCHEMA_CHIP = 24;
const SCHEMA_LINE_HEIGHT = 17;
const CARD_PADDING = 20;

function lines(text: string, charsPerLine: number): number {
  return Math.max(1, Math.ceil(text.length / charsPerLine));
}

function labelHeight(input: {
  label: string;
  summary?: string;
  hasHttp?: boolean;
  payload?: FieldMap;
  dtos?: DtoMap;
  expanded: boolean;
  charsPerLine: number;
}): number {
  let height = CARD_PADDING + lines(input.label, input.charsPerLine) * LABEL_LINE;
  if (input.summary) height += SUMMARY_LINE;
  if (input.hasHttp) height += HTTP_ROW;
  const payloadLines = input.payload ? flattenSchema(input.payload, input.dtos).length : 0;
  if (payloadLines > 0) {
    height += SCHEMA_CHIP;
    if (input.expanded) height += 8 + payloadLines * SCHEMA_LINE_HEIGHT;
  }
  return height;
}

function commandHeight(command: CommandModel, dtos: DtoMap, expanded: boolean): number {
  return labelHeight({
    label: command.name,
    summary: command.summary,
    hasHttp: Boolean(command.httpMethod),
    payload: Object.keys(command.payload).length > 0 ? command.payload : undefined,
    dtos,
    expanded,
    charsPerLine: 40,
  });
}

function eventHeight(event: EventModel, dtos: DtoMap, expanded: boolean): number {
  return labelHeight({
    label: event.name,
    payload: Object.keys(event.payload).length > 0 ? event.payload : undefined,
    dtos,
    expanded,
    charsPerLine: 40,
  });
}

function queryLabelHeight(query: QueryModel, dtos: DtoMap, expanded: boolean): number {
  return labelHeight({
    label: query.name,
    summary: query.summary,
    hasHttp: Boolean(query.httpMethod),
    payload: Object.keys(query.payload).length > 0 ? query.payload : undefined,
    dtos,
    expanded,
    charsPerLine: 40,
  });
}

function actorHeight(name: string): number {
  return CARD_PADDING + lines(name, 12) * LABEL_LINE;
}

function policyHeight(policy: PolicyModel): number {
  const flows = Math.max(1, policy.rules.length + policy.links.length);
  return 150 + flows * 96;
}

/** A placed card, in canvas coordinates, with its estimated height. */
type Placement = { x: number; y: number; w: number; h: number };

function applyCommandEventLanes(
  edges: Edge[],
  placed: Map<string, Placement>,
  gap: number,
): void {
  const spans: EdgeSpan[] = [];
  const byId = new Map<string, Edge>();

  for (const edge of edges) {
    if ((edge.data as { channel?: string } | undefined)?.channel !== "command-event") {
      continue;
    }
    const source = placed.get(edge.source);
    const target = placed.get(edge.target);
    if (!source || !target) continue;
    const sourceY = source.y + source.h / 2;
    const targetY = target.y + target.h / 2;
    spans.push({
      id: edge.id,
      top: Math.min(sourceY, targetY),
      bottom: Math.max(sourceY, targetY),
    });
    byId.set(edge.id, edge);
  }

  const offsets = laneOffsets(spans, {
    room: laneRoom(gap),
    preferredStep: LANE_STEP,
  });
  for (const [id, offset] of offsets) {
    const edge = byId.get(id);
    if (!edge) continue;
    edge.data = { ...(edge.data as Record<string, unknown>), spread: offset };
  }
}

// ── Layout ─────────────────────────────────────────────────────────────────

export function buildLayout(graph: FlowGraph, options: LayoutOptions): LayoutResult {
  const { tab, expandedSchemas, onToggleSchema } = options;
  const dtos = tab === "queries" ? graph.queryDtos : graph.dtos;

  const eventGap = Math.min(
    laneGap(
      tab === "commands" ? commandEventLanes(graph) : 1,
      BASE_COMMAND_EVENT_GAP,
    ),
    MAX_COMMAND_EVENT_GAP,
  );
  const eventX = COMMAND_X + NODE_WIDTH_PX + eventGap;
  const basePolicyX = eventX + NODE_WIDTH_PX + EVENT_POLICY_GAP;
  const relEventX = eventX - ACTOR_X + GROUP_PADDING;
  const baseGroupWidth = eventX + NODE_WIDTH_PX - ACTOR_X + 2 * GROUP_PADDING;

  const groupNodes: Node[] = [];
  const cardNodes: Node[] = [];
  const policyNodes: Node[] = [];
  const edges: Edge[] = [];
  const placed = new Map<string, Placement>();

  const isExpanded = (id: string) => expandedSchemas.has(id);

  const labelData = (input: {
    label: string;
    id: string;
    summary?: string;
    httpMethod?: string;
    path?: string;
    icon?: string;
    payload?: FieldMap;
  }): LabelNodeData => ({
    label: input.label,
    summary: input.summary,
    httpMethod: input.httpMethod,
    path: input.path,
    icon: input.icon,
    payload: input.payload,
    dtos,
    schemaExpanded: isExpanded(input.id),
    onToggleSchema,
  });

  const contextByName = new Map<string, ContextModel>(
    graph.contexts.map((context) => [context.name, context]),
  );

  const hasTabContent = (context: ContextModel): boolean => {
    const direct =
      tab === "queries"
        ? context.queries.length > 0
        : context.commands.length > 0 || context.events.length > 0;
    if (direct) return true;
    return context.children.some((childName) => {
      const child = contextByName.get(childName);
      return child ? hasTabContent(child) : false;
    });
  };

  let cursorY = 0;
  let maxRootGroupRight = GROUP_X + baseGroupWidth;

  /**
   * Recursively lays out a context and its nested sub-contexts.
   * Top-level contexts use absolute canvas coordinates; sub-contexts use
   * coordinates relative to their parent group (`parentId` + `extent: "parent"`).
   */
  const layoutContextNode = (
    context: ContextModel,
    parentGroupId: string | null,
    parentStartY: number,
    parentCanvasX: number,
  ): { height: number; width: number } => {
    const groupId = nodeId.group(context.name);
    const groupY = cursorY;
    const isSub = parentGroupId !== null;
    const canvasX = isSub ? parentCanvasX + GROUP_PADDING : GROUP_X;
    const cardZIndex = context.depth * 10 + 1;

    let innerY = groupY + GROUP_TOP_PADDING;
    let placedDirect = false;

    if (tab === "commands") {
      for (const command of context.commands) {
        const id = nodeId.command(command.name);
        if (placed.has(id)) continue;
        placedDirect = true;

        const expanded = isExpanded(id);
        const height = commandHeight(command, graph.dtos, expanded);
        const relY = innerY - groupY;

        cardNodes.push({
          id,
          type: "labelNode",
          data: labelData({
            id,
            label: command.name,
            summary: command.summary,
            httpMethod: command.httpMethod,
            path: command.path,
            payload: Object.keys(command.payload).length > 0 ? command.payload : undefined,
          }),
          position: { x: REL_COMMAND_X, y: relY },
          parentId: groupId,
          zIndex: cardZIndex,
          style: { ...COMMAND_STYLE },
          sourcePosition: Position.Right,
          targetPosition: Position.Left,
          draggable: true,
        });
        placed.set(id, { x: canvasX + REL_COMMAND_X, y: innerY, w: NODE_WIDTH_PX, h: height });

        // Events of this command stack to its right inside the same context group.
        let eventY = innerY;
        let rowBottom = innerY + height;
        command.emits.forEach((eventName) => {
          const event = graph.events.find((candidate) => candidate.name === eventName);
          if (!event) return;
          const eventId = nodeId.event(event.name);
          if (placed.has(eventId)) {
            rowBottom = Math.max(rowBottom, eventY);
            return;
          }
          const expandedEvent = isExpanded(eventId);
          const eHeight = eventHeight(event, graph.dtos, expandedEvent);
          cardNodes.push({
            id: eventId,
            type: "labelNode",
            data: labelData({
              id: eventId,
              label: event.name,
              payload: Object.keys(event.payload).length > 0 ? event.payload : undefined,
            }),
            position: { x: relEventX, y: eventY - groupY },
            parentId: groupId,
            zIndex: cardZIndex,
            style: { ...EVENT_STYLE },
            sourcePosition: Position.Right,
            targetPosition: Position.Left,
            draggable: true,
          });
          placed.set(eventId, { x: canvasX + relEventX, y: eventY, w: NODE_WIDTH_PX, h: eHeight });
          eventY += Math.max(eHeight, 60) + (EVENT_STACK_GAP - 60);
          rowBottom = Math.max(rowBottom, eventY);
        });

        innerY = rowBottom + COMMAND_BLOCK_GAP;
      }

      // Events declared in this context that were not placed by a command row above.
      for (const event of context.events) {
        const eventId = nodeId.event(event.name);
        if (placed.has(eventId)) continue;
        placedDirect = true;
        const expandedEvent = isExpanded(eventId);
        const eHeight = eventHeight(event, graph.dtos, expandedEvent);
        cardNodes.push({
          id: eventId,
          type: "labelNode",
          data: labelData({
            id: eventId,
            label: event.name,
            payload: Object.keys(event.payload).length > 0 ? event.payload : undefined,
          }),
          position: { x: relEventX, y: innerY - groupY },
          parentId: groupId,
          zIndex: cardZIndex,
          style: { ...EVENT_STYLE },
          sourcePosition: Position.Right,
          targetPosition: Position.Left,
          draggable: true,
        });
        placed.set(eventId, { x: canvasX + relEventX, y: innerY, w: NODE_WIDTH_PX, h: eHeight });
        innerY += Math.max(eHeight, 60) + (EVENT_STACK_GAP - 60);
      }

      // Actors, aligned with the first command each one starts in this context.
      const actorFirstY = new Map<string, number>();
      for (const command of context.commands) {
        const rect = placed.get(nodeId.command(command.name));
        if (!rect) continue;
        for (const actor of command.actors) {
          const current = actorFirstY.get(actor);
          actorFirstY.set(actor, current === undefined ? rect.y : Math.min(current, rect.y));
        }
      }
      let actorY = groupY + GROUP_TOP_PADDING;
      for (const [actor, preferred] of [...actorFirstY].sort(
        (a, b) => a[1] - b[1] || a[0].localeCompare(b[0]),
      )) {
        const y = Math.max(preferred, actorY);
        const id = nodeId.actor(context.name, actor);
        const height = actorHeight(actor);
        cardNodes.push({
          id,
          type: "labelNode",
          data: labelData({ id, label: actor, icon: "person" }),
          position: { x: REL_ACTOR_X, y: y - groupY },
          parentId: groupId,
          zIndex: cardZIndex,
          style: { ...ACTOR_STYLE },
          sourcePosition: Position.Right,
          targetPosition: Position.Left,
          draggable: true,
        });
        placed.set(id, { x: canvasX + REL_ACTOR_X, y, w: ACTOR_NODE_WIDTH_PX, h: height });
        actorY = y + height + 24;
        innerY = Math.max(innerY, actorY);
      }
    } else {
      for (const query of context.queries) {
        const queryId = nodeId.query(query.name);
        if (placed.has(queryId)) continue;
        placedDirect = true;
        const expanded = isExpanded(queryId);
        const qHeight = queryLabelHeight(query, graph.queryDtos, expanded);
        const resultId = nodeId.result(query.name);
        const hasResult =
          Boolean(query.resultName) || Object.keys(query.resultPayload).length > 0;

        cardNodes.push({
          id: queryId,
          type: "labelNode",
          data: labelData({
            id: queryId,
            label: query.name,
            summary: query.summary,
            httpMethod: query.httpMethod,
            path: query.path,
            payload: Object.keys(query.payload).length > 0 ? query.payload : undefined,
          }),
          position: { x: REL_COMMAND_X, y: innerY - groupY },
          parentId: groupId,
          zIndex: cardZIndex,
          style: { ...COMMAND_STYLE },
          sourcePosition: Position.Right,
          targetPosition: Position.Left,
          draggable: true,
        });
        placed.set(queryId, { x: canvasX + REL_COMMAND_X, y: innerY, w: NODE_WIDTH_PX, h: qHeight });

        let rHeight = qHeight;
        if (hasResult) {
          const expandedResult = isExpanded(resultId);
          rHeight = labelHeight({
            label: query.resultName || "Result",
            payload:
              Object.keys(query.resultPayload).length > 0 ? query.resultPayload : undefined,
            dtos: graph.queryDtos,
            expanded: expandedResult,
            charsPerLine: 40,
          });
          cardNodes.push({
            id: resultId,
            type: "labelNode",
            data: labelData({
              id: resultId,
              label: query.resultName || "Result",
              payload:
                Object.keys(query.resultPayload).length > 0
                  ? query.resultPayload
                  : undefined,
            }),
            position: { x: relEventX, y: innerY - groupY },
            parentId: groupId,
            zIndex: cardZIndex,
            style: { ...RESULT_STYLE },
            sourcePosition: Position.Right,
            targetPosition: Position.Left,
            draggable: true,
          });
          placed.set(resultId, { x: canvasX + relEventX, y: innerY, w: NODE_WIDTH_PX, h: rHeight });
        }

        innerY += Math.max(qHeight, rHeight) + COMMAND_BLOCK_GAP;
      }

      const actorFirstY = new Map<string, number>();
      for (const query of context.queries) {
        const rect = placed.get(nodeId.query(query.name));
        if (!rect) continue;
        for (const actor of query.actors) {
          const current = actorFirstY.get(actor);
          actorFirstY.set(actor, current === undefined ? rect.y : Math.min(current, rect.y));
        }
      }
      let actorY = groupY + GROUP_TOP_PADDING;
      for (const [actor, preferred] of [...actorFirstY].sort(
        (a, b) => a[1] - b[1] || a[0].localeCompare(b[0]),
      )) {
        const y = Math.max(preferred, actorY);
        const id = nodeId.actor(context.name, actor);
        const height = actorHeight(actor);
        cardNodes.push({
          id,
          type: "labelNode",
          data: labelData({ id, label: actor, icon: "person" }),
          position: { x: REL_ACTOR_X, y: y - groupY },
          parentId: groupId,
          zIndex: cardZIndex,
          style: { ...ACTOR_STYLE },
          sourcePosition: Position.Right,
          targetPosition: Position.Left,
          draggable: true,
        });
        placed.set(id, { x: canvasX + REL_ACTOR_X, y, w: ACTOR_NODE_WIDTH_PX, h: height });
        actorY = y + height + 24;
        innerY = Math.max(innerY, actorY);
      }
    }

    let groupEndY = placedDirect
      ? Math.max(innerY - COMMAND_BLOCK_GAP, groupY + GROUP_TOP_PADDING + 40) + GROUP_PADDING
      : groupY + GROUP_TOP_PADDING;

    const visibleChildren = context.children
      .map((childName) => contextByName.get(childName))
      .filter((child): child is ContextModel => Boolean(child && hasTabContent(child)));

    let maxChildWidth = 0;
    if (visibleChildren.length > 0) {
      cursorY = groupEndY;
      visibleChildren.forEach((child, index) => {
        if (placedDirect || index > 0) {
          cursorY += SUB_CONTEXT_GAP;
        }
        const childResult = layoutContextNode(child, groupId, groupY, canvasX);
        maxChildWidth = Math.max(maxChildWidth, childResult.width);
      });
      groupEndY = cursorY + GROUP_PADDING;
    }

    const groupHeight = Math.max(groupEndY - groupY, GROUP_TOP_PADDING + 40 + GROUP_PADDING);
    const groupWidth = Math.max(
      baseGroupWidth,
      maxChildWidth > 0 ? maxChildWidth + GROUP_PADDING * 2 : 0,
    );

    groupNodes.push({
      id: groupId,
      type: "groupNode",
      data: {
        label: context.label,
        fullName: context.name,
        depth: context.depth,
        minTopPadding: GROUP_TOP_PADDING,
      } satisfies GroupNodeData,
      position: {
        x: isSub ? GROUP_PADDING : GROUP_X,
        y: isSub ? groupY - parentStartY : groupY,
      },
      width: groupWidth,
      height: groupHeight,
      parentId: parentGroupId ?? undefined,
      extent: isSub ? ("parent" as const) : undefined,
      draggable: true,
      selectable: true,
      focusable: true,
      zIndex: context.depth * 10,
      style: { width: groupWidth, height: groupHeight },
    });

    cursorY = groupY + groupHeight + (context.depth === 0 ? CONTEXT_GAP : 0);
    return { height: groupHeight, width: groupWidth };
  };

  const roots = graph.contexts.filter((context) => context.parent === null && hasTabContent(context));
  for (const root of roots) {
    const result = layoutContextNode(root, null, 0, 0);
    maxRootGroupRight = Math.max(maxRootGroupRight, GROUP_X + result.width);
  }

  // Policies sit in their own column to the right of the widest enclosing root context box.
  const policyX = Math.max(basePolicyX, maxRootGroupRight + EVENT_POLICY_GAP - GROUP_PADDING);
  if (tab === "commands") {
    let policyY = 0;
    for (const policy of graph.policies) {
      const listenedEvents = policy.wildcard
        ? graph.events
        : graph.events.filter((event) => policy.listensTo.includes(event.name));
      const centres = listenedEvents
        .map((event) => placed.get(nodeId.event(event.name)))
        .filter((rect): rect is { x: number; y: number; w: number; h: number } => !!rect)
        .map((rect) => rect.y + rect.h / 2);
      const height = policyHeight(policy);
      const ideal =
        centres.length > 0
          ? centres.reduce((sum, centre) => sum + centre, 0) / centres.length - height / 2
          : policyY;
      const y = Math.max(0, ideal, policyY);
      policyNodes.push({
        id: nodeId.policy(policy.name),
        type: "policyNode",
        data: {
          label: policy.name,
          flows: policyFlows(policy),
        } satisfies PolicyNodeData,
        position: { x: policyX, y },
        style: {},
        sourcePosition: Position.Right,
        targetPosition: Position.Left,
        draggable: true,
        zIndex: 2,
      });
      placed.set(nodeId.policy(policy.name), {
        x: policyX,
        y,
        w: Number.parseInt(POLICY_NODE_WIDTH, 10),
        h: height,
      });
      policyY = y + height + VERTICAL_SPACING - 100;
    }
  }

  // React Flow requires parents before children: sort group nodes by depth ascending, then cards & policies.
  groupNodes.sort((a, b) => {
    const depthA = (a.data as GroupNodeData).depth ?? 0;
    const depthB = (b.data as GroupNodeData).depth ?? 0;
    if (depthA !== depthB) return depthA - depthB;
    return a.id.localeCompare(b.id);
  });
  const nodes: Node[] = [...groupNodes, ...cardNodes, ...policyNodes];

  // ── Edges ────────────────────────────────────────────────────────────────
  const spreadArrows = (count: number, index: number, gap = 0) => {
    if (count <= 1) return 0;
    const step = gap > 0 ? Math.min(LANE_STEP, laneRoom(gap) / (count - 1)) : LANE_STEP;
    return (index - (count - 1) / 2) * step;
  };

  if (tab === "commands") {
    for (const command of graph.commands) {
      const commandPlacement = placed.get(nodeId.command(command.name));
      if (!commandPlacement) continue;

      const actors = [...new Set(command.actors)];
      actors.forEach((actor, index) => {
        const actorId = nodeId.actor(command.context, actor);
        if (!placed.has(actorId)) return;
        edges.push({
          id: `actor-${command.context}-${actor}-${command.name}`,
          source: actorId,
          target: nodeId.command(command.name),
          type: "spreadStep",
          data: { spread: spreadArrows(actors.length, index, ACTOR_COMMAND_GAP) },
          animated: false,
          style: { stroke: ACTOR_EDGE_COLOR, strokeWidth: 2 },
          markerEnd: { type: MarkerType.ArrowClosed, color: ACTOR_EDGE_COLOR },
        });
      });

      command.emits.forEach((eventName) => {
        if (!placed.has(nodeId.event(eventName))) return;
        edges.push({
          id: `command-${command.name}-${eventName}`,
          source: nodeId.command(command.name),
          target: nodeId.event(eventName),
          type: "spreadStep",
          data: {
            channel: "command-event",
            postCommit: command.postCommitEmits.includes(eventName),
          },
          animated: false,
          style: { stroke: FLOW_EDGE_COLOR, strokeWidth: 2, strokeDasharray: "5 5" },
          markerEnd: { type: MarkerType.ArrowClosed, color: FLOW_EDGE_COLOR },
        });
      });
    }

    for (const policy of graph.policies) {
      const policyPlacement = placed.get(nodeId.policy(policy.name));
      if (!policyPlacement) continue;

      const routing = policyRouting(policyFlows(policy));

      const incoming: { event: string; handle: string }[] = routing.incoming.map((edge) => ({
        event: edge.event,
        handle: policyHandles.target(edge.row),
      }));
      const namedEvents = new Set(incoming.map((edge) => edge.event));
      for (const eventName of policy.listensTo) {
        if (eventName === "DomainEvent" || namedEvents.has(eventName)) continue;
        incoming.push({ event: eventName, handle: policyHandles.targetCentre });
      }
      incoming.forEach(({ event, handle }, index) => {
        if (!placed.has(nodeId.event(event))) return;
        edges.push({
          id: `event-${event}-policy-${policy.name}-${handle}`,
          source: nodeId.event(event),
          target: nodeId.policy(policy.name),
          targetHandle: handle,
          type: "spreadStep",
          data: { spread: spreadArrows(incoming.length, index, EVENT_POLICY_GAP) },
          animated: false,
          style: { stroke: POLICY_EDGE_COLOR, strokeWidth: 2, strokeDasharray: "5 5" },
          markerEnd: { type: MarkerType.ArrowClosed, color: POLICY_EDGE_COLOR },
        });
      });

      const outgoing: { command: string; handle: string }[] = routing.outgoing.map((edge) => ({
        command: edge.command,
        handle: policyHandles.source(edge.row),
      }));
      const namedCommands = new Set(outgoing.map((edge) => edge.command));
      for (const commandName of policy.sends) {
        if (namedCommands.has(commandName)) continue;
        outgoing.push({ command: commandName, handle: policyHandles.sourceCentre });
      }
      outgoing.forEach(({ command, handle }, index) => {
        if (!placed.has(nodeId.command(command))) return;
        edges.push({
          id: `policy-${policy.name}-command-${command}-${handle}`,
          source: nodeId.policy(policy.name),
          target: nodeId.command(command),
          sourceHandle: handle,
          type: "spreadStep",
          data: { spread: spreadArrows(outgoing.length, index) },
          animated: false,
          style: { stroke: POLICY_EDGE_COLOR, strokeWidth: 2, strokeDasharray: "5 5" },
          markerEnd: { type: MarkerType.ArrowClosed, color: POLICY_EDGE_COLOR },
        });
      });
    }

    if (options.showWildcard) {
      for (const policy of graph.policies.filter((candidate) => candidate.wildcard)) {
        if (!placed.has(nodeId.policy(policy.name))) continue;
        for (const event of graph.events) {
          if (!placed.has(nodeId.event(event.name))) continue;
          edges.push({
            id: `wildcard-${event.name}-${policy.name}`,
            source: nodeId.event(event.name),
            target: nodeId.policy(policy.name),
            targetHandle: policyHandles.targetCentre,
            type: "spreadStep",
            animated: false,
            style: {
              stroke: POLICY_EDGE_COLOR,
              strokeWidth: 1,
              strokeDasharray: "4 5",
              opacity: 0.55,
            },
            markerEnd: { type: MarkerType.ArrowClosed, color: POLICY_EDGE_COLOR },
          });
        }
      }
    }
  } else {
    for (const query of graph.queries) {
      if (!placed.has(nodeId.query(query.name))) continue;
      const actors = [...new Set(query.actors)];
      actors.forEach((actor, index) => {
        const actorId = nodeId.actor(query.context, actor);
        if (!placed.has(actorId)) return;
        edges.push({
          id: `actor-${query.context}-${actor}-${query.name}`,
          source: actorId,
          target: nodeId.query(query.name),
          type: "spreadStep",
          data: { spread: spreadArrows(actors.length, index, ACTOR_COMMAND_GAP) },
          animated: false,
          style: { stroke: ACTOR_EDGE_COLOR, strokeWidth: 2 },
          markerEnd: { type: MarkerType.ArrowClosed, color: ACTOR_EDGE_COLOR },
        });
      });

      if (placed.has(nodeId.result(query.name))) {
        edges.push({
          id: `query-${query.name}-result`,
          source: nodeId.query(query.name),
          target: nodeId.result(query.name),
          type: "spreadStep",
          animated: false,
          style: { stroke: FLOW_EDGE_COLOR, strokeWidth: 2, strokeDasharray: "5 5" },
          markerEnd: { type: MarkerType.ArrowClosed, color: FLOW_EDGE_COLOR },
        });
      }
    }
  }

  if (tab === "commands") applyCommandEventLanes(edges, placed, eventGap);

  let width = maxRootGroupRight;
  let height = cursorY - CONTEXT_GAP;
  for (const rect of placed.values()) {
    width = Math.max(width, rect.x + rect.w);
    height = Math.max(height, rect.y + rect.h);
  }
  if (graph.policies.length > 0 && tab === "commands") {
    width = Math.max(width, policyX + Number.parseInt(POLICY_NODE_WIDTH, 10));
  }
  width += GROUP_PADDING;

  return {
    nodes,
    edges,
    width,
    height: Math.max(height, 240),
    stats: {
      commands: graph.commands.length,
      events: graph.events.length,
      externalEvents: graph.events.filter((event) => event.external).length,
      policies: graph.policies.length,
      queries: graph.queries.length,
      contexts: graph.contexts.length,
    },
  };
}
