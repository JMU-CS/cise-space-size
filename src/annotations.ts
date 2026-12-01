import type { SpaceData } from './types';

/** The parts of a room people edit in the app. Geometry stays in space.json. */
export type RoomAnnotation = { stewards: string[]; labels: string[] };

/** floor -> room number -> annotation */
export type Annotations = { [floor: string]: { [room: string]: RoomAnnotation } };

/** Unsaved edits: only the fields that were touched. */
export type Edits = { [floor: string]: { [room: string]: Partial<RoomAnnotation> } };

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

/**
 * Returns data with the given annotations or edits applied to the rooms they name,
 * plus how many rooms actually changed. Rooms not in data are ignored.
 */
export function applyAnnotations(data: SpaceData, ann: Annotations | Edits | null | undefined): { data: SpaceData; changed: number } {
  if (!ann) return { data, changed: 0 };
  let changed = 0;
  const floors: SpaceData['floors'] = {};
  for (const [fid, floor] of Object.entries(data.floors)) {
    let spaces = floor.spaces;
    for (const [num, a] of Object.entries(ann[fid] ?? {})) {
      const cur = spaces[num];
      if (!cur) continue;
      const stewards = a.stewards ?? cur.stewards ?? [];
      const labels = a.labels ?? cur.labels ?? [];
      if (sameSet(stewards, cur.stewards) && sameSet(labels, cur.labels)) continue;
      if (spaces === floor.spaces) spaces = { ...spaces };
      spaces[num] = { ...cur, stewards, labels };
      changed++;
    }
    floors[fid] = spaces === floor.spaces ? floor : { ...floor, spaces };
  }
  return { data: { ...data, floors }, changed };
}

/** The document stored in a Solid pod. */
export type AnnotationsFile = {
  app: 'cise-space-size';
  version: 1;
  updated: string;
  floors: Annotations;
};

export function toAnnotationsFile(ann: Annotations): AnnotationsFile {
  return { app: 'cise-space-size', version: 1, updated: new Date().toISOString(), floors: ann };
}
