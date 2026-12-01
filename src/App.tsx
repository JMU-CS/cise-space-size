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
import { applyAnnotations, type Annotations, type Edits } from './annotations';
import { StorageContext, useStorage } from './storage/useStorage';
import type { Config, Floor, SpaceData } from './types';

/** Unsaved steward/label edits, layered over whatever was last loaded or saved. */
const EDITS_KEY = 'CISE_EDITS';
const OLD_EDITS_KEY = 'CISE_STEWARD_EDITS'; // room -> steward ids, before labels were editable

function loadEdits(): Edits {
  try {
    const saved = localStorage.getItem(EDITS_KEY);
    if (saved) return JSON.parse(saved);
    const old: Record<string, Record<string, string[]>> = JSON.parse(localStorage.getItem(OLD_EDITS_KEY) ?? '{}');
    const edits: Edits = {};
    for (const [floor, rooms] of Object.entries(old)) {
      edits[floor] = Object.fromEntries(Object.entries(rooms).map(([room, stewards]) => [room, { stewards }]));
    }
    return edits;
  } catch {
    return {};
  }
}

const components = {
  controls: Controls,
  storage: StoragePanel,
  floorplan: FloorPlan,
  floortable: FloorTable,
};

const floorPanelId = (floorId: string) => `floor_${floorId}`;

const ResizeDockview = (props: { theme?: string, floors?: { [key: string]: Floor }, editMode: boolean,
  currentFloor: string, setCurrentFloor: React.Dispatch<React.SetStateAction<string>>, currentRoom: string, setCurrentRoom: React.Dispatch<React.SetStateAction<string>>}) => {
  const [api, setApi] = React.useState<DockviewReadyEvent['api'] | null>(null);
  const { floors, currentFloor, setCurrentFloor, currentRoom, setCurrentRoom } = props;
  // read by the tab-change listener, which is registered once and would otherwise see a stale floor
  const currentFloorRef = React.useRef(currentFloor);
  currentFloorRef.current = currentFloor;
  // the controls group is taller while editing or while the Save & Sync tab is showing
  const [storageShown, setStorageShown] = React.useState(false);
  const tall = props.editMode || storageShown;
  const tallRef = React.useRef(tall);
  tallRef.current = tall;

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

    event.api.onDidActivePanelChange(panel => {
      if (panel?.id === 'storage') setStorageShown(true);
      else if (panel?.id === 'controls') setStorageShown(false);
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
    if (created) api.getPanel('controls')?.group.api.setSize({ height: tallRef.current ? 380 : 195 });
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

  React.useEffect(() => {
    api?.getPanel('controls')?.group.api.setSize({ height: tall ? 380 : 195 });
  }, [api, tall]);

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
  const [editMode, setEditMode] = useState(false)
  const [brush, setBrush] = useState<Brush | null>(null)
  // stewards and labels from the last load or save (GitHub or Solid); null means as in space.json
  const [base, setBase] = useState<Annotations | null>(null)
  const [edits, setEdits] = useState<Edits>(loadEdits)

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

  // space.json -> saved stewards/labels -> this browser's unsaved edits
  const { current, unsaved } = useMemo(() => {
    if (!data) return { current: null, unsaved: 0 };
    const saved = applyAnnotations(data, base).data;
    const { data: current, changed } = applyAnnotations(saved, edits);
    return { current, unsaved: changed };
  }, [data, base, edits]);
  const floors = current?.floors;

  const paintRoom = useCallback((floor: string, room: string) => {
    if (!editMode || !brush) return;
    const space = floors?.[floor]?.spaces[room];
    if (!space) return;
    const change = brush.kind === 'steward'
      ? { stewards: brush.id ? [brush.id] : [] }
      : {
        labels: (space.labels ?? []).includes(brush.id)
          ? (space.labels ?? []).filter(l => l !== brush.id)
          : [...(space.labels ?? []), brush.id],
      };
    setEdits(prev => ({ ...prev, [floor]: { ...prev[floor], [room]: { ...prev[floor]?.[room], ...change } } }));
  }, [editMode, brush, floors]);

  const storage = useStorage({
    data, config, current, unsaved,
    setBase,
    clearEdits: useCallback(() => setEdits({}), []),
  });

  const editState = useMemo<EditState>(() => ({
    stewards, stewardById, labels, labelById, editMode, setEditMode, brush, setBrush, paintRoom,
  }), [stewards, stewardById, labels, labelById, editMode, brush, paintRoom]);

  return (
    <StorageContext.Provider value={storage}>
      <EditContext.Provider value={editState}>
        <ResizeDockview theme="dockview-theme-light" floors={floors} editMode={editMode} currentFloor={currentFloor} setCurrentFloor={setCurrentFloor} currentRoom={currentRoom} setCurrentRoom={setCurrentRoom} />
      </EditContext.Provider>
    </StorageContext.Provider>
  )
}

export default App
