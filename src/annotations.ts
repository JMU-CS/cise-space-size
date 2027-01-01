import type { Room, SpaceData } from './types';

/** A room's stewards and labels. */
export type RoomAnnotation = { stewards: string[]; labels: string[] };

/** floor -> room number -> annotation */
export type Annotations = { [floor: string]: { [room: string]: RoomAnnotation } };

/**
 * Changes to rooms, by floor and room number: the fields that were changed, or null if the room was deleted.
 * A complete room adds one that doesn't exist; renumbering is a deletion plus an addition.
 */
export type Changes = { [floor: string]: { [room: string]: Partial<Room> | null } };

/** Order-insensitive list comparison (labels have no meaningful order). */
export function sameSet(a: string[] = [], b: string[] = []): boolean {
  if (a.length !== b.length) return false;
  const sa = [...a].sort(), sb = [...b].sort();
  return sa.every((v, i) => v === sb[i]);
}

export function extractAnnotations(data: SpaceData): Annotations {
  const out: Annotations = {};
  for (const [fid, floor] of Object.entries(data.floors)) {
    out[fid] = {};
    for (const [num, room] of Object.entries(floor.spaces)) {
      out[fid][num] = { stewards: room.stewards ?? [], labels: room.labels ?? [] };
    }
  }
  return out;
}

/** The fields of `to` that differ from `from`. */
function changedFields(from: Room, to: Partial<Room>): Partial<Room> {
  return Object.fromEntries(Object.entries(to).filter(([key, value]) => {
    const old = from[key as keyof Room];
    if (key === 'stewards' || key === 'labels') return !sameSet(value as string[], old as string[] | undefined);
    if (key === 'notes') return JSON.stringify(value ?? []) !== JSON.stringify(old ?? []);
    return JSON.stringify(value) !== JSON.stringify(old);
  }));
}

const isCompleteRoom = (r: Partial<Room>): r is Room =>
  r.number !== undefined && [r.x, r.y, r.width, r.height].every(n => typeof n === 'number');

/**
 * Returns data with the changes applied, plus how many rooms actually changed.
 * Changes to rooms that aren't in data are ignored, unless they describe a complete room to add.
 */
export function applyChanges(data: SpaceData, changes: Changes | null | undefined): { data: SpaceData; changed: number } {
  if (!changes) return { data, changed: 0 };
  let changed = 0;
  const floors: SpaceData['floors'] = {};
  for (const [fid, floor] of Object.entries(data.floors)) {
    const spaces = { ...floor.spaces };
    let touched = 0;
    for (const [num, change] of Object.entries(changes[fid] ?? {})) {
      const cur = spaces[num];
      if (change === null) {
        if (!cur) continue;
        delete spaces[num];
      } else if (cur) {
        const fields = changedFields(cur, change);
        if (Object.keys(fields).length === 0) continue;
        spaces[num] = { ...cur, ...fields };
      } else if (isCompleteRoom(change)) {
        spaces[num] = change;
      } else continue;
      touched++;
    }
    floors[fid] = touched ? { ...floor, spaces } : floor;
    changed += touched;
  }
  return { data: { ...data, floors }, changed };
}

/** One set of changes with a later one on top. */
export function mergeChanges(first: Changes | null | undefined, then: Changes): Changes {
  const out: Changes = { ...first };
  for (const [fid, rooms] of Object.entries(then)) {
    out[fid] = { ...out[fid] };
    for (const [num, change] of Object.entries(rooms)) {
      out[fid][num] = change === null ? null : { ...out[fid][num], ...change };
    }
  }
  return out;
}

/** The changes that turn `from` into `to`, leaving out stewards and labels of rooms in both. */
function diffRooms(from: SpaceData, to: SpaceData): Changes {
  const out: Changes = {};
  for (const [fid, floor] of Object.entries(to.floors)) {
    const old = from.floors[fid]?.spaces ?? {};
    const rooms: Changes[string] = {};
    for (const num of Object.keys(old)) if (!floor.spaces[num]) rooms[num] = null;
    for (const [num, room] of Object.entries(floor.spaces)) {
      if (!old[num]) { rooms[num] = room; continue; }
      const fields = changedFields(old[num], room);
      delete fields.stewards;
      delete fields.labels;
      if (Object.keys(fields).length) rooms[num] = fields;
    }
    if (Object.keys(rooms).length) out[fid] = rooms;
  }
  return out;
}

/** The document stored in a Solid pod. */
export type AnnotationsFile = {
  app: 'cise-space-size';
  version: 1;
  updated: string;
  /** Every room's stewards and labels. */
  floors: Annotations;
  /** Rooms deleted, added, reshaped or given other notes, relative to the app's space.json. */
  rooms?: Changes;
};

export function toAnnotationsFile(shipped: SpaceData, current: SpaceData): AnnotationsFile {
  return {
    app: 'cise-space-size', version: 1, updated: new Date().toISOString(),
    floors: extractAnnotations(current), rooms: diffRooms(shipped, current),
  };
}

export const fromAnnotationsFile = (file: AnnotationsFile): Changes => mergeChanges(file.rooms, file.floors);
