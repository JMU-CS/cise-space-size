import React from 'react';
import './Room.css';
import { useEdit } from './stewards';

type RoomProps = {
    floor: string;
    number: string;
    x: number;
    y: number;
    width: number;
    height: number;
    /** Optional outline in absolute floor-plan coordinates; takes precedence over the rect. */
    polygon?: [number, number][];
    /** Fill colour from the room's steward; default fill when absent. */
    color?: string;
    /** Highlight outline colour (rooms with the label being painted). */
    outline?: string;
};

const LS_PREFIX = 'CISE_SPACES_'

function Room({ floor, number, x, y, width, height, polygon, color, outline, setCurrentRoom, currentRoom }: RoomProps & { setCurrentRoom: React.Dispatch<React.SetStateAction<string>>, currentRoom: string }) {
    const { editMode, paintRoom } = useEdit();
    const shapeStyle: React.CSSProperties | undefined = color || outline
        ? { ...(color ? { fill: color } : {}), ...(outline ? { stroke: outline, strokeWidth: 4, strokeDasharray: 'none' } : {}) }
        : undefined;
    function handleClick() {
        paintRoom(floor, number);
        if (setCurrentRoom) {
            setCurrentRoom(number);
        }
        // ev.target.classN
    }
    return <g id={`${LS_PREFIX}${number}`} onClick={handleClick} data-floor={floor} transform={`translate(${x},${y})`} className={[currentRoom === number ? 'selected' : '', editMode ? 'editing' : ''].join(' ').trim()}>
        {polygon && polygon.length >= 3
            ? <polygon points={polygon.map(([px, py]) => `${px - x},${py - y}`).join(' ')} style={shapeStyle} />
            : <rect width={width} height={height} style={shapeStyle} />}
        <text x={width / 2} y={height / 2 + 2} dominantBaseline="middle" textAnchor="middle" >
            {number}
        </text>
    </g>
}
/*
rect {
    fill: rgb(142, 228, 215);
    stroke: rgb(69, 0, 132);
    stroke-width: 3px;
}
text {
    fontFamily:"Helvetica",
    fontSize:"8px",
}

g.selected > rect {
    stroke:hotpink;
    stroke-dasharray: 1,1,1,5,5,5,1,1,1;
}

 group.setAttribute('transform', `translate(${roomData.x},${roomData.y})`)
    group.id = `${LS_PREFIX}${roomData.number}`
    rect.setAttribute('width', roomData.width)
    rect.setAttribute('height', roomData.height)
    text.textContent = roomData.number;
    text.setAttribute('text-anchor', 'middle')
    text.setAttribute('x', roomData.width / 2)
    text.setAttribute('y', roomData.height / 2 + 2)
    group.appendChild(rect)
    group.appendChild(text)
    group.addEventListener('click', clickedRoom)
    return group;
*/
export default Room;