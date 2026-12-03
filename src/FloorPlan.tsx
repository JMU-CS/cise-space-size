import React from 'react';
import type { IDockviewPanelProps } from 'dockview';

import FloorPlanSVG from './FloorPlanSVG'
import Room from './Room';
import { fadedFor, roomColor, useEdit } from './stewards';



function FloorPlan({params: { floors,
    currentFloor,
    setCurrentRoom,
    currentRoom }}: IDockviewPanelProps<{ floors: any, currentFloor?: string, setCurrentRoom: React.Dispatch<React.SetStateAction<string>>, currentRoom: string }>) {
    const { stewardById, labelById, brush, hoverSteward } = useEdit();
    // every room's labels are outlined; while painting a label, the other labels' outlines are dimmed
    const paintingLabel = brush?.kind === 'label' ? brush.id : null;
    const outlinesFor = (labels: string[] | undefined) => (labels ?? [])
        .filter(id => labelById[id])
        .map(id => ({ color: labelById[id].color, dim: paintingLabel !== null && id !== paintingLabel }));

    return (
        <FloorPlanSVG href={currentFloor ? floors?.[currentFloor]?.href : undefined} image={currentFloor ? floors?.[currentFloor]?.image : undefined}>
            {/* draw larger rooms first so rooms nested inside them stay visible and clickable */}
            {floors && currentFloor && floors?.[currentFloor] && Object.keys(floors[currentFloor].spaces)
                .sort((a, b) => {
                    const sa = floors[currentFloor].spaces[a], sb = floors[currentFloor].spaces[b];
                    return (sb.area ?? sb.width * sb.height) - (sa.area ?? sa.width * sa.height);
                })
                .map(spaceId => {
                const space = floors[currentFloor].spaces[spaceId];
                return <Room key={spaceId} floor={currentFloor} number={space.number} x={space.x} y={space.y} width={space.width} height={space.height} polygon={space.polygon} color={roomColor(space.stewards, stewardById)} outlines={outlinesFor(space.labels)} faded={fadedFor(space.stewards, hoverSteward)} setCurrentRoom={setCurrentRoom} currentRoom={currentRoom}></Room>
            })}
        </FloorPlanSVG>
    );
}

export default FloorPlan;