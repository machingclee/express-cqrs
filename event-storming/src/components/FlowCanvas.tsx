import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Background,
  Controls,
  MiniMap,
  ReactFlow,
  useNodesState,
  useReactFlow,
  type Edge,
  type Node,
  type OnNodeDrag,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import {
  ACTOR_NODE_WIDTH_PX,
  GROUP_PADDING,
  GROUP_TOP_PADDING,
  NODE_WIDTH_PX,
} from "../flow/theme";
import GroupNode from "./nodes/GroupNode";
import LabelNode from "./nodes/LabelNode";
import PolicyNode from "./nodes/PolicyNode";
import SpreadStepEdge from "./edges/SpreadStepEdge";

/**
 * The canvas of `echarge-event-storming-component`: same node/edge types, same
 * pane behaviour (left-drag on a card moves it and cascades resize up enclosing
 * parent/ancestor context containers, space or middle-drag pans) and the same
 * mini-map colouring.
 */

const EST_NODE_HEIGHT = 130;
const EST_EVENT_NODE_HEIGHT = 48;

const nodeTypes = {
  labelNode: LabelNode,
  policyNode: PolicyNode,
  groupNode: GroupNode,
};

const edgeTypes = { spreadStep: SpreadStepEdge };

/**
 * Space + left-drag or middle-click/right-drag pans. Left-drag on a card moves
 * that card, which is React Flow's own behaviour, so panning has to be explicit.
 */
function SpaceOrMiddleDragPan({
  onSpaceChange,
}: {
  onSpaceChange: (held: boolean) => void;
}) {
  const { getViewport, setViewport } = useReactFlow();
  const spaceHeld = useRef(false);
  const panning = useRef(false);
  const last = useRef({ x: 0, y: 0 });

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.code === "Space" && !event.repeat) {
        spaceHeld.current = true;
        onSpaceChange(true);
      }
    };
    const onKeyUp = (event: KeyboardEvent) => {
      if (event.code === "Space") {
        spaceHeld.current = false;
        onSpaceChange(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
    };
  }, [onSpaceChange]);

  useEffect(() => {
    const root = document.querySelector(".react-flow") as HTMLElement | null;
    if (!root) return;

    const onMouseDown = (event: MouseEvent) => {
      const target = event.target as HTMLElement;
      if (target.closest(".react-flow__edge,.react-flow__controls,.nowheel")) return;
      const shouldPan =
        event.button === 1 || event.button === 2 || (event.button === 0 && spaceHeld.current);
      if (!shouldPan) return;
      event.preventDefault();
      panning.current = true;
      last.current = { x: event.clientX, y: event.clientY };
    };

    const onMouseMove = (event: MouseEvent) => {
      if (!panning.current) return;
      const dx = last.current.x - event.clientX;
      const dy = last.current.y - event.clientY;
      last.current = { x: event.clientX, y: event.clientY };
      const viewport = getViewport();
      setViewport({ x: viewport.x - dx, y: viewport.y - dy, zoom: viewport.zoom });
    };

    const onMouseUp = () => {
      panning.current = false;
    };
    const onContextMenu = (event: Event) => event.preventDefault();

    root.addEventListener("mousedown", onMouseDown);
    root.addEventListener("contextmenu", onContextMenu);
    window.addEventListener("mousemove", onMouseMove);
    window.addEventListener("mouseup", onMouseUp);
    return () => {
      root.removeEventListener("mousedown", onMouseDown);
      root.removeEventListener("contextmenu", onContextMenu);
      window.removeEventListener("mousemove", onMouseMove);
      window.removeEventListener("mouseup", onMouseUp);
    };
  }, [getViewport, setViewport]);

  return null;
}

interface FlowCanvasProps {
  nodes: Node[];
  edges: Edge[];
  /** Width of the laid-out drawing, for the initial framing. */
  contentWidth: number;
  /** Changes when the drawing should be re-fitted (new graph or tab). */
  fitKey: string;
  /**
   * Changes whenever the geometry changes (graph, tab, payload expansion).
   * Positions are taken from the layout then; a search keystroke must not move a
   * card the user has dragged, so it is not part of this key.
   */
  layoutKey: string;
  /**
   * A card chosen from the search: centre it once it exists on the canvas. The
   * nonce makes choosing the same card twice centre it twice.
   */
  focusRequest: { id: string; nonce: number } | null;
  /** A card or context box was clicked: focus it and its neighbours, or not. */
  onNodeActivate: (node: Node) => void;
  /** The pane was clicked: drop the focus and draw everything again. */
  onClearFocus: () => void;
}

