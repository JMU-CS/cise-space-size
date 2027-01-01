import { useEdit } from './stewards';

/** The edit mode switch, with undo and delete while it's on. Shown over the plan and above each floor's table. */
function EditBar({ floor, room }: { floor?: string; room: string }) {
    const { editMode, setEditMode, deleteRoom, undo, canUndo } = useEdit();
    return <div className="edit-bar" role="toolbar" aria-label="Edit rooms">
        <button type="button" className={`btn btn-sm ${editMode ? 'btn-primary' : 'btn-light'}`} aria-pressed={editMode}
            onClick={() => setEditMode(!editMode)}>{editMode ? 'Done editing' : 'Edit rooms'}</button>
        {editMode && <>
            <button type="button" className="btn btn-sm btn-light" disabled={!canUndo} onClick={undo}>Undo</button>
            <button type="button" className="btn btn-sm btn-danger" disabled={!floor || !room}
                onClick={() => { if (floor && room) deleteRoom(floor, room); }}>Delete {room || 'room'}</button>
        </>}
    </div>;
}

export default EditBar;
