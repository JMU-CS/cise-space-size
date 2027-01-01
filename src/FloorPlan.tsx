import React, { useRef, useState } from 'react';
import type { IDockviewPanelProps } from 'dockview';

import EditBar from './EditBar';
import FloorPlanSVG from './FloorPlanSVG'
import Room from './Room';
import { dragHandle, fitShape, HANDLES, type Handle, type Shape } from './geometry';
import { fadedFor, roomColor, useEdit } from './stewards';
import type { Floor, Room as RoomData } from './types';

type FloorPlanParams = {
    floors?: { [id: string]: Floor },
    currentFloor?: string,
    setCurrentRoom: React.Dispatch<React.SetStateAction<string>>,
    currentRoom: string,
};

const DRAG_THRESHOLD = 4; // px of movement before a press moves a room instead of just selecting it

/** A room being moved (no handle) or resized. */
type Drag = {
    pointerId: number; floor: string; room: RoomData; handle?: Handle;
    client: { x: number; y: number }; start: DOMPoint; shape?: Shape;
};

/** The pointer's position in plan units. */
function planPoint(e: React.PointerEvent<SVGElement>): DOMPoint {
    const ctm = e.currentTarget.ownerSVGElement?.getScreenCTM();
    return new DOMPoint(e.clientX, e.clientY).matrixTransform(ctm?.inverse());
}

const handleCursor = ({ h, v }: Handle) => (h === 0 ? 'ns-resize' : v === 0 ? 'ew-resize' : h === v ? 'nwse-resize' : 'nesw-resize');

function FloorPlan({ params: { floors, currentFloor, setCurrentRoom, currentRoom } }: IDockviewPanelProps<FloorPlanParams>) {
    const { stewardById, labelById, brush, hoverSteward, editMode, patchRoom } = useEdit();
    const floor = currentFloor ? floors?.[currentFloor] : undefined;
    // every room's labels are outlined; while painting a label, the other labels' outlines are dimmed
    const paintingLabel = brush?.kind === 'label' ? brush.id : null;
    const outlinesFor = (labels: string[] | undefined) => (labels ?? [])
        .filter(id => labelById[id])
        .map(id => ({ color: labelById[id].color, dim: paintingLabel !== null && id !== paintingLabel }));

    // the shape is only saved as an edit when the drag ends
    const drag = useRef<Drag | null>(null);
    const [draft, setDraft] = useState<{ floor: string; number: string; shape: Shape } | null>(null);
    const withDraft = (room: RoomData): RoomData =>
        draft && draft.floor === currentFloor && draft.number === room.number ? { ...room, ...draft.shape } : room;

    /** Pointer handlers that drag a room, or one of its handles, in edit mode. */
    const dragHandlers = (room: RoomData, handle?: Handle) => editMode ? {
        onPointerDown: (e: React.PointerEvent<SVGElement>) => {
            if (e.button !== 0 || !e.isPrimary || !currentFloor) return;
            e.stopPropagation(); // don't pan the plan
            e.currentTarget.setPointerCapture(e.pointerId);
            setCurrentRoom(room.number);
            drag.current = { pointerId: e.pointerId, floor: currentFloor, room, handle, client: { x: e.clientX, y: e.clientY }, start: planPoint(e) };
        },
        onPointerMove: (e: React.PointerEvent<SVGElement>) => {
            const d = drag.current;
            if (!d || d.pointerId !== e.pointerId) return;
            if (!d.shape && Math.hypot(e.clientX - d.client.x, e.clientY - d.client.y) <= DRAG_THRESHOLD) return;
            const p = planPoint(e);
            const dx = p.x - d.start.x, dy = p.y - d.start.y;
            const { x, y, width, height } = d.room;
            d.shape = fitShape(d.room, d.handle
                ? dragHandle(d.room, d.handle, dx, dy)
                : { x: x + dx, y: y + dy, width, height });
            setDraft({ floor: d.floor, number: d.room.number, shape: d.shape });
        },
        onPointerUp: () => {
            const d = drag.current;
            if (d?.shape) patchRoom(d.floor, d.room.number, d.shape);
            drag.current = null;
            setDraft(null);
        },
        onPointerCancel: () => {
            drag.current = null;
            setDraft(null);
        },
    } : undefined;

    const selected = editMode && currentRoom ? floor?.spaces[currentRoom] : undefined;
    const selectedBox = selected && withDraft(selected);

    return (
        <FloorPlanSVG href={floor?.href} image={floor?.image} overlay={<EditBar floor={currentFloor} room={selected ? currentRoom : ''} />}>
            {/* draw larger rooms first so rooms nested inside them stay visible and clickable */}
            {floor && currentFloor && Object.values(floor.spaces)
                .sort((a, b) => (b.area ?? b.width * b.height) - (a.area ?? a.width * a.height))
                .map(stored => {
                    const space = withDraft(stored);
                    return <Room key={space.number} floor={currentFloor} number={space.number} x={space.x} y={space.y} width={space.width} height={space.height} polygon={space.polygon} color={roomColor(space.stewards, stewardById)} outlines={outlinesFor(space.labels)} faded={fadedFor(space.stewards, hoverSteward)} setCurrentRoom={setCurrentRoom} currentRoom={currentRoom} dragHandlers={dragHandlers(stored)} />
                })}
            {selected && selectedBox && <g className="resize-handles">
                <rect className="resize-box" x={selectedBox.x} y={selectedBox.y} width={selectedBox.width} height={selectedBox.height} />
                {HANDLES.map(handle => {
                    // a dot drawn as a very short line with a thick, non-scaling stroke keeps its size at any zoom
                    const d = `M${selectedBox.x + selectedBox.width * (handle.h + 1) / 2} ${selectedBox.y + selectedBox.height * (handle.v + 1) / 2}h0.001`;
                    return <g key={`${handle.h},${handle.v}`} style={{ cursor: handleCursor(handle) }} {...dragHandlers(selected, handle)}>
                        <path className="resize-handle" d={d} />
                        <path className="resize-handle-inner" d={d} />
                    </g>;
                })}
            </g>}
        </FloorPlanSVG>
    );
}

export default FloorPlan;
