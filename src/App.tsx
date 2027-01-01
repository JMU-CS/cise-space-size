import { useCallback, useEffect, useMemo, useState } from 'react'
import './App.css'

import {
  DockviewReact,
  themeLight,
  type DockviewReadyEvent,
} from 'dockview';
import React from 'react';

import 'bootstrap/dist/css/bootstrap.min.css';
import FloorPlan from './FloorPlan';
import Controls from './Controls';
import FloorTable from './FloorTable';
import StoragePanel from './StoragePanel';
import { EditContext, LABEL_PALETTE, PALETTE, withColors, type Brush, type EditState } from './stewards';
import { applyChanges, mergeChanges, type Changes } from './annotations';
import { StorageContext, useStorage, type Base } from './storage/useStorage';
import type { Config, Floor, Room, SpaceData } from './types';

/** Unsaved edits, layered over whatever was last loaded or saved. */
const EDITS_KEY = 'CISE_EDITS';
const OLD_EDITS_KEY = 'CISE_STEWARD_EDITS'; // room -> steward ids, before labels were editable

function loadEdits(): Changes {
  try {
    const saved = localStorage.getItem(EDITS_KEY);
    if (saved) return JSON.parse(saved);
    const old: Record<string, Record<string, string[]>> = JSON.parse(localStorage.getItem(OLD_EDITS_KEY) ?? '{}');
    const edits: Changes = {};
    for (const [floor, rooms] of Object.entries(old)) {
      edits[floor] = Object.fromEntries(Object.entries(rooms).map(([room, stewards]) => [room, { stewards }]));
    }
    return edits;
  } catch {
    return {};
  }
}

/** The app's data with the rooms of another space.json; the floor images stay the ones shipped with the app. */
function withRooms(data: SpaceData, from: SpaceData): SpaceData {
  return {
    ...data,
    floors: Object.fromEntries(Object.entries(data.floors).map(([id, floor]) =>
      [id, { ...floor, spaces: from.floors[id]?.spaces ?? floor.spaces }])),
  };
}

/** How many unsaved changes can be taken back. */
const MAX_UNDO = 100;

const components = {
  controls: Controls,
  storage: StoragePanel,
  floorplan: FloorPlan,
  floortable: FloorTable,
};

const floorPanelId = (floorId: string) => `floor_${floorId}`;

