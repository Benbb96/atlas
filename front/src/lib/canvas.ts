// Copyright (C) 2026 Benjamin Bonneton and the Cairn Foundry contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import type { AgentView } from '@/lib/contract';
import type { BoardGroup } from './board';
import { currentStep } from './steps';

export const COLUMN_WIDTH = 208;
export const COLUMN_GAP = 24;
/** Row header (24) + gap (8) + card (104). */
export const ROW_HEIGHT = 136;
export const ROW_GAP = 32;
/** Space between a feature's frame and its rows. */
export const FRAME_PADDING = 20;
export const FRAME_HEADER_HEIGHT = 52;
/** A frame stays wide enough for its header even around a row of one step. */
export const FRAME_MIN_CONTENT_WIDTH = 2 * COLUMN_WIDTH + COLUMN_GAP;
/** Space between two features, and between the last one and the agents of no feature. */
export const GROUP_GAP = 40;
export const MIN_ZOOM = 0.4;
export const MAX_ZOOM = 1.5;

/** Below this zoom the card text gets too small to read: the first view stops there. */
const READABLE_ZOOM = 0.85;
/** Space kept between the board and the edges of the canvas when the view is framed. */
export const VIEW_MARGIN = 48;

/**
 * First view of the board: as much of it as fits at a readable zoom, anchored top-left
 * so the first steps are always in sight. `left` is where the content starts, left of the
 * rows when a frame surrounds them.
 */
export function initialViewport(contentWidth: number, viewportWidth: number, left = 0): { x: number; y: number; zoom: number } {
  const fit = (viewportWidth - 2 * VIEW_MARGIN) / Math.max(contentWidth, 1);
  const zoom = Math.min(1, Math.max(READABLE_ZOOM, fit));
  return { x: VIEW_MARGIN - left * zoom, y: VIEW_MARGIN * 0.75, zoom };
}

export interface Bounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * "Tout afficher": the whole board, centred horizontally with VIEW_MARGIN on each side and
 * anchored to the top, never zoomed in past 1.
 */
export function fitViewport(bounds: Bounds, viewportWidth: number, viewportHeight: number): { x: number; y: number; zoom: number } {
  const fitWidth = (viewportWidth - 2 * VIEW_MARGIN) / Math.max(bounds.width, 1);
  const fitHeight = (viewportHeight - 2 * VIEW_MARGIN) / Math.max(bounds.height, 1);
  const zoom = Math.max(MIN_ZOOM, Math.min(1, fitWidth, fitHeight));
  return {
    x: (viewportWidth - bounds.width * zoom) / 2 - bounds.x * zoom,
    y: VIEW_MARGIN * 0.75 - bounds.y * zoom,
    zoom,
  };
}

/** Cells of an agent's row: its steps, plus the agent card at the end when no step is current. */
export function rowCellCount(agent: AgentView): number {
  return agent.steps.length + (currentStep(agent) === undefined ? 1 : 0);
}

function rowWidth(cellCount: number): number {
  return Math.max(0, cellCount * (COLUMN_WIDTH + COLUMN_GAP) - COLUMN_GAP);
}

export interface RowNodeLayout {
  id: string;
  position: { x: number; y: number };
  width: number;
}

export interface FrameLayout {
  /** Id of the feature the frame draws. */
  id: string;
  position: { x: number; y: number };
  width: number;
  height: number;
}

export interface BoardLayout {
  frames: FrameLayout[];
  /** Rows of a collapsed feature are left out: only its frame's header is drawn. */
  rows: RowNodeLayout[];
  bounds: Bounds;
}

/**
 * The groups stacked top to bottom in the given order. Every row starts at x 0 so the steps line
 * up across the board; a feature's frame reaches out left of its rows by its padding.
 */
export function layoutBoard(groups: readonly BoardGroup[], collapsedFeatureIds: ReadonlySet<string>): BoardLayout {
  const frames: FrameLayout[] = [];
  const rows: RowNodeLayout[] = [];
  const stack = (agents: readonly AgentView[], top: number): number => {
    agents.forEach((agent, index) => {
      rows.push({ id: agent.id, position: { x: 0, y: top + index * (ROW_HEIGHT + ROW_GAP) }, width: rowWidth(rowCellCount(agent)) });
    });
    return agents.length * (ROW_HEIGHT + ROW_GAP) - ROW_GAP;
  };
  let top = 0;
  let right = 0;
  for (const group of groups) {
    const widest = Math.max(0, ...group.agents.map((agent) => rowWidth(rowCellCount(agent))));
    if (group.feature === null) {
      top += stack(group.agents, top) + GROUP_GAP;
      right = Math.max(right, widest);
      continue;
    }
    const isCollapsed = collapsedFeatureIds.has(group.feature.id);
    const height = isCollapsed ? FRAME_HEADER_HEIGHT : FRAME_HEADER_HEIGHT + stack(group.agents, top + FRAME_HEADER_HEIGHT) + FRAME_PADDING;
    const width = Math.max(FRAME_MIN_CONTENT_WIDTH, widest) + 2 * FRAME_PADDING;
    frames.push({ id: group.feature.id, position: { x: -FRAME_PADDING, y: top }, width, height });
    top += height + GROUP_GAP;
    right = Math.max(right, width - FRAME_PADDING);
  }
  const left = frames.length > 0 ? -FRAME_PADDING : 0;
  return { frames, rows, bounds: { x: left, y: 0, width: right - left, height: Math.max(0, top - GROUP_GAP) } };
}
