import React from 'react';
import type { IDockviewPanelProps } from 'dockview';

import FloorPlanSVG from './FloorPlanSVG'
import Room from './Room';
import { roomColor, useEdit } from './stewards';



function FloorPlan({params: { floors,
    currentFloor,
    setCurrentRoom,
    currentRoom }}: IDockviewPanelProps<{ floors: any, currentFloor?: string, setCurrentRoom: React.Dispatch<React.SetStateAction<string>>, currentRoom: string }>) {
    const { stewardById, labelById, editMode, brush } = useEdit();
    // while painting a label, outline the rooms that already have it
    const outlineLabel = editMode && brush?.kind === 'label' ? brush.id : null;

    return (
        <FloorPlanSVG href={currentFloor ? floors?.[currentFloor]?.href : undefined}>
            {/* draw larger rooms first so rooms nested inside them stay visible and clickable */}
            {floors && currentFloor && floors?.[currentFloor] && Object.keys(floors[currentFloor].spaces)
                .sort((a, b) => {
                    const sa = floors[currentFloor].spaces[a], sb = floors[currentFloor].spaces[b];
                    return (sb.area ?? sb.width * sb.height) - (sa.area ?? sa.width * sa.height);
                })
                .map(spaceId => {
                const space = floors[currentFloor].spaces[spaceId];
                return <Room key={spaceId} floor={currentFloor} number={space.number} x={space.x} y={space.y} width={space.width} height={space.height} polygon={space.polygon} color={roomColor(space.stewards, stewardById)} outline={outlineLabel && space.labels?.includes(outlineLabel) ? labelById[outlineLabel]?.color : undefined} setCurrentRoom={setCurrentRoom} currentRoom={currentRoom}></Room>
            })}
        </FloorPlanSVG>
    );
}

export default FloorPlan;