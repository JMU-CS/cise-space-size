import React, { useEffect, useRef, useState } from 'react';
import type { IDockviewPanelProps } from 'dockview';
import './FloorInfo.css';
import EditBar from './EditBar';
import { fitShape, MIN_SIZE, type Box } from './geometry';
import { roomColor, useEdit, type Swatch } from './stewards';
import type { Floor, Room } from './types';

type FloorTableParams = {
    floorId: string,
    floors?: { [id: string]: Floor },
    setCurrentRoom: React.Dispatch<React.SetStateAction<string>>,
    currentRoom: string,
    currentFloor?: string,
};

/** A text cell saved on Enter or when focus leaves it; Escape puts the old value back. */
function CellInput({ value, label, size, multiline, onCommit }: {
    value: string; label: string; size?: number; multiline?: boolean; onCommit: (value: string) => void;
}) {
    type Field = HTMLInputElement | HTMLTextAreaElement;
    const props = {
        defaultValue: value,
        'aria-label': label,
        className: 'form-control form-control-sm',
        onBlur: (e: React.FocusEvent<Field>) => {
            const typed = e.currentTarget.value;
            // an accepted value comes back through `value`, which remounts the field
            e.currentTarget.value = value;
            if (typed !== value) onCommit(typed);
        },
        onKeyDown: (e: React.KeyboardEvent<Field>) => {
            if (e.key === 'Escape') e.currentTarget.value = value;
            if (e.key === 'Escape' || (e.key === 'Enter' && !e.shiftKey)) {
                e.preventDefault();
                e.currentTarget.blur();
            }
        },
    };
    return multiline
        ? <textarea key={value} rows={Math.max(1, value.split('\n').length)} style={{ minWidth: '14em' }} {...props} />
        : <input key={value} type="text" size={size} style={{ width: 'auto' }} {...props} />;
}

/** The ids on a room as removable chips, plus a menu to add another. */
function CellList({ ids, options, label, onChange }: { ids: string[]; options: Swatch[]; label: string; onChange: (ids: string[]) => void }) {
    return <div className="cell-list">
        {ids.map(id => {
            const option = options.find(o => o.id === id);
            return <span key={id} className="cell-chip" style={{ borderColor: option?.color }}>
                {option?.title ?? id}
                <button type="button" aria-label={`Remove ${option?.title ?? id} from ${label}`} onClick={() => onChange(ids.filter(i => i !== id))}>×</button>
            </span>;
        })}
        <select className="form-select form-select-sm" value="" aria-label={`Add to ${label}`}
            onChange={e => { if (e.target.value) onChange([...ids, e.target.value]); }}>
            <option value="">Add…</option>
            {options.filter(o => !ids.includes(o.id)).map(o => <option key={o.id} value={o.id}>{o.title}</option>)}
        </select>
    </div>;
}

function EditCells({ floorId, room, setProblem }: { floorId: string; room: Room; setProblem: (problem: string | null) => void }) {
    const { stewards, labels, patchRoom, renameRoom, deleteRoom } = useEdit();
    const name = `room ${room.number}`;

    const setSide = (side: keyof Box, text: string) => {
        const n = Number(text);
        const isSize = side === 'width' || side === 'height';
        if (!text.trim() || !Number.isFinite(n) || (isSize && n < MIN_SIZE)) {
            setProblem(`The ${side} of ${name} must be a number${isSize ? ` of at least ${MIN_SIZE}` : ''}.`);
            return;
        }
        setProblem(null);
        patchRoom(floorId, room.number, fitShape(room, { x: room.x, y: room.y, width: room.width, height: room.height, [side]: n }));
    };

    return <>
        <td><button type="button" className="btn btn-sm btn-outline-danger" aria-label={`Delete ${name}`}
            onClick={e => { e.stopPropagation(); setProblem(null); deleteRoom(floorId, room.number); }}>Delete</button></td>
        <td><CellInput value={room.number} label={`Number of ${name}`} size={6}
            onCommit={to => setProblem(renameRoom(floorId, room.number, to))} /></td>
        {(['x', 'y', 'width', 'height'] as const).map(side => <td key={side}>
            <CellInput value={String(room[side])} label={`${side} of ${name}`} size={5} onCommit={text => setSide(side, text)} />
        </td>)}
        <td><CellList ids={room.stewards ?? []} options={stewards} label={`stewards of ${name}`}
            onChange={ids => patchRoom(floorId, room.number, { stewards: ids })} /></td>
        <td><CellList ids={room.labels ?? []} options={labels} label={`labels of ${name}`}
            onChange={ids => patchRoom(floorId, room.number, { labels: ids })} /></td>
        <td><CellInput multiline value={(room.notes ?? []).join('\n')} label={`Notes on ${name}`}
            onCommit={text => patchRoom(floorId, room.number, { notes: text.split('\n').map(n => n.trim()).filter(Boolean) })} /></td>
    </>;
}

// One of these per floor, each in its own tab. Activating the tab makes it the current floor.
function FloorTable({ params: { floorId, floors, setCurrentRoom, currentRoom, currentFloor } }: IDockviewPanelProps<FloorTableParams>) {
    const { stewardById, labelById, paintRoom, editMode } = useEdit();
    const [problem, setProblem] = useState<string | null>(null);
    const floor = floors?.[floorId];
    const selected = floorId === currentFloor ? currentRoom : '';

    // bring the row of a room picked on the plan into view
    const selectedRow = useRef<HTMLTableRowElement>(null);
    useEffect(() => {
        if (editMode && selected) selectedRow.current?.scrollIntoView({ block: 'nearest' });
    }, [editMode, selected]);

    return <div className="floor-info">
        <EditBar floor={floorId} room={selected} />
        {editMode && problem && <div className="alert alert-warning py-1 px-2 m-1 small" role="alert">{problem}</div>}
        <div className="floor-info-scroll">
            <table className="table table-sm table-hover">
                <thead>
                    <tr>
                        {editMode && <th><span className="visually-hidden">Delete</span></th>}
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
                    {floor && Object.values(floor.spaces).map(space => {
                        const isSelected = space.number === selected;
                        return <tr key={space.number} ref={isSelected ? selectedRow : undefined} className={isSelected ? 'table-info' : undefined}
                            onClick={() => { paintRoom(floorId, space.number); setCurrentRoom(space.number); }}>
                            {editMode ? <EditCells floorId={floorId} room={space} setProblem={setProblem} /> : <>
                                <td>{space.number}</td>
                                <td>{space.x}</td>
                                <td>{space.y}</td>
                                <td>{space.width}</td>
                                <td>{space.height}</td>
                                <td className="text-nowrap">
                                    {(space.stewards ?? []).length > 0 && <span className="swatch" style={{ background: roomColor(space.stewards, stewardById) }} />}
                                    {(space.stewards ?? []).map(id => stewardById[id]?.title ?? id).join(', ')}
                                </td>
                                <td>{(space.labels ?? []).map(id => labelById[id]?.title ?? id).join(', ')}</td>
                                <td>{(space.notes ?? []).join(', ')}</td>
                            </>}
                        </tr>;
                    })}
                </tbody>
            </table>
        </div>
    </div>;
}

export default FloorTable;
