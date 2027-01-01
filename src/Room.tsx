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
    /** One outline per label on the room, drawn as nested bands; dimmed ones are drawn faintly. */
    outlines?: { color: string; dim?: boolean }[];
    /** Halve the fill's opacity (another steward's chip is hovered). */
    faded?: boolean;
    /** In edit mode, lets the room be dragged. */
    dragHandlers?: React.DOMAttributes<SVGGElement>;
};

const LS_PREFIX = 'CISE_SPACES_'

const OUTLINE_WIDTH = 3;

function Room({ floor, number, x, y, width, height, polygon, color, outlines = [], faded, dragHandlers, setCurrentRoom, currentRoom }: RoomProps & { setCurrentRoom: React.Dispatch<React.SetStateAction<string>>, currentRoom: string }) {
    const { brush, paintRoom } = useEdit();
    const shapeStyle: React.CSSProperties | undefined = color || faded
        ? { ...(color ? { fill: color } : {}), ...(faded ? { fillOpacity: 0.5 } : {}) }
        : undefined;
    const points = polygon && polygon.length >= 3 ? polygon.map(([px, py]) => `${px - x},${py - y}`).join(' ') : null;
    const shape = (style?: React.CSSProperties, className?: string, key?: number) => points
        ? <polygon key={key} className={className} points={points} style={style} />
        : <rect key={key} className={className} width={width} height={height} style={style} />;
    function handleClick() {
        paintRoom(floor, number);
        if (setCurrentRoom) {
            setCurrentRoom(number);
        }
        // ev.target.classN
    }
    return <g id={`${LS_PREFIX}${number}`} onClick={handleClick} data-floor={floor} transform={`translate(${x},${y})`} className={[currentRoom === number ? 'selected' : '', brush ? 'editing' : '', dragHandlers ? 'movable' : ''].filter(Boolean).join(' ')} {...dragHandlers}>
        {shape(shapeStyle)}
        {/* widest first, so each label shows as a band around the narrower ones drawn on top */}
        {outlines.map((o, i) => shape({
            stroke: o.color, strokeWidth: OUTLINE_WIDTH * (outlines.length - i), strokeOpacity: o.dim ? 0.25 : 1,
        }, 'label-outline', i))}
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