export default function FlowCanvas({
  nodes: incomingNodes,
  edges,
  contentWidth,
  fitKey,
  layoutKey,
  focusRequest,
  onNodeActivate,
  onClearFocus,
}: FlowCanvasProps) {
  const { fitView, setViewport } = useReactFlow();
  const wrapperRef = useRef<HTMLDivElement>(null);
  const fitted = useRef("");
  const focusUntil = useRef(0);
  const [spaceActive, setSpaceActive] = useState(false);

  const [nodes, setNodes, onNodesChange] = useNodesState<Node>([]);
  const replaceLayout = useRef(true);

  /** Previous drag position — used to detect drag direction for inward shrink. */
  const prevDragPos = useRef({ x: 0, y: 0 });
  /** Skip shrink on the first drag frame (prevDragPos just seeded). */
  const dragFrame = useRef(0);

  const [copiedId, setCopiedId] = useState<string | null>(null);
  const copiedTimer = useRef<number | undefined>(undefined);

  const markNodeCopied = useCallback((nodeIdValue: string) => {
    setCopiedId(nodeIdValue);
    window.clearTimeout(copiedTimer.current);
    copiedTimer.current = window.setTimeout(() => setCopiedId(null), 1500);
  }, []);

  useEffect(() => () => window.clearTimeout(copiedTimer.current), []);

  const onNodeClick = useCallback(
    (_event: React.MouseEvent, node: Node) => {
      if (window.getSelection()?.toString()) return;
      onNodeActivate(node);
    },
    [onNodeActivate],
  );

  const onNodeDoubleClick = useCallback(
    (event: React.MouseEvent, node: Node) => {
      if ((event.target as HTMLElement | null)?.closest(".node-selectable-text")) return;
      if (node.type === "groupNode") return;
      const label = node.data?.label;
      if (typeof label !== "string" || label.length === 0) return;
      navigator.clipboard
        .writeText(label)
        .then(() => markNodeCopied(node.id))
        .catch(() => {});
    },
    [markNodeCopied],
  );

  const onNodeDragStart: OnNodeDrag<Node> = useCallback((_event, node) => {
    prevDragPos.current = { x: node.position.x, y: node.position.y };
    dragFrame.current = 0;
  }, []);

  /**
   * Ported from `echarge-event-storming-component`: when dragging any node inside
   * a bounded-context container (e.g. a card inside `A.B`), resize `A.B` and
   * cascade upward through `parent.parentId` so outer container `A` (and any
   * further ancestors) always resizes to enclose all of its children.
   */
  const onNodeDrag: OnNodeDrag<Node> = useCallback(
    (_event, node) => {
      if (!node.parentId) return;

      const dragDx = node.position.x - prevDragPos.current.x;
      const dragDy = node.position.y - prevDragPos.current.y;
      prevDragPos.current = { x: node.position.x, y: node.position.y };
      dragFrame.current += 1;
      const canShrink = dragFrame.current > 1;

      setNodes((nds) => {
        let result = nds;
        let currentGroupId: string | undefined = node.parentId;

        while (currentGroupId) {
          const parent = result.find((n) => n.id === currentGroupId);
          if (!parent) break;

          const children = result.filter((n) => n.parentId === currentGroupId);
          if (children.length === 0) break;

          const curW =
            parent.width ||
            ((parent.style as Record<string, unknown> | undefined)?.width as number) ||
            0;
          const curH =
            parent.height ||
            ((parent.style as Record<string, unknown> | undefined)?.height as number) ||
            0;

          let minX = Infinity;
          let minY = Infinity;
          let maxX = -Infinity;
          let maxY = -Infinity;

          children.forEach((child) => {
            const isGroup = child.type === "groupNode";
            const style = child.style as Record<string, unknown> | undefined;
            const childW = child.id.startsWith("actor:")
              ? ACTOR_NODE_WIDTH_PX
              : isGroup
                ? (typeof child.width === "number" && child.width > 0
                    ? child.width
                    : typeof style?.width === "number"
                      ? style.width
                      : child.measured?.width) || NODE_WIDTH_PX
                : (typeof child.measured?.width === "number" && child.measured.width > 0
                    ? child.measured.width
                    : NODE_WIDTH_PX);
            const measuredH = child.measured?.height;
            const childH = isGroup
              ? (typeof child.height === "number" && child.height > 0
                  ? child.height
                  : typeof style?.height === "number"
                    ? style.height
                    : measuredH) || EST_NODE_HEIGHT
              : typeof measuredH === "number" && measuredH > 0
                ? measuredH
                : child.id.startsWith("actor:")
                  ? 48
                  : child.id.startsWith("event:") || child.id.startsWith("result:")
                    ? EST_EVENT_NODE_HEIGHT
                    : EST_NODE_HEIGHT;
            const pos = child.id === node.id ? node.position : child.position;
            minX = Math.min(minX, pos.x);
            minY = Math.min(minY, pos.y);
            maxX = Math.max(maxX, pos.x + childW);
            maxY = Math.max(maxY, pos.y + childH);
          });

          minX -= GROUP_PADDING;
          const topPad =
            (parent.data as { minTopPadding?: number }).minTopPadding ?? GROUP_TOP_PADDING;
          minY -= topPad;
          maxX += GROUP_PADDING;
          maxY += GROUP_PADDING;

          const expandLeft = minX < 0;
          const expandUp = minY < 0;
          const expandingRight = maxX > curW;
          const expandingDown = maxY > curH;

          const shrinkLeft =
            canShrink && !expandLeft && !expandingRight && minX > GROUP_PADDING && dragDx > 0;
          const shrinkUp =
            canShrink && !expandUp && !expandingDown && minY > topPad && dragDy > 0;

          const shiftLeft = expandLeft || shrinkLeft;
          const shiftUp = expandUp || shrinkUp;

          const newX = shiftLeft ? parent.position.x + minX : parent.position.x;
          const newY = shiftUp ? parent.position.y + minY : parent.position.y;
          const newW = Math.max(shiftLeft ? maxX - minX : maxX, 200);
          const newH = Math.max(shiftUp ? maxY - minY : maxY, 100);

          const noChange =
            newX === parent.position.x &&
            newY === parent.position.y &&
            newW === curW &&
            newH === curH;

          if (!noChange) {
            const shiftX = shiftLeft ? -minX : 0;
            const shiftY = shiftUp ? -minY : 0;
            result = result.map((n) => {
              if (n.id === parent.id) {
                return {
                  ...n,
                  position: { x: newX, y: newY },
                  width: newW,
                  height: newH,
                  style: { ...n.style, width: newW, height: newH },
                };
              }
              if (n.parentId === currentGroupId && (shiftX !== 0 || shiftY !== 0)) {
                const base = n.id === node.id ? node.position : n.position;
                return {
                  ...n,
                  position: {
                    x: base.x + shiftX,
                    y: base.y + shiftY,
                  },
                };
              }
              return n;
            });
          }

          currentGroupId = parent.parentId;
        }

        return result;
      });
    },
    [setNodes],
  );

  // The confirmation is a render-time overlay: positions stay owned by the state.
  const displayNodes = useMemo(
    () =>
      copiedId === null
        ? nodes
        : nodes.map((node) =>
            node.id === copiedId
              ? { ...node, data: { ...node.data, copied: true } }
              : node,
          ),
    [nodes, copiedId],
  );

  useEffect(() => {
    replaceLayout.current = true;
  }, [layoutKey]);

  useEffect(() => {
    setNodes((previous) => {
      const replace = replaceLayout.current;
      replaceLayout.current = false;
      const previousById = new Map(previous.map((node) => [node.id, node]));
      return incomingNodes.map((node) => {
        const existing = previousById.get(node.id);
        if (!existing || replace) return node;
        if (node.type === "groupNode") {
          const width = existing.width ?? node.width;
          const height = existing.height ?? node.height;
          return {
            ...node,
            position: existing.position,
            width,
            height,
            style: { ...node.style, width, height },
            dragging: existing.dragging,
            selected: existing.selected,
          };
        }
        return {
          ...node,
          position: existing.position,
          dragging: existing.dragging,
          selected: existing.selected,
        };
      });
    });
  }, [incomingNodes, setNodes]);

  const frame = useCallback(() => {
    const element = wrapperRef.current;
    if (!element) return;
    const available = Math.max(320, element.clientWidth - 80);
    const zoom = Math.min(1, Math.max(0.25, available / Math.max(contentWidth, 1)));
    setViewport({ x: 40, y: 44, zoom }, { duration: 0 });
  }, [contentWidth, setViewport]);

  useEffect(() => {
    if (fitted.current === fitKey) return;
    const timers = [80, 340].map((delay) =>
      window.setTimeout(() => {
        if (Date.now() >= focusUntil.current) frame();
        if (delay === 340) fitted.current = fitKey;
      }, delay),
    );
    return () => timers.forEach((timer) => window.clearTimeout(timer));
  }, [fitKey, frame]);

  const pendingFocus = useRef<{ id: string; nonce: number } | null>(null);
  const focusTimers = useRef<number[]>([]);

  useEffect(() => {
    if (focusRequest) pendingFocus.current = focusRequest;
  }, [focusRequest]);

  useEffect(() => {
    const pending = pendingFocus.current;
    if (!pending) return;
    if (!nodes.some((node) => node.id === pending.id)) return;
    pendingFocus.current = null;
    focusUntil.current = Date.now() + 700;
    focusTimers.current.forEach((timer) => window.clearTimeout(timer));
    focusTimers.current = [60, 320].map((delay) =>
      window.setTimeout(() => {
        void fitView({
          nodes: [{ id: pending.id }],
          padding: 0.5,
          duration: 420,
          maxZoom: 1.2,
        });
      }, delay),
    );
  }, [focusRequest, nodes, fitView]);

  useEffect(
    () => () => focusTimers.current.forEach((timer) => window.clearTimeout(timer)),
    [],
  );

  if (incomingNodes.length === 0) {
    return (
      <div className="flow-empty">
        <h2>Nothing to draw</h2>
        <p>
          No commands or queries were found in this JSON. Load another file, or reload{" "}
          <code>/docs/commands</code>.
        </p>
      </div>
    );
  }

  return (
    <div ref={wrapperRef} style={{ position: "absolute", inset: 0 }}>
      <ReactFlow
        nodes={displayNodes}
        edges={edges}
        onNodesChange={onNodesChange}
        onNodeClick={onNodeClick}
        onNodeDoubleClick={onNodeDoubleClick}
        onNodeDragStart={onNodeDragStart}
        onNodeDrag={onNodeDrag}
        onPaneClick={onClearFocus}
        nodeTypes={nodeTypes}
        edgeTypes={edgeTypes}
        minZoom={0.05}
        onlyRenderVisibleElements
        attributionPosition="bottom-left"
        panOnScroll
        zoomOnScroll
        zoomOnPinch
        zoomOnDoubleClick
        panOnDrag={false}
        nodesDraggable={!spaceActive}
        nodesConnectable={false}
        elementsSelectable
      >
        <SpaceOrMiddleDragPan onSpaceChange={setSpaceActive} />
        <Background />
        <Controls showInteractive={false} />
        <MiniMap
          pannable
          zoomable
          nodeColor={(node) => {
            if (node.type === "groupNode") return "#334155";
            if (node.id.startsWith("actor:")) return "#eab308";
            if (node.id.startsWith("command:")) return "#2563eb";
            if (node.id.startsWith("event:")) return "#f97316";
            if (node.id.startsWith("query:")) return "#2563eb";
            if (node.id.startsWith("result:")) return "#f97316";
            if (node.id.startsWith("policy:")) {
              return (
                getComputedStyle(document.documentElement)
                  .getPropertyValue("--policy-bg")
                  .trim() || "#a78bba"
              );
            }
            return "#64748b";
          }}
        />
      </ReactFlow>
    </div>
  );
}