const ResizeDockview = (props: { theme?: string, floors?: { [key: string]: Floor },
  currentFloor: string, setCurrentFloor: React.Dispatch<React.SetStateAction<string>>, currentRoom: string, setCurrentRoom: React.Dispatch<React.SetStateAction<string>>}) => {
  const [api, setApi] = React.useState<DockviewReadyEvent['api'] | null>(null);
  const { floors, currentFloor, setCurrentFloor, currentRoom, setCurrentRoom } = props;
  // read by the tab-change listener, which is registered once and would otherwise see a stale floor
  const currentFloorRef = React.useRef(currentFloor);
  currentFloorRef.current = currentFloor;

  const onReady = (event: DockviewReadyEvent) => {
    setApi(event.api);

    event.api.addPanel({
      id: 'controls',
      component: 'controls',
      title: 'Controls',
      params: { floors, currentFloor, setCurrentFloor, setCurrentRoom, currentRoom },
    });

    event.api.addPanel({
      id: 'storage',
      component: 'storage',
      title: 'Save & Sync',
      position: { direction: 'within', referencePanel: 'controls' },
      inactive: true,
    });

    event.api.addPanel({
      id: 'floorplan',
      component: 'floorplan',
      title: 'Floor Plan',
      position: { direction: 'right', referencePanel: 'controls' },
      params: { floors, currentFloor, setCurrentRoom, currentRoom },
    });

    // switching floor tabs switches the floor shown in the plan
    event.api.onDidActivePanelChange(panel => {
      if (panel?.id.startsWith('floor_')) {
        const id = panel.id.slice('floor_'.length);
        if (id !== currentFloorRef.current) {
          setCurrentFloor(id);
          setCurrentRoom('');
        }
      }
    });
  };

  // one tab per floor, below the controls; created once the floor data has loaded
  React.useEffect(() => {
    if (!api || !floors) return;
    let previous: string | undefined;
    let created = false;
    for (const id of Object.keys(floors).sort()) {
      if (api.getPanel(floorPanelId(id))) { previous = floorPanelId(id); continue; }
      api.addPanel({
        id: floorPanelId(id),
        component: 'floortable',
        title: floors[id].title ?? `Floor ${id}`,
        position: previous
          ? { referencePanel: previous, direction: 'within' }
          : { referencePanel: 'controls', direction: 'below' },
        params: { floorId: id, floors, currentFloor, setCurrentRoom, currentRoom },
        inactive: true,
      });
      previous = floorPanelId(id);
      created = true;
    }
    if (created) api.getPanel('controls')?.group.api.setSize({ height: 380 });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [api, floors]);

  React.useEffect(() => {
    if (!api || !floors) return;
    const floorTitle = floors[currentFloor]?.title ?? `Floor ${currentFloor}`;
    const plan = api.getPanel('floorplan');
    plan?.api.updateParameters({ floors, currentFloor, currentRoom, setCurrentRoom });
    plan?.api.setTitle(`Floor Plan: ${floorTitle}`);
    api.getPanel('controls')?.api.updateParameters({ floors, currentFloor, setCurrentFloor, currentRoom, setCurrentRoom });
    for (const id of Object.keys(floors)) {
      api.getPanel(floorPanelId(id))?.api.updateParameters({ floorId: id, floors, currentFloor, currentRoom, setCurrentRoom });
    }
    // keep the floor tabs in step when the floor is changed from the controls
    const tab = api.getPanel(floorPanelId(currentFloor));
    if (tab && tab.group.activePanel?.id !== tab.id) {
      tab.api.setActive();
    }
  }, [api, floors, currentFloor, setCurrentFloor, currentRoom, setCurrentRoom]);

  return (
    <DockviewReact
      theme={themeLight}
      onReady={onReady}
      components={components}
    />
  );
};

// export default ResizeDockview;

function App() {
  const [data, setData] = useState<SpaceData | null>(null)
  const [config, setConfig] = useState<Config | null>(null)
  const [currentFloor, setCurrentFloor] = useState<string>("1")
  const [currentRoom, setCurrentRoom] = useState<string>("")
  const [brush, setBrushOnly] = useState<Brush | null>(null)
  const [editMode, setEditModeOnly] = useState(false)
  // clicking a room either paints it or selects it for editing, so only one of these is on at a time
  const setBrush = useCallback((b: Brush | null) => {
    setBrushOnly(b);
    if (b) setEditModeOnly(false);
  }, [])
  const setEditMode = useCallback((on: boolean) => {
    setEditModeOnly(on);
    if (on) setBrushOnly(null);
  }, [])
  const [hoverSteward, setHoverSteward] = useState<string | null>(null)
  // what was last loaded or saved (GitHub or Solid); null means as in space.json
  const [base, setBase] = useState<Base | null>(null)
  // unsaved edits, and what they were before each change
  const [{ edits, past }, setHistory] = useState<{ edits: Changes; past: Changes[] }>(() => ({ edits: loadEdits(), past: [] }))
  const changeEdits = useCallback((change: (edits: Changes) => Changes) => setHistory(h => {
    const edits = change(h.edits);
    return edits === h.edits ? h : { edits, past: [...h.past, h.edits].slice(-MAX_UNDO) };
  }), [])
  const undo = useCallback(() => setHistory(h => (h.past.length ? { edits: h.past[h.past.length - 1], past: h.past.slice(0, -1) } : h)), [])

  useEffect(() => {
    fetch("assets/space.json")
      .then(r => r.json())
      .then(d => setData(d))
    fetch("assets/config.json")
      .then(r => r.json())
      .then(c => setConfig(c))
  }, [])

  useEffect(() => {
    localStorage.setItem(EDITS_KEY, JSON.stringify(edits));
    localStorage.removeItem(OLD_EDITS_KEY);
  }, [edits]);

  const stewards = useMemo(() => withColors(config?.stewards, PALETTE), [config]);
  const labels = useMemo(() => withColors(config?.labels, LABEL_PALETTE), [config]);
  const stewardById = useMemo(() => Object.fromEntries(stewards.map(st => [st.id, st])), [stewards]);
  const labelById = useMemo(() => Object.fromEntries(labels.map(lb => [lb.id, lb])), [labels]);

  // space.json -> saved changes -> this browser's unsaved edits
  const { current, unsaved } = useMemo(() => {
    if (!data) return { current: null, unsaved: 0 };
    const saved = applyChanges(base?.data ? withRooms(data, base.data) : data, base?.changes).data;
    const { data: current, changed } = applyChanges(saved, edits);
    return { current, unsaved: changed };
  }, [data, base, edits]);
  const floors = current?.floors;

  const patchRoom = useCallback((floor: string, room: string, fields: Partial<Room>) => changeEdits(prev =>
    // null: deleted in the meantime
    prev[floor]?.[room] === null ? prev : mergeChanges(prev, { [floor]: { [room]: fields } })), [changeEdits]);

  const deleteRoom = useCallback((floor: string, room: string) => {
    changeEdits(prev => mergeChanges(prev, { [floor]: { [room]: null } }));
    setCurrentRoom(cur => (cur === room ? '' : cur));
  }, [changeEdits]);

  const renameRoom = useCallback((floor: string, from: string, typed: string): string | null => {
    const to = typed.trim();
    const spaces = floors?.[floor]?.spaces;
    const room = spaces?.[from];
    if (!room || to === from) return null;
    if (!to) return `Room ${from} needs a number.`;
    if (spaces[to]) return `There's already a room ${to} on this floor.`;
    changeEdits(prev => mergeChanges(prev, { [floor]: { [from]: null, [to]: { ...room, number: to } } }));
    setCurrentRoom(cur => (cur === from ? to : cur));
    return null;
  }, [floors, changeEdits]);

  useEffect(() => {
    if (!editMode) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof Element && e.target.closest('input, textarea, select')) return;
      if ((e.key === 'Delete' || e.key === 'Backspace') && floors?.[currentFloor]?.spaces[currentRoom]) {
        e.preventDefault();
        deleteRoom(currentFloor, currentRoom);
      } else if ((e.metaKey || e.ctrlKey) && !e.shiftKey && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        undo();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [editMode, floors, currentFloor, currentRoom, deleteRoom, undo]);

  const paintRoom = useCallback((floor: string, room: string) => {
    if (!brush) return;
    const space = floors?.[floor]?.spaces[room];
    if (!space) return;
    const change = brush.kind === 'steward'
      ? { stewards: brush.id ? [brush.id] : [] }
      : {
        labels: (space.labels ?? []).includes(brush.id)
          ? (space.labels ?? []).filter(l => l !== brush.id)
          : [...(space.labels ?? []), brush.id],
      };
    patchRoom(floor, room, change);
  }, [brush, floors, patchRoom]);

  const storage = useStorage({
    data, config, current, unsaved,
    pending: useMemo(() => mergeChanges(base?.changes, edits), [base, edits]),
    setBase,
    clearEdits: useCallback(() => setHistory({ edits: {}, past: [] }), []),
  });

  const editState = useMemo<EditState>(() => ({
    stewards, stewardById, labels, labelById, brush, setBrush, hoverSteward, setHoverSteward, paintRoom,
    editMode, setEditMode, patchRoom, renameRoom, deleteRoom, undo, canUndo: past.length > 0,
  }), [stewards, stewardById, labels, labelById, brush, setBrush, hoverSteward, paintRoom,
    editMode, setEditMode, patchRoom, renameRoom, deleteRoom, undo, past.length]);

  return (
    <StorageContext.Provider value={storage}>
      <EditContext.Provider value={editState}>
        <ResizeDockview theme="dockview-theme-light" floors={floors} currentFloor={currentFloor} setCurrentFloor={setCurrentFloor} currentRoom={currentRoom} setCurrentRoom={setCurrentRoom} />
      </EditContext.Provider>
    </StorageContext.Provider>
  )
}

export default App
