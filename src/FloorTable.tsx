import React from 'react';
import type { IDockviewPanelProps } from 'dockview';
import './FloorInfo.css';
import { roomColor, useEdit } from './stewards';

type FloorTableParams = {
    floorId: string,
    floors: any,
    setCurrentRoom: React.Dispatch<React.SetStateAction<string>>,
    currentRoom: string,
    currentFloor?: string,
};

// One of these per floor, each in its own tab. Activating the tab makes it the current floor.
function FloorTable({ params: { floorId, floors, setCurrentRoom, currentRoom, currentFloor } }: IDockviewPanelProps<FloorTableParams>) {
    const { stewardById, labelById, paintRoom } = useEdit();
    const floor = floors?.[floorId];
    const selected = floorId === currentFloor ? currentRoom : '';
    return <div className="floor-info-scroll">
        <table className="table table-sm table-hover">
            <thead>
                <tr>
                    <th>No.</th>
                    <th>x</th>
                    <th>y</th>
                    <th>w</th>
                    <th>h</th>
                    <th>steward(s)</th>
                    <th>label(s)</th>
                    <th>note(s)</th>
                </tr>
            </thead>
            <tbody>
                {floor && Object.keys(floor.spaces).map(spaceId => {
                    const space = floor.spaces[spaceId];
                    return <tr key={spaceId} onClick={() => { paintRoom(floorId, space.number); setCurrentRoom(space.number); }} className={space.number === selected ? 'table-info' : undefined}>
                        <td>{space.number}</td>
                        <td>{space.x}</td>
                        <td>{space.y}</td>
                        <td>{space.width}</td>
                        <td>{space.height}</td>
                        <td className="text-nowrap">
                            {(space.stewards ?? []).length > 0 && <span className="swatch" style={{ background: roomColor(space.stewards, stewardById) }} />}
                            {(space.stewards ?? []).map((id: string) => stewardById[id]?.title ?? id).join(', ')}
                        </td>
                        <td>{(space.labels ?? []).map((id: string) => labelById[id]?.title ?? id).join(', ')}</td>
                        <td>{space.notes ? space.notes.join(', ') : ''}</td>
                    </tr>
                })}
            </tbody>
        </table>
    </div>
}

export default FloorTable;
