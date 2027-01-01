import React from 'react';
import type { IDockviewPanelProps } from 'dockview';
import './FloorInfo.css';
import { roomColor, useEdit, type Brush } from './stewards';
import { useStorageContext } from './storage/useStorage';
import type { Floor } from './types';

type ControlsParams = {
    floors?: { [id: string]: Floor },
    currentFloor?: string,
    setCurrentFloor?: React.Dispatch<React.SetStateAction<string>>,
    setCurrentRoom: React.Dispatch<React.SetStateAction<string>>,
    currentRoom: string,
};

const sameBrush = (a: Brush | null, b: Brush) => a?.kind === b.kind && a.id === b.id;

function Controls({ params: { floors, currentFloor, currentRoom } }: IDockviewPanelProps<ControlsParams>) {
    const floor = currentFloor && floors ? floors[currentFloor] : undefined;
    const room = floor && currentRoom ? floor.spaces[currentRoom] : undefined;
    const { stewards, stewardById, labels, labelById, brush, setBrush, setHoverSteward, editMode } = useEdit();
    const { unsaved } = useStorageContext();
    const roomStewards = room?.stewards ?? [];
    const roomLabels = room?.labels ?? [];

    const chip = (b: Brush, title: string, swatch: React.ReactNode) => (
        <button key={`${b.kind}:${b.id}`} type="button" role="radio" aria-checked={sameBrush(brush, b)}
            className={`steward-chip${sameBrush(brush, b) ? ' active' : ''}`}
            // clicking the chosen chip again puts the brush down
            onClick={() => setBrush(sameBrush(brush, b) ? null : b)}
            {...(b.kind === 'steward' ? {
                onMouseEnter: () => setHoverSteward(b.id), onMouseLeave: () => setHoverSteward(null),
                onFocus: () => setHoverSteward(b.id), onBlur: () => setHoverSteward(null),
            } : {})}>
            {swatch}{title}
        </button>
    );

    const hint =
        editMode ? 'Editing rooms: drag a room to move it, or its handles to resize it, or edit its row in the table. Choosing a steward or label here ends editing.'
            : brush === null ? 'Choose a steward or label, then click rooms on the plan or in the table.'
            : brush.kind === 'steward' && brush.id === '' ? 'Click rooms to remove their stewards.'
                : brush.kind === 'steward' ? `Click rooms to assign them to ${stewardById[brush.id]?.title ?? brush.id}.`
                    : `Click rooms to add or remove the label "${labelById[brush.id]?.title ?? brush.id}". Rooms that have it are outlined.`;

    return <article className="controls">
        <h6>Floor: {currentFloor}</h6>
        <dl className="controls-summary">
            <dt>Rooms on floor</dt>
            <dd>{floor ? Object.keys(floor.spaces).length : 0}</dd>
            <dt>Selected room</dt>
            <dd>{room ? `${room.number}${room.area ? ` (${room.area} sq units)` : ''}` : 'none'}</dd>
            <dt>Steward(s)</dt>
            <dd>
                {roomStewards.length > 0 && <span className="swatch" style={{ background: roomColor(roomStewards, stewardById) }} />}
                {room ? (roomStewards.length ? roomStewards.map(id => stewardById[id]?.title ?? id).join(', ') : 'none') : '—'}
            </dd>
            <dt>Label(s)</dt>
            <dd>{room ? (roomLabels.length ? roomLabels.map(id => labelById[id]?.title ?? id).join(', ') : 'none') : '—'}</dd>
        </dl>

        <div className="steward-editor mt-2">
            <div className="palette-heading">Steward <span>(replaces)</span></div>
            <div className="steward-palette" role="radiogroup" aria-label="Steward to assign">
                {stewards.map(st => chip({ kind: 'steward', id: st.id }, st.title, <span className="swatch" style={{ background: st.color }} />))}
                {chip({ kind: 'steward', id: '' }, 'None', <span className="swatch swatch-none" />)}
            </div>
            {labels.length > 0 && <>
                <div className="palette-heading">Label <span>(toggles)</span></div>
                <div className="steward-palette" role="radiogroup" aria-label="Label to toggle">
                    {labels.map(lb => chip({ kind: 'label', id: lb.id }, lb.title, <span className="swatch swatch-outline" style={{ borderColor: lb.color }} />))}
                </div>
            </>}
            <p className="steward-hint">{hint}</p>
            {unsaved > 0 && <small className="text-muted">{unsaved} unsaved room{unsaved === 1 ? '' : 's'}; see the Save &amp; Sync tab.</small>}
        </div>
    </article>
}

export default Controls;
