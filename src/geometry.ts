import type { Room } from './types';

/** The fields of a room that describe its outline; always changed together. */
export type Shape = Pick<Room, 'x' | 'y' | 'width' | 'height' | 'polygon' | 'area'>;
export type Box = { x: number; y: number; width: number; height: number };

/** Smallest width or height a room can be given, in plan units. */
export const MIN_SIZE = 2;

const round = (n: number) => Math.round(n * 10) / 10;

/** The room's outline fitted to a new box: moved, and stretched if the size differs. */
export function fitShape(room: Shape, box: Box): Shape {
  const x = round(box.x), y = round(box.y);
  const width = Math.max(round(box.width), MIN_SIZE), height = Math.max(round(box.height), MIN_SIZE);
  const sx = room.width > 0 ? width / room.width : 1, sy = room.height > 0 ? height / room.height : 1;
  const resized = width !== room.width || height !== room.height;
  return {
    x, y, width, height,
    ...(room.polygon ? {
      polygon: room.polygon.map(([px, py]): [number, number] => [round(x + (px - room.x) * sx), round(y + (py - room.y) * sy)]),
    } : {}),
    ...(room.area !== undefined ? { area: resized ? round(room.area * sx * sy) : room.area } : {}),
  };
}

/** Which edges a resize handle moves: -1 left/top, 1 right/bottom, 0 neither. */
export type Handle = { h: -1 | 0 | 1; v: -1 | 0 | 1 };

export const HANDLES: Handle[] = [
  { h: -1, v: -1 }, { h: 0, v: -1 }, { h: 1, v: -1 },
  { h: -1, v: 0 }, { h: 1, v: 0 },
  { h: -1, v: 1 }, { h: 0, v: 1 }, { h: 1, v: 1 },
];

/** The box after dragging a handle by (dx, dy); the opposite edges stay put. */
export function dragHandle(b: Box, { h, v }: Handle, dx: number, dy: number): Box {
  const width = Math.max(b.width + h * dx, MIN_SIZE), height = Math.max(b.height + v * dy, MIN_SIZE);
  return {
    x: h === -1 ? b.x + b.width - width : b.x,
    y: v === -1 ? b.y + b.height - height : b.y,
    width, height,
  };
}
