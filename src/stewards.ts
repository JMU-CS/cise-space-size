import { createContext, useContext } from 'react';
import type { Named, Room } from './types';

/** A steward or label with its display colour. */
export type Swatch = Named & { color: string };
export type Steward = Swatch;

// Distinct from the default room fill (teal) so assigned rooms stand out.
export const PALETTE = [
    '#e6550d', // orange
    '#3182bd', // blue
    '#756bb1', // purple
    '#e7298a', // pink
    '#d4a017', // gold
    '#66a61e', // green
    '#a6761d', // brown
    '#636363', // gray
    '#b2182b', // crimson
    '#bcbd22', // olive
    '#393b79', // indigo
];

// Labels are shown as outlines, so they get darker, high-contrast colours.
export const LABEL_PALETTE = [
    '#d62728', // red
    '#1f3fbf', // dark blue
    '#2ca02c', // green
    '#9467bd', // violet
    '#8c564b', // brown
    '#e377c2', // pink
    '#ff7f0e', // orange
    '#17becf', // cyan
];

export function withColors(items: { [id: string]: Named } | undefined, palette: string[]): Swatch[] {
    return Object.values(items ?? {}).map((it, i) => ({ ...it, color: it.color ?? palette[i % palette.length] }));
}

/**
 * What clicking a room does while a steward or label is chosen:
 * - steward: replaces the room's stewards with this one ('' clears them)
 * - label: toggles this label on the room
 */
export type Brush = { kind: 'steward'; id: string } | { kind: 'label'; id: string };

export type EditState = {
    stewards: Swatch[];
    stewardById: Record<string, Swatch>;
    labels: Swatch[];
    labelById: Record<string, Swatch>;
    brush: Brush | null;
    setBrush: (b: Brush | null) => void;
    /** Steward whose chip is hovered ('' for None): other rooms' fills are faded. */
    hoverSteward: string | null;
    setHoverSteward: (id: string | null) => void;
    /** With a brush chosen, applies it to the room. Does nothing otherwise. */
    paintRoom: (floor: string, number: string) => void;
    /** Whether rooms can be moved, resized, deleted and edited in the table. Never on while there's a brush. */
    editMode: boolean;
    setEditMode: (on: boolean) => void;
    patchRoom: (floor: string, number: string, fields: Partial<Room>) => void;
    /** Returns what's wrong with the new number, or null once renamed. */
    renameRoom: (floor: string, from: string, to: string) => string | null;
    deleteRoom: (floor: string, number: string) => void;
    /** Takes back the last unsaved change, including painted stewards and labels. */
    undo: () => void;
    canUndo: boolean;
};

export const EditContext = createContext<EditState | null>(null);

export function useEdit(): EditState {
    const ctx = useContext(EditContext);
    if (!ctx) throw new Error('useEdit must be used inside EditContext');
    return ctx;
}

/** Fill colour for a room, from its first steward. */
export function roomColor(stewards: string[] | undefined, stewardById: Record<string, Swatch>): string | undefined {
    const first = stewards?.[0];
    return first ? stewardById[first]?.color : undefined;
}

/** Whether a room is faded while a steward chip is hovered: it isn't that steward's ('' = rooms with none). */
export function fadedFor(stewards: string[] | undefined, hover: string | null): boolean {
    if (hover === null) return false;
    return hover === '' ? (stewards?.length ?? 0) > 0 : !(stewards ?? []).includes(hover);
}
