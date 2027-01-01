import { useState, useEffect, useCallback, useRef } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { PartData, PartsDataResponse, PartTrackLfo } from '../context/ProjectsContext';
import { TrackBadge } from './TrackBadge';
import { ALL_MIDI_TRACKS } from './TrackSelector';
import { WriteStatus, writeStatus } from '../types/writeStatus';
import { RotaryKnob } from './RotaryKnob';
import {
  ctrlSwitch, fieldSpec, clampToSpec, formatSpecValue, parseSpecValue, stepInSpec,
  machineTypesForTrack, MachineType,
  machineParamLabels, machineParamFields, machineSetupLabels, machineSetupFields,
  TRACK_LEVEL_SPEC,
} from '../utils/partFieldSpecs';
import { PositionBar, WaveGlyph, WheelStepper } from './ParamWidgets';
import { useWheelStep } from '../utils/wheelStep';
import { usePartCommits, PartSaveControls } from './PartSaveControls';
import {
  fieldHelp, helpTitle, pageHelp, sectionHelp, machineHelp, LEVEL_HELP,
} from '../utils/partFieldHelp';
import { formatFxType, getFxMainLabels, getFxSetupLabels, FX_TYPES, fxTypesForSlot } from '../utils/fxLabels';
import { fxDefaults } from '../utils/fxDefaults';
import { fieldPath } from '../utils/partLocks';
import { SlotPickerModal } from './SlotPickerModal';
import LfoDesignWindow, { LfoSave } from './LfoDesignWindow';
import { LfoShape, waveformPoints, shareFileName } from '../utils/lfoDesign';
import type { WriteHistory } from './WriteHistoryControls';
import './PartsPanel.css';

interface PartsPanelProps {
  projectPath: string;
  bankId: string;
  bankName: string;
  partNames: string[];  // Array of 4 part names
  selectedTrack?: number;  // 0-7 for T1-T8, 8-15 for M1-M8, -1 for all audio, -2 for all MIDI, undefined = show all audio
  initialActivePart?: number;  // Optional initial active part index (0-3)
  isEditMode?: boolean;  // Global edit mode toggle
  sharedPageIndex?: number;  // Optional shared page index for unified tab selection across banks
  onSharedPageChange?: (index: number) => void;  // Optional callback for shared page change
  sharedLfoTab?: LfoTabType;  // Optional shared LFO tab for unified LFO tab selection across banks
  onSharedLfoTabChange?: (tab: LfoTabType) => void;  // Optional callback for shared LFO tab change
  sharedActivePartIndex?: number;  // Optional shared active part index (persists across bank changes)
  onSharedActivePartChange?: (index: number) => void;  // Optional callback for shared active part change
  onWriteStatusChange?: (status: WriteStatus) => void;  // Optional callback to report write status to parent
  /**
   * A track was pointed at a different Sample Slot, and the save landed.
   *
   * Only this changes which slots are played, so only this needs the Usage badges
   * recomputed - every other Part edit leaves usage untouched, and recomputing on a
   * knob turn would rescan the Set for nothing.
   */
  onSlotAssignmentSaved?: () => void;
  /** Bumped when the bank was rewritten underneath us, so it is read again. */
  reloadKey?: number;
  /** Go to param from the diffs window: show where one of these values is edited. */
  onGoToParam?: (partIndex: number, paths: string[]) => void;
  /**
   * A track was switched to a different machine.
   *
   * The track selector names each track after its machine, and that name is read once
   * when the bank loads - without this it would keep saying Flex until the next bank
   * or Part change.
   */
  onMachineTypeChanged?: (trackId: number, machineType: string) => void;
  /**
   * A sample left the pool, so the slot lists and the usage counts both need rereading.
   *
   * Un-assigning from a pool with no free slot is the one thing in this panel that
   * edits the pool rather than the bank.
   */
  onPoolChanged?: () => void;
  /** The project's Sample Slots, so a Static/Flex track can be pointed at another one. */
  sampleSlots?: { static_slots: SlotChoice[]; flex_slots: SlotChoice[] };
  /** The project's undo stack, so the LFO design window can offer Undo and Redo. */
  writeHistory?: WriteHistory;
  /** Backs a bank up before its first write of this Edit mode session. */
  backUpBank?: (bankId: string) => Promise<void>;
}

/** The little a slot selector needs to know about a Sample Slot. */
export interface SlotChoice {
  slot_id: number;   // 1-based, as the file and the device number them
  path: string | null;
}

type AudioPageType = 'ALL' | 'SRC' | 'AMP' | 'LFO' | 'FX1' | 'FX2' | 'REC';
type MidiPageType = 'ALL' | 'NOTE' | 'ARP' | 'LFO' | 'CTRL1' | 'CTRL2';
type LfoTabType = 'LFO1' | 'LFO2' | 'LFO3' | 'DESIGN';

export default function PartsPanel({
  projectPath,
  bankId,
  bankName,
  partNames,
  selectedTrack,
  initialActivePart,
  isEditMode = false,
  sharedPageIndex,
  onSharedPageChange,
  sharedLfoTab,
  onSharedLfoTabChange,
  sharedActivePartIndex,
  onSharedActivePartChange,
  onWriteStatusChange,
  onSlotAssignmentSaved,
  onMachineTypeChanged,
  onPoolChanged,
  sampleSlots,
  reloadKey,
  onGoToParam,
  writeHistory,
  backUpBank,
}: PartsPanelProps) {
  const [partsData, setPartsData] = useState<PartData[]>([]);
  // Open Sample Slot picker: which track of which Part it is assigning, and its pool
  const [slotPicker, setSlotPicker] = useState<{
    partId: number; trackId: number; pool: 'Static' | 'Flex'; current: number;
  } | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  // Unified page index: -1=ALL, 0=SRC/NOTE, 1=AMP/ARP, 2=LFO, 3=FX1/CTRL1, 4=FX2/CTRL2
  const [localPageIndex, setLocalPageIndex] = useState<number>(-1);
  const [localActivePartIndex, setLocalActivePartIndex] = useState<number>(initialActivePart ?? 0);
  const [localLfoTab, setLocalLfoTab] = useState<LfoTabType>('LFO1');

  // Reload / Save / Save All, shared with the Scenes editor - scene data lives in the
  // Part, so both write the same two copies the device keeps and need the same buttons
  const commits = usePartCommits<PartData>({
    projectPath, bankId, partNames, onWriteStatusChange, goTo: onGoToParam,
    onReloaded: (partIndex, part) => {
      // Reload and Revert can move a track's slot or machine without the editor having
      // been the one to do it, and the page keeps what it shows of both
      const before = partsDataRef.current[partIndex];
      setPartsData(prev => {
        const next = [...prev];
        next[partIndex] = part;
        return next;
      });
      if (!before) return;
      const slotMoved = part.machines.some((m, i) =>
        m.static_slot_id !== before.machines[i]?.static_slot_id
        || m.flex_slot_id !== before.machines[i]?.flex_slot_id);
      if (slotMoved) onSlotAssignmentSaved?.();
      // The page keeps the machine types of the Part on screen only
      if (partIndex !== activePartIndex) return;
      part.machines.forEach((m, i) => {
        if (m.machine_type !== before.machines[i]?.machine_type) {
          onMachineTypeChanged?.(i, m.machine_type);
        }
      });
    },
    onError: setError,
    reloadKey,
    flush: () => flushPartSaveRef.current(),
    backUpBank,
  });
  const { modifiedPartIds, markModified, adoptBankState, refreshLocks, writeBank } = commits;
  // Reached through a ref by the project page, which asks for a re-read after an undo
  const loadPartsDataRef = useRef<(() => void) | null>(null);

  // The LFO design window: which Part, section and track it edits. Its shape is read
  // from partsData on every render, so a reload (Undo, Redo) shows the restored one.
  const [lfoWindow, setLfoWindow] = useState<{
    partId: number; section: 'lfos' | 'midi_lfos'; trackId: number;
  } | null>(null);

  // Ref for debouncing save operations (prevents rapid saves during keyboard input)
  const saveDebounceRef = useRef<{ timer: ReturnType<typeof setTimeout> | null; partId: number | null; what: string }>({ timer: null, partId: null, what: '' });
  // usePartCommits is called above the save helpers, so it reaches the flush through this
  const flushPartSaveRef = useRef<() => Promise<void>>(async () => {});

  // Ref to always access latest partsData (avoids stale closure issues in debounced callbacks)
  const partsDataRef = useRef<PartData[]>(partsData);

  // Use shared page index if provided (All banks mode), otherwise use local state
  const activePageIndex = sharedPageIndex !== undefined ? sharedPageIndex : localPageIndex;
  const setActivePageIndex = onSharedPageChange !== undefined ? onSharedPageChange : setLocalPageIndex;

  // Use shared LFO tab if provided, otherwise use local state
  const activeLfoTab = sharedLfoTab !== undefined ? sharedLfoTab : localLfoTab;
  const setActiveLfoTab = onSharedLfoTabChange !== undefined ? onSharedLfoTabChange : setLocalLfoTab;

  // Use shared active part index if provided (persists across bank changes), otherwise use local state
  const activePartIndex = sharedActivePartIndex !== undefined ? sharedActivePartIndex : localActivePartIndex;
  const setActivePartIndex = onSharedActivePartChange !== undefined ? onSharedActivePartChange : setLocalActivePartIndex;

  // The saved copy of the Part on screen, so a field that differs from it can say what
  // Save and Reload would overwrite. Only read while that Part holds edits and has one.
  const [savedPart, setSavedPart] = useState<PartData | null>(null);
  const comparing = isEditMode && modifiedPartIds.has(activePartIndex)
    && commits.partsSavedState[activePartIndex] === 1;
  const { readCopies } = commits;
  useEffect(() => {
    if (!comparing) {
      setSavedPart(null);
      return;
    }
    let live = true;
    readCopies(activePartIndex).then(
      copies => live && setSavedPart(copies.saved?.part ?? null),
      () => live && setSavedPart(null),
    );
    return () => { live = false; };
  }, [comparing, activePartIndex, readCopies, reloadKey]);

  /** What the saved copy holds for a field, or undefined when nothing is compared. */
  const savedValueOf = (
    partId: number, section: keyof PartData, trackId: number, field: string,
  ): number | string | undefined => {
    if (savedPart?.part_id !== partId) return undefined;
    const entry = (savedPart[section] as unknown as Record<string, unknown>[])[trackId];
    const value = field.split('.')
      .reduce<unknown>((at, key) => (at as Record<string, unknown> | undefined)?.[key], entry);
    return typeof value === 'number' || typeof value === 'string' ? value : undefined;
  };

  /**
   * What lets the right-click menu find a value, and the lock mark show: the value's key,
   * and a flag when it is locked. Edit mode only, like the menu itself.
   */
  const lockAttrs = (
    partId: number, section: keyof PartData, trackId: number, field: string,
  ): { 'data-lock-path'?: string; 'data-locked'?: string } => {
    if (!isEditMode) return {};
    const path = fieldPath(section, trackId, field);
    return {
      'data-lock-path': path,
      ...(commits.locks[partId]?.includes(path) ? { 'data-locked': '' } : {}),
    };
  };

  // Determine if selected track is MIDI (tracks 8-15 or ALL_MIDI_TRACKS) or Audio (tracks 0-7 or ALL_AUDIO_TRACKS)
  const isMidiTrack = selectedTrack !== undefined && (selectedTrack >= 8 || selectedTrack === ALL_MIDI_TRACKS);

  // L opens or closes the LFO design window of the selected track: T1 (or M1) while every
  // track is on screen. View and Edit mode alike, as the preview opens it in both.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.key !== 'l' && e.key !== 'L') || e.ctrlKey || e.metaKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      if (target?.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target?.tagName ?? '')) return;
      // ponytail: as D does, it waits for a single bank's Parts on screen; with All Banks
      // every panel would open its own window. Route it through the selected bank if needed.
      if (document.querySelectorAll('.parts-page-tabs').length !== 1) return;
      if (lfoWindow) {
        e.preventDefault();
        setLfoWindow(null);
        return;
      }
      // Another window is open, and the key is not for the page behind it
      if (document.querySelector('.modal-overlay')) return;
      const part = partsDataRef.current[activePartIndex];
      if (!part) return;
      e.preventDefault();
      setLfoWindow({
        partId: part.part_id,
        section: isMidiTrack ? 'midi_lfos' : 'lfos',
        trackId: selectedTrack !== undefined && selectedTrack >= 0 ? selectedTrack % 8 : 0,
      });
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [lfoWindow, activePartIndex, isMidiTrack, selectedTrack]);

  // Derive the actual page type based on whether we're viewing Audio or MIDI tracks
  const activeAudioPage: AudioPageType = activePageIndex === -1 ? 'ALL' : (['SRC', 'AMP', 'LFO', 'FX1', 'FX2', 'REC'][activePageIndex] as AudioPageType);
  const activeMidiPage: MidiPageType = activePageIndex === -1 ? 'ALL' : (['NOTE', 'ARP', 'LFO', 'CTRL1', 'CTRL2'][activePageIndex] as MidiPageType);

  // The strip of pages is one control, so the wheel runs through it anywhere over the
  // strip rather than only over a tab. ALL is -1 and sits before the first page; a MIDI
  // track has one page fewer, so the top end follows the track.
  const lastPageIndex = isMidiTrack ? 4 : 5;
  const pageTabsWheelRef = useWheelStep(
    (by: 1 | -1) => setActivePageIndex(
      Math.min(lastPageIndex, Math.max(-1, activePageIndex + by)),
    ),
    null,
  );

  // Always use partsData directly - we edit in place and auto-save
  const activePartsData = partsData;

  // reloadKey changes when the files were rewritten underneath us, by an undo. The
  // Part is read again in place: remounting would re-read too, but it would also
  // throw away which page tab is open, which has nothing to do with the write.
  useEffect(() => {
    loadPartsData();
  }, [projectPath, bankId, reloadKey]);

  // Keep partsDataRef in sync with partsData state
  useEffect(() => {
    partsDataRef.current = partsData;
  }, [partsData]);

  const loadPartsData = async () => {
    try {
      setLoading(true);
      setError(null);
      const response = await invoke<PartsDataResponse>('load_parts_data', {
        path: projectPath,
        bankId: bankId
      });
      setPartsData(response.parts);
      adoptBankState(response.parts_edited_bitmask, response.parts_saved_state);
    } catch (err) {
      console.error('Failed to load parts data:', err);
      setError(err as string);
    } finally {
      setLoading(false);
    }
  };
  loadPartsDataRef.current = loadPartsData;

  /**
   * Writes a Part to parts.unsaved from the latest state, rather than from a snapshot
   * closed over when the write was queued.
   */
  const persistPart = useCallback(async (partId: number, what: string) => {
    const partToSave = partsDataRef.current.find(p => p.part_id === partId);
    if (!partToSave) {
      console.error('[PartsPanel] Part not found at save time:', partId);
      return;
    }
    console.log('[PartsPanel] Debounced save - saving part', partId, what);
    try {
      await writeBank('save_parts', { partsData: [partToSave] });
      console.log('[PartsPanel] Auto-saved part', partId, 'to parts.unsaved');
      const partName = partNames[partId] || `Part ${partId + 1}`;
      onWriteStatusChange?.(writeStatus.success(`Part ${partName} saved as *`));
      setTimeout(() => onWriteStatusChange?.(writeStatus.idle()), 2000);
      // The write may have turned a locked value back to the saved one
      refreshLocks();
    } catch (err) {
      console.error('Failed to auto-save part:', err);
      onWriteStatusChange?.(writeStatus.error('Auto-save failed'));
      setTimeout(() => onWriteStatusChange?.(writeStatus.idle()), 3000);
    }
  }, [writeBank, partNames, onWriteStatusChange, refreshLocks]);

  /**
   * Writes the edit still waiting out its delay, and resolves once it is in the file.
   * Reload, Revert and Lock work on the file, and the panel replaces its Part with what
   * they return: a pending edit would either be written over them afterwards or be
   * lost with the Part it was made on.
   */
  const flushPartSave = useCallback(async () => {
    const pending = saveDebounceRef.current;
    if (!pending.timer || pending.partId === null) return;
    clearTimeout(pending.timer);
    pending.timer = null;
    await persistPart(pending.partId, pending.what);
  }, [persistPart]);
  flushPartSaveRef.current = flushPartSave;

  // Generic function to update a parameter value and auto-save to parts.unsaved
  /**
   * Marks the Part as modified and queues the debounced write to parts.unsaved.
   *
   * Split out of updatePartParam because changing a track's machine rewrites a dozen
   * fields in one go: calling the single-field path once per field would read a stale
   * snapshot each time and only the last write would survive.
   */
  const queuePartSave = useCallback((partId: number, what: string) => {
    markModified(partId);

    if (saveDebounceRef.current.timer) {
      clearTimeout(saveDebounceRef.current.timer);
    }
    onWriteStatusChange?.(writeStatus.writing());

    saveDebounceRef.current.timer = setTimeout(() => {
      saveDebounceRef.current.timer = null;
      void persistPart(partId, what);
    }, 500);

    saveDebounceRef.current.partId = partId;
    saveDebounceRef.current.what = what;
  }, [markModified, onWriteStatusChange, persistPart]);

  const updatePartParam = useCallback(<T extends keyof PartData>(
    partId: number,
    section: T,
    trackId: number,
    field: string,
    value: number
  ) => {
    // Build the updated part data synchronously from current state
    const partIndex = partsData.findIndex(p => p.part_id === partId);
    if (partIndex === -1) {
      console.error('[PartsPanel] Part not found:', partId);
      return;
    }

    // Deep clone and update the part
    const updatedPart = JSON.parse(JSON.stringify(partsData[partIndex])) as PartData;
    const sectionArray = updatedPart[section] as unknown[];
    const track = sectionArray[trackId] as Record<string, unknown> | undefined;
    if (!track) {
      console.error('[PartsPanel] Track not found:', trackId);
      return;
    }
    // Support nested field paths (e.g., "machine_params.ptch")
    if (field.includes('.')) {
      const [parent, child] = field.split('.');
      const parentObj = track[parent] as Record<string, unknown> | undefined;
      if (parentObj) {
        parentObj[child] = value;
      }
    } else {
      track[field] = value;
    }

    // Update local state
    setPartsData(prev => {
      const newData = [...prev];
      newData[partIndex] = updatedPart;
      return newData;
    });

    queuePartSave(partId, `${String(section)}.${field}`);
  }, [partsData, queuePartSave]);

  // QPL edits waiting out their delay, by track, with the value to go back to if one fails
  const qplWrites = useRef<Record<number, { timer: ReturnType<typeof setTimeout>; before: number }>>({});

  /**
   * Sets a track's QPL, the one recorder setting the device keeps in the project: it is the
   * same in every Part and every bank, so each panel on screen follows (see onQpl below).
   *
   * No markModified: there is nothing here for Save or Reload Part to do with it.
   */
  const setQpl = useCallback((trackId: number, quant: number) => {
    const show = (value: number) => window.dispatchEvent(
      new CustomEvent('recorder-qpl', { detail: { trackId, qpl: value } }));
    const waiting = qplWrites.current[trackId];
    clearTimeout(waiting?.timer);
    const before = waiting?.before ?? partsDataRef.current[0].recorders[trackId].qpl;
    show(quant);
    onWriteStatusChange?.(writeStatus.writing());
    qplWrites.current[trackId] = {
      before,
      timer: setTimeout(() => {
        delete qplWrites.current[trackId];
        invoke('save_recorder_qpl', { path: projectPath, track: trackId, quant }).then(
          () => onWriteStatusChange?.(writeStatus.success(`T${trackId + 1} QPL saved in the project`)),
          err => {
            console.error('Failed to save QPL:', err);
            show(before);
            onWriteStatusChange?.(writeStatus.error('Save failed'));
          },
        ).then(() => setTimeout(() => onWriteStatusChange?.(writeStatus.idle()), 2000));
      }, 500),
    };
  }, [projectPath, onWriteStatusChange]);

  useEffect(() => {
    const onQpl = (e: Event) => {
      const { trackId, qpl } = (e as CustomEvent<{ trackId: number; qpl: number }>).detail;
      setPartsData(prev => prev.map(part => ({
        ...part,
        recorders: part.recorders.map((rec, i) => (i === trackId ? { ...rec, qpl } : rec)),
      })));
    };
    window.addEventListener('recorder-qpl', onQpl);
    return () => window.removeEventListener('recorder-qpl', onQpl);
  }, []);

  /**
   * Switches a track's machine, and resets that track's SRC pages to the new one's
   * defaults.
   *
   * The six MAIN and six SETUP slots are shared storage that each machine reads
   * differently, so a byte left behind by the old machine lands on a parameter it was
   * never meant for - the start point of a sample becomes a Pickup machine's playback
   * direction. Each field the new machine uses goes to that machine's own default;
   * a field it does not use is left alone, so switching back finds it as it was.
   *
   * Nothing outside SRC is touched. The AMP, LFO, effect and recorder pages belong to
   * the track rather than to its machine, and both sample slots are kept so a track
   * switched from Flex to Static still points where it did.
   */
  const changeMachineType = useCallback((
    partId: number,
    trackId: number,
    nextType: MachineType,
  ) => {
    setPartsData(prev => {
      const partIndex = prev.findIndex(p => p.part_id === partId);
      if (partIndex === -1) return prev;

      const updatedPart = JSON.parse(JSON.stringify(prev[partIndex])) as PartData;
      const machine = updatedPart.machines[trackId];
      if (!machine || machine.machine_type === nextType) return prev;

      machine.machine_type = nextType;
      for (const group of ['machine_params', 'machine_setup'] as const) {
        const values = machine[group] as unknown as Record<string, number | null>;
        for (const name of Object.keys(values)) {
          const spec = fieldSpec(`${group}.${name}`, nextType);
          if (spec) values[name] = spec.default;
        }
      }

      const newData = [...prev];
      newData[partIndex] = updatedPart;
      return newData;
    });

    queuePartSave(partId, `machine type -> ${nextType}`);
    onMachineTypeChanged?.(trackId, nextType);
  }, [queuePartSave, onMachineTypeChanged]);

  /**
   * Loads a different effect into one of the track's two effect blocks, and sets its
   * twelve parameters to what the device writes when it loads that effect.
   *
   * The device resets them - a block holds one set of twelve bytes, not one per effect,
   * so without the reset a reverb's decay time would arrive as a phaser's centre
   * frequency. See `fxDefaults` for the values, which OFF has as well.
   */
  const changeFxType = useCallback((
    partId: number,
    trackId: number,
    slot: 'fx1' | 'fx2',
    nextType: number,
  ) => {
    setPartsData(prev => {
      const partIndex = prev.findIndex(p => p.part_id === partId);
      if (partIndex === -1) return prev;

      const updatedPart = JSON.parse(JSON.stringify(prev[partIndex])) as PartData;
      const fx = updatedPart.fxs[trackId] as unknown as Record<string, number>;
      if (!fx) return prev;
      fx[`${slot}_type`] = nextType;

      const defaults = fxDefaults(nextType);
      defaults?.main.forEach((value, i) => { fx[`${slot}_param${i + 1}`] = value; });
      defaults?.setup.forEach((value, i) => { fx[`${slot}_setup${i + 1}`] = value; });

      const newData = [...prev];
      newData[partIndex] = updatedPart;
      return newData;
    });

    queuePartSave(partId, `${slot} type -> ${formatFxType(nextType)}`);
  }, [queuePartSave]);

  // The LFO design window changed the shape: keep it in the Part and save as asked.
  // partsDataRef is assigned at once so a save in the same tick reads the new shape.
  const changeLfoDesign = (next: LfoShape, save: LfoSave) => {
    if (!lfoWindow) return;
    const { partId, section, trackId } = lfoWindow;
    const data = partsDataRef.current.map(part => part.part_id !== partId ? part : {
      ...part,
      [section]: part[section].map((lfo, i) => i !== trackId ? lfo : {
        ...lfo, custom_lfo_design: next.values, custom_lfo_interpolation: next.interpolation,
      }),
    });
    partsDataRef.current = data;
    setPartsData(data);
    if (save === 'none') {
      markModified(partId);
      return;
    }
    queuePartSave(partId, 'LFO design');
    if (save === 'now') void flushPartSave();
  };

  // Parameter value component - editable in edit mode, read-only in view mode
  // Update a param locally without saving to backend (for knob dragging)
  const updatePartParamLocal = useCallback(<T extends keyof PartData>(
    partId: number,
    section: T,
    trackId: number,
    field: string,
    value: number
  ) => {
    setPartsData(prev => {
      const partIndex = prev.findIndex(p => p.part_id === partId);
      if (partIndex === -1) return prev;

      const updatedPart = JSON.parse(JSON.stringify(prev[partIndex])) as PartData;
      const sectionArray = updatedPart[section] as unknown[];
      const track = sectionArray[trackId] as Record<string, unknown> | undefined;
      if (!track) return prev;

      // Support nested field paths (e.g., "machine_params.ptch")
      if (field.includes('.')) {
        const [parent, child] = field.split('.');
        const parentObj = track[parent] as Record<string, unknown> | undefined;
        if (parentObj) {
          parentObj[child] = value;
        }
      } else {
        track[field] = value;
      }

      const newData = [...prev];
      newData[partIndex] = updatedPart;
      // Also update ref synchronously so debounced saves always have latest data
      partsDataRef.current = newData;
      return newData;
    });

    // Track which part was modified (shows * indicator)
    markModified(partId);
  }, []);

  // Save part to backend (called on mouse release from knob)
  // Uses partsDataRef to always get latest data, avoiding stale closure issues with debounced callbacks
  const savePart = useCallback((partId: number, options?: { slotAssignmentChanged?: boolean }) => {
    const currentPartsData = partsDataRef.current;
    const partIndex = currentPartsData.findIndex(p => p.part_id === partId);
    if (partIndex === -1) {
      console.error('[PartsPanel] Part not found:', partId);
      return;
    }

    const partToSave = currentPartsData[partIndex];
    onWriteStatusChange?.(writeStatus.writing());
    writeBank('save_parts', { partsData: [partToSave] }).then(() => {
      const partName = partNames[partId] || `Part ${partId + 1}`;
      onWriteStatusChange?.(writeStatus.success(`Part ${partName} saved as *`));
      setTimeout(() => onWriteStatusChange?.(writeStatus.idle()), 2000);
      if (options?.slotAssignmentChanged) onSlotAssignmentSaved?.();
      refreshLocks();
    }).catch(err => {
      console.error('Failed to save part:', err);
      onWriteStatusChange?.(writeStatus.error('Save failed'));
      setTimeout(() => onWriteStatusChange?.(writeStatus.idle()), 3000);
    });
  }, [writeBank, partNames, onWriteStatusChange, onSlotAssignmentSaved, refreshLocks]);

  // Render param with rotary knob for All view
  /**
   * One Part parameter, drawn the way the device draws it.
   *
   * The widget, the range and the step all come from the field's spec rather than
   * being a 0-127 rotary for everything: a two-state setting gets a toggle, a short
   * list gets a selector, and a value that means "either side of centre" gets a knob
   * whose arc grows out of the middle. Nothing here can produce a value the hardware
   * would not - typing out of range lands on the edge instead.
   *
   * A field the device has no control for (the AMP page's sixth byte) draws nothing.
   */
  const renderParamWithKnob = (
    partId: number,
    section: keyof PartData,
    trackId: number,
    field: string,
    value: number | null,
    label: string,
    formatter?: (value: number) => string,
    key?: string | number,
    machineType?: string
  ) => {
    // SETUP LEN is named after the SLIC setting next to it, an LFO target after the machine
    // and the effects the track runs, and an effect parameter reads as its effect has it.
    // Read from state rather than threaded through all the call sites, which only ever pass
    // values from this same part.
    const part = partsData.find(p => p.part_id === partId);
    const context = {
      slic: part?.machines[trackId]?.machine_setup?.slic,
      fx1Type: part?.fxs[trackId]?.fx1_type,
      fx2Type: part?.fxs[trackId]?.fx2_type,
    };
    // A MIDI track's fields are named per page - NOTE and ARP both have a LEN, and
    // its LFOs modulate its own parameters - so they are looked up section and all
    const specKey = typeof section === 'string'
      && (section.startsWith('midi_') || section === 'recorders')
      ? `${section}.${field}`
      : field;
    const spec = fieldSpec(specKey, machineType, context);
    if (!spec) return null;

    // An effect knob means whatever the loaded effect says it means, so the help has
    // to be looked up against that effect rather than against the slot
    const fxType = field.startsWith('fx1_')
      ? part?.fxs[trackId]?.fx1_type
      : field.startsWith('fx2_')
        ? part?.fxs[trackId]?.fx2_type
        : undefined;
    const help = fieldHelp(specKey, machineType, { label, fxType });

    const displayValue = value ?? spec.default;
    const format = (v: number) => (formatter ? formatter(v) : formatSpecValue(v, spec));
    const formattedValue = format(displayValue);

    // A CTRL control has a switch of its own next to its value. Off, the device shows OFF in
    // place of the value and its knob does nothing, but the value is kept.
    const switchField = ctrlSwitch(section, field);
    const isOff = switchField !== null
      && (part?.[section] as unknown as Record<string, number>[] | undefined)?.[trackId]?.[switchField] === 0;

    // QPL is the project's: no Part holds it, so there is no saved copy to compare or lock
    const isQpl = specKey === 'recorders.qpl';
    const savedValue = isQpl ? undefined : savedValueOf(partId, section, trackId, field);
    const savedSwitch = switchField ? savedValueOf(partId, section, trackId, switchField) : undefined;
    const switched = typeof savedSwitch === 'number' && savedSwitch !== (isOff ? 0 : 1);
    const changed = switched || (typeof savedValue === 'number' && savedValue !== value);
    const savedText = savedSwitch === 0 ? 'OFF' : typeof savedValue === 'number' ? format(savedValue) : '';

    // updatePartParam debounces its own save and reads the latest state when it fires,
    // so there is nothing to save here - doing it now would write the previous value.
    const commit = (raw: number) => {
      if (isQpl) return setQpl(trackId, clampToSpec(raw, spec));
      updatePartParam(partId, section, trackId, field, clampToSpec(raw, spec));
    };

    const isList = spec.widget === 'toggle' || spec.widget === 'selector';
    const choices = spec.options
      ?? Array.from({ length: spec.max - spec.min + 1 }, (_, i) =>
        ({ value: spec.min + i, label: String(spec.min + i) }));

    // Every parameter is drawn the way the device draws one: the name, then the
    // indicator where a knob would be, then the value as text underneath. A list
    // puts its position bar in the knob's place - except an LFO shape, which the
    // device draws as the waveform itself.
    const indicator = isList ? (
      field.endsWith('_wave')
        ? <WaveGlyph wave={formatSpecValue(displayValue, spec)} />
        : (
          <PositionBar
            count={choices.length}
            index={choices.findIndex(o => o.value === displayValue)}
          />
        )
    ) : (
      <RotaryKnob
        value={displayValue}
        min={spec.min}
        max={spec.max}
        center={spec.center}
        size={38}
        onChange={isEditMode && !isOff ? (newValue) => {
          updatePartParamLocal(partId, section, trackId, field, clampToSpec(newValue, spec));
        } : undefined}
        onChangeEnd={isEditMode && !isOff ? () => {
          savePart(partId);
        } : undefined}
        disabled={!isEditMode || isOff}
      />
    );

    const editableText = isEditMode && !formatter && !isList && !isOff;

    // The wheel runs through the parameter's values while the pointer is over its cell,
    // so a page can be set without reaching for a list or dragging a knob. A list walks
    // its own entries; everything else moves a step at a time inside its range.
    const stepValue = !isEditMode || isOff ? null : (by: 1 | -1) => {
      if (isList) {
        const at = choices.findIndex(o => o.value === displayValue);
        const next = choices[(at === -1 ? 0 : at) + by];
        if (next) commit(next.value);
      } else {
        // Not displayValue + by: a sparse field's gaps are values the device steps
        // over, so a notch has to land past them
        commit(stepInSpec(displayValue, by, spec));
      }
    };
    // A setting with exactly two values switches on click rather than opening a list.
    // Counted from the choices rather than the widget kind: SETUP LEN is a two-state
    // setting until SLIC turns it into a longer one.
    const twoState = isList && choices.length === 2;
    const otherIndex = choices.findIndex(o => o.value === displayValue) === 0 ? 1 : 0;

    return (
      <WheelStepper
        className={`param-item${changed ? ' param-changed' : ''}${isOff ? ' param-off' : ''}`}
        key={key}
        step={stepValue}
        // Where the cell reads OFF, its menu acts on the switch
        {...(isQpl ? {} : lockAttrs(partId, section, trackId, isOff ? switchField! : field))}
        title={[helpTitle(label, help), changed && `Saved: ${savedText}`]
          .filter(Boolean).join('\n') || undefined}
      >
        <span className="param-label">{label}</span>
        <div className="param-control">{indicator}</div>
        {twoState ? (
          // Two settings is a switch, not a list: the device flips it, and a drop-down
          // that only ever offers the one other value is a click wasted
          <button
            type="button"
            className={`param-value param-toggle ${isEditMode ? 'editable' : ''}`}
            disabled={!isEditMode}
            title={isEditMode ? `Switch to ${choices[otherIndex].label}` : undefined}
            onClick={() => commit(choices[otherIndex].value)}
          >
            {formattedValue}
          </button>
        ) : isList ? (
          <select
            className={`param-value param-select ${isEditMode ? 'editable' : ''}`}
            value={displayValue}
            disabled={!isEditMode}
            onChange={e => commit(parseInt(e.target.value, 10))}
          >
            {choices.map(o => (
              <option key={o.value} value={o.value}>{o.label}</option>
            ))}
          </select>
        ) : (
          <input
            type="text"
            className={`param-value ${editableText ? 'editable' : ''}`}
            value={isOff ? 'OFF' : formattedValue}
            onChange={(e) => {
              if (!editableText) return;
              // Typed the way it reads - semitones for pitch, an offset for a
              // centred value - and turned back into the raw byte by the spec
              const raw = parseSpecValue(e.target.value, spec);
              if (raw === null) return;
              updatePartParam(partId, section, trackId, field, clampToSpec(raw, spec));
            }}
            onBlur={() => {
              if (isEditMode) {
                savePart(partId);
              }
            }}
            readOnly={!editableText}
            tabIndex={editableText ? 0 : -1}
          />
        )}
        {switchField && isEditMode && (
          <button
            type="button"
            className="param-switch"
            aria-label={`${label} on`}
            aria-pressed={!isOff}
            title={isOff ? `${label} is OFF: the track does not send it. Click to switch it on` : `Click to switch ${label} OFF`}
            data-lock-path={fieldPath(section, trackId, switchField)}
            onClick={() => updatePartParam(partId, section, trackId, switchField, isOff ? 1 : 0)}
          >
            <i className="fas fa-power-off" aria-hidden="true" />
          </button>
        )}
      </WheelStepper>
    );
  };

  const formatFxEnvTrig = (value: number): string => {
    // AMP SETUP FX1/FX2 envelope trigger modes (affects FILTER and LO-FI effects)
    // Manual page 59: Controls how envelope affects multi mode filter or amplitude modulator
    switch (value) {
      case 0: return 'ANLG'; // Envelope starts from current level
      case 1: return 'RTRG'; // Envelope starts from zero on sample trig
      case 2: return 'R+T';  // Envelope starts from zero on sample/trigless trig
      case 3: return 'TTRG'; // Envelope starts from current level on sample/trigless trig
      default: return value.toString();
    }
  };

  /**
   * The track recorder's two setup pages, as the device lays them out: what gets
   * sampled on the first, how it is shaped on the second.
   */
  const renderRecSectionContent = (activePart: PartData, trackId: number) => {
    const rec = activePart.recorders?.[trackId];
    if (!rec) return null;
    const field = (name: string, label: string) =>
      renderParamWithKnob(activePart.part_id, 'recorders' as keyof PartData, trackId, name,
        (rec as unknown as Record<string, number>)[name], label);
    return (
      <div className="params-vertical-layout">
        <div className="params-subsection">
          <div className="params-column-label">SETUP 1</div>
          <div className="params-grid">
            {field('in_ab', 'INAB')}
            {field('in_cd', 'INCD')}
            {field('rlen', 'RLEN')}
            {field('trig', 'TRIG')}
            {field('src3', 'SRC3')}
            {field('xloop', 'LOOP')}
          </div>
        </div>
        <div className="params-subsection">
          <div className="params-column-label">SETUP 2</div>
          <div className="params-grid">
            {field('fin', 'FIN')}
            {field('fout', 'FOUT')}
            {field('ab', 'AB')}
            {field('qrec', 'QREC')}
            {field('qpl', 'QPL')}
            {field('cd', 'CD')}
          </div>
        </div>
      </div>
    );
  };

  const renderRecPage = (part: PartData) => {
    const activePart = activePartsData.find(p => p.part_id === part.part_id) || part;
    const showAll = selectedTrack === undefined || selectedTrack < 0;
    const machines = showAll ? activePart.machines : [activePart.machines[selectedTrack]];
    return (
      <div className="parts-tracks">
        {machines.map((machine) => (
          <div key={machine.track_id} className="parts-track">
            {renderTrackHeader(activePart, machine.track_id, machine.machine_type)}
            {renderRecSectionContent(activePart, machine.track_id)}
          </div>
        ))}
      </div>
    );
  };

  // Helper function to render SRC section content (MAIN + SETUP)
  /**
   * The SRC pages, drawn by position rather than in sequence.
   *
   * The device leaves knob positions blank on some machines - a Thru machine's third
   * and sixth, a Pickup machine's fourth, and everything but the last two of a Pickup's
   * setup page - and drawing the used ones one after another puts them in the wrong
   * columns. The values were always right; the grid was not.
   */
  const renderSrcSectionContent = (activePart: PartData, machine: typeof activePart.machines[0]) => {
    const type = machine.machine_type;
    const page = (labels: (string | null)[], fields: (string | null)[]) =>
      labels.map((label, i) => {
        const field = fields[i];
        if (!label || !field) {
          // The device leaves the position empty, so the grid does too - without a
          // cell here everything after it slides a column to the left
          return <div className="param-item param-item-empty" key={`gap-${i}`} />;
        }
        const [group, name] = field.split('.') as ['machine_params' | 'machine_setup', string];
        const values = machine[group] as unknown as Record<string, number | null>;
        return renderParamWithKnob(
          activePart.part_id, 'machines', machine.track_id, field,
          values[name] ?? null, label, undefined, i, type,
        );
      });

    const main = page(machineParamLabels(type, true), machineParamFields(type));
    const setup = page(machineSetupLabels(type), machineSetupFields(type));
    const anyOf = (cells: React.ReactNode[], labels: (string | null)[]) =>
      labels.some(Boolean) ? cells : <div className="params-empty-message">-</div>;

    return (
      <div className="params-vertical-layout">
        <div className="params-subsection">
          <div className="params-column-label">MAIN</div>
          <div className="params-grid">
            {anyOf(main, machineParamLabels(type, true))}
          </div>
        </div>
        <div className="params-subsection">
          <div className="params-column-label">SETUP</div>
          <div className="params-grid">
            {anyOf(setup, machineSetupLabels(type))}
          </div>
        </div>
      </div>
    );
  };
  const renderSrcPage = (part: PartData) => {
    // Always use activePartsData to show current state
    const activePart = activePartsData.find(p => p.part_id === part.part_id) || part;
    const isShowingAllTracks = selectedTrack === undefined || selectedTrack < 0;
    const tracksToShow = isShowingAllTracks
      ? activePart.machines
      : [activePart.machines[selectedTrack]];

    // Use grid layout when showing all tracks
    if (isShowingAllTracks) {
      return (
        <div className="parts-individual-grid">
          {tracksToShow.map((machine) => (
            <div key={machine.track_id} className="parts-individual-section">
              {renderTrackHeader(activePart, machine.track_id, machine.machine_type, { withSample: true })}
              {renderSrcSectionContent(activePart, machine)}
            </div>
          ))}
        </div>
      );
    }

    // Single track view - use original layout
    return (
      <div className="parts-tracks">
        {tracksToShow.map((machine) => (
          <div key={machine.track_id} className="parts-track">
            {renderTrackHeader(activePart, machine.track_id, machine.machine_type, { withSample: true })}

            <div className="parts-params-section">
              <div className="params-column-label">MAIN</div>
              <div className="params-grid">
                {machine.machine_type === 'Thru' ? (
                  <>
                    {/* THRU MAIN parameters */}
                    {renderParamWithKnob(activePart.part_id, 'machines', machine.track_id, 'machine_params.in_ab', machine.machine_params.in_ab, 'INAB', undefined, undefined, machine.machine_type)}
                    {renderParamWithKnob(activePart.part_id, 'machines', machine.track_id, 'machine_params.vol_ab', machine.machine_params.vol_ab, 'VOL', undefined, undefined, machine.machine_type)}
                    {renderParamWithKnob(activePart.part_id, 'machines', machine.track_id, 'machine_params.in_cd', machine.machine_params.in_cd, 'INCD', undefined, undefined, machine.machine_type)}
                    {renderParamWithKnob(activePart.part_id, 'machines', machine.track_id, 'machine_params.vol_cd', machine.machine_params.vol_cd, 'VOL', undefined, undefined, machine.machine_type)}
                  </>
                ) : machine.machine_type === 'Neighbor' ? (
                  <div className="params-empty-message">-</div>
                ) : machine.machine_type === 'Pickup' ? (
                  <>
                    {/* PICKUP MAIN parameters */}
                    {renderParamWithKnob(activePart.part_id, 'machines', machine.track_id, 'machine_params.ptch', machine.machine_params.ptch, 'PITCH', undefined, undefined, machine.machine_type)}
                    {renderParamWithKnob(activePart.part_id, 'machines', machine.track_id, 'machine_params.dir', machine.machine_params.dir, 'DIR', undefined, undefined, machine.machine_type)}
                    {renderParamWithKnob(activePart.part_id, 'machines', machine.track_id, 'machine_params.len', machine.machine_params.len, 'LEN', undefined, undefined, machine.machine_type)}
                    {renderParamWithKnob(activePart.part_id, 'machines', machine.track_id, 'machine_params.gain', machine.machine_params.gain, 'GAIN', undefined, undefined, machine.machine_type)}
                    {renderParamWithKnob(activePart.part_id, 'machines', machine.track_id, 'machine_params.op', machine.machine_params.op, 'OP', undefined, undefined, machine.machine_type)}
                  </>
                ) : (
                  <>
                    {/* FLEX/STATIC MAIN parameters */}
                    {renderParamWithKnob(activePart.part_id, 'machines', machine.track_id, 'machine_params.ptch', machine.machine_params.ptch, 'PTCH', undefined, undefined, machine.machine_type)}
                    {renderParamWithKnob(activePart.part_id, 'machines', machine.track_id, 'machine_params.strt', machine.machine_params.strt, 'STRT', undefined, undefined, machine.machine_type)}
                    {renderParamWithKnob(activePart.part_id, 'machines', machine.track_id, 'machine_params.len', machine.machine_params.len, 'LEN', undefined, undefined, machine.machine_type)}
                    {renderParamWithKnob(activePart.part_id, 'machines', machine.track_id, 'machine_params.rate', machine.machine_params.rate, 'RATE', undefined, undefined, machine.machine_type)}
                    {renderParamWithKnob(activePart.part_id, 'machines', machine.track_id, 'machine_params.rtrg', machine.machine_params.rtrg, 'RTRG', undefined, undefined, machine.machine_type)}
                    {renderParamWithKnob(activePart.part_id, 'machines', machine.track_id, 'machine_params.rtim', machine.machine_params.rtim, 'RTIM', undefined, undefined, machine.machine_type)}
                  </>
                )}
              </div>
            </div>

            <div className="parts-params-section">
              <div className="params-column-label">SETUP</div>
              <div className="params-grid">
                {machine.machine_type === 'Thru' || machine.machine_type === 'Neighbor' ? (
                  <div className="params-empty-message">-</div>
                ) : machine.machine_type === 'Pickup' ? (
                  <>
                    {/* PICKUP SETUP parameters */}
                    {renderParamWithKnob(activePart.part_id, 'machines', machine.track_id, 'machine_setup.tstr', machine.machine_setup.tstr, 'TSTR', undefined, undefined, machine.machine_type)}
                    {renderParamWithKnob(activePart.part_id, 'machines', machine.track_id, 'machine_setup.tsns', machine.machine_setup.tsns, 'TSNS', undefined, undefined, machine.machine_type)}
                  </>
                ) : (
                  <>
                    {/* FLEX/STATIC SETUP parameters */}
                    {renderParamWithKnob(activePart.part_id, 'machines', machine.track_id, 'machine_setup.xloop', machine.machine_setup.xloop, 'LOOP', undefined, undefined, machine.machine_type)}
                    {renderParamWithKnob(activePart.part_id, 'machines', machine.track_id, 'machine_setup.slic', machine.machine_setup.slic, 'SLIC', undefined, undefined, machine.machine_type)}
                    {renderParamWithKnob(activePart.part_id, 'machines', machine.track_id, 'machine_setup.len', machine.machine_setup.len, 'LEN', undefined, undefined, machine.machine_type)}
                    {renderParamWithKnob(activePart.part_id, 'machines', machine.track_id, 'machine_setup.rate', machine.machine_setup.rate, 'RATE', undefined, undefined, machine.machine_type)}
                    {renderParamWithKnob(activePart.part_id, 'machines', machine.track_id, 'machine_setup.tstr', machine.machine_setup.tstr, 'TSTR', undefined, undefined, machine.machine_type)}
                    {renderParamWithKnob(activePart.part_id, 'machines', machine.track_id, 'machine_setup.tsns', machine.machine_setup.tsns, 'TSNS', undefined, undefined, machine.machine_type)}
                  </>
                )}
              </div>
            </div>
          </div>
        ))}
      </div>
    );
  };

  /**
   * Which Sample Slot a Static/Flex track plays, for this Part.
   *
   * The machine stores the slot 0-based (0 is Sample Slot 1), while the slot list and
   * the device both number from 1 - hence the +1/-1 either side of this control. The
   * two pools are stored separately, so the field follows the machine type.
   *
   * Sits in the track header, before the machine type: the machine type is what decides
   * which pool the sample comes from, so it reads left to right as "track, sample,
   * machine". Picking happens in a modal shaped like the Sample Slots pages.
   */
  const renderSlotField = (activePart: PartData, machine: PartData['machines'][0]) => {
    const isStatic = machine.machine_type === 'Static';
    const isFlex = machine.machine_type === 'Flex';
    if (!sampleSlots || (!isStatic && !isFlex)) return null;

    const pool = isStatic ? sampleSlots.static_slots : sampleSlots.flex_slots;
    const current = isStatic ? machine.static_slot_id : machine.flex_slot_id;
    if (current == null) return null;
    const prefix = isStatic ? 'S' : 'F';

    const assigned = pool.find(slot => slot.slot_id === current + 1);
    const filename = assigned?.path ? assigned.path.split(/[\\/]/).pop() : '(empty)';
    const label = `${prefix}${String(current + 1).padStart(3, '0')}`;
    const saved = savedValueOf(activePart.part_id, 'machines', machine.track_id,
      isStatic ? 'static_slot_id' : 'flex_slot_id');
    const changed = saved !== undefined && saved !== current;

    // Slot number only: a filename never fits a header without either truncating to
    // uselessness or shoving the rest of the row around. The name is in the tooltip,
    // and in full in the picker.
    return (
      <button
        className={`parts-level parts-sample-field${changed ? ' param-changed' : ''}`}
        {...lockAttrs(activePart.part_id, 'machines', machine.track_id,
          isStatic ? 'static_slot_id' : 'flex_slot_id')}
        disabled={!isEditMode}
        title={[
          `SLOT ${label} - ${filename}`,
          changed ? `Saved: ${prefix}${String(Number(saved) + 1).padStart(3, '0')}` : null,
          `The ${isStatic ? 'Static' : 'Flex'} Sample Slot this machine plays. It belongs to`
            + ' this Part and this track, so another Part can point the same track elsewhere.',
          isEditMode ? 'Click to pick another slot.' : 'Turn on Edit mode to change it.',
        ].filter(Boolean).join('\n')}
        onClick={() => setSlotPicker({
          partId: activePart.part_id,
          trackId: machine.track_id,
          pool: isStatic ? 'Static' : 'Flex',
          current,
        })}
      >
        <span className="parts-level-label">SLOT</span>
        <span className={`param-value ${isEditMode ? 'editable' : ''}`}>{label}</span>
      </button>
    );
  };

  /**
   * The track's machine: a badge in View mode, a picker in Edit mode.
   *
   * It lives in the header rather than on the SRC page so it is reachable from every
   * page - the machine decides what the SRC page even shows, and being able to change
   * it only from the page it rewrites is a poor place for it.
   *
   * MIDI tracks have no machine, so they keep the plain badge.
   */
  const renderMachineField = (activePart: PartData, trackId: number, machineType: string) => {
    const choices = machineTypesForTrack(trackId);
    const known = choices.includes(machineType as MachineType);
    if (!isEditMode || trackId >= 8 || !known) {
      return (
        <span className="machine-type" title={machineHelp(machineType)}>{machineType}</span>
      );
    }
    const saved = savedValueOf(activePart.part_id, 'machines', trackId, 'machine_type');
    const changed = saved !== undefined && saved !== machineType;
    return (
      <span className="machine-type-field">
        <select
          className="machine-type machine-type-select editable"
          {...lockAttrs(activePart.part_id, 'machines', trackId, 'machine_type')}
          value={machineType}
          title={[machineHelp(machineType), changed ? `Saved: ${saved}` : null]
            .filter(Boolean).join('\n') || undefined}
          onChange={e => changeMachineType(
            activePart.part_id, trackId, e.target.value as MachineType,
          )}
        >
          {choices.map(name => (
            <option key={name} value={name}>{name}</option>
          ))}
        </select>
        {changed && <span className="field-unsaved-mark" aria-hidden="true">*</span>}
      </span>
    );
  };

  /**
   * The effect loaded in one of the track's two blocks: its name in View mode, a picker
   * in Edit mode. Shown wherever the effect is named, so every FX heading can change it.
   */
  const renderFxTypeField = (
    activePart: PartData,
    trackId: number,
    slot: 'fx1' | 'fx2',
    fxType: number,
  ) => {
    // The two blocks do not offer the same effects, and a block already holding one
    // the other cannot take still has to name it rather than silently show something else
    const choices = fxTypesForSlot(slot);
    const known = FX_TYPES.some(fx => fx.value === fxType);
    if (!isEditMode || !known) {
      // Same box as the picker, minus the border colour, so switching mode does not
      // move the heading it sits in
      return <span className="fx-type-value">{formatFxType(fxType)}</span>;
    }
    // The wrapper carries the current name so the picker can be sized to it. A select
    // is otherwise as wide as its widest option - SPRING REVERB - which in a centred
    // heading shoves everything before it sideways the moment Edit mode goes on.
    const saved = savedValueOf(activePart.part_id, 'fxs', trackId, `${slot}_type`);
    const changed = typeof saved === 'number' && saved !== fxType;
    return (
      <span className="fx-type-field" data-value={formatFxType(fxType)}>
        <select
          className="fx-type-select editable"
          {...lockAttrs(activePart.part_id, 'fxs', trackId, `${slot}_type`)}
          value={fxType}
          title={changed ? `Saved: ${formatFxType(saved)}` : undefined}
          onChange={e => changeFxType(
            activePart.part_id, trackId, slot, parseInt(e.target.value, 10),
          )}
        >
          {choices.map(fx => (
            <option key={fx.value} value={fx.value}>{fx.label}</option>
          ))}
          {!choices.some(fx => fx.value === fxType) && (
            <option value={fxType}>{formatFxType(fxType)}</option>
          )}
        </select>
        {changed && <span className="field-unsaved-mark" aria-hidden="true">*</span>}
      </span>
    );
  };

  /**
   * The track's Track and Cue levels, compact enough to live in the header.
   *
   * They belong to the track rather than to any one parameter page, and a MIXER block
   * inside the AMP grid both missed the ALL page and unbalanced the columns - the
   * header shows on every page and costs the grids nothing.
   */
  const renderHeaderLevels = (activePart: PartData, trackId: number) => {
    const volume = activePart.volumes?.find(v => v.track_id === trackId);
    if (!volume) return null;

    // Held to the same contract as every parameter on the pages below: typing out of
    // range lands on the edge rather than writing a byte the device cannot hold, and
    // the wheel steps it while the pointer is over the cell.
    const field = (key: 'main' | 'cue', label: string, value: number) => {
      const commit = (raw: number) => updatePartParam(
        activePart.part_id, 'volumes', trackId, key, clampToSpec(raw, TRACK_LEVEL_SPEC),
      );
      const saved = savedValueOf(activePart.part_id, 'volumes', trackId, key);
      const changed = typeof saved === 'number' && saved !== value;
      return (
        <WheelStepper
          className={`parts-level${changed ? ' param-changed' : ''}`}
          key={key}
          {...lockAttrs(activePart.part_id, 'volumes', trackId, key)}
          step={isEditMode ? (by: 1 | -1) => commit(stepInSpec(value, by, TRACK_LEVEL_SPEC)) : null}
          title={[
            LEVEL_HELP[label as keyof typeof LEVEL_HELP],
            changed ? `Saved: ${formatSpecValue(saved, TRACK_LEVEL_SPEC)}` : null,
          ].filter(Boolean).join('\n')}
        >
          <span className="parts-level-label">{label}</span>
          <input
            type="text"
            className={`param-value ${isEditMode ? 'editable' : ''}`}
            value={formatSpecValue(value, TRACK_LEVEL_SPEC)}
            onChange={(e) => {
              if (!isEditMode) return;
              const raw = parseSpecValue(e.target.value, TRACK_LEVEL_SPEC);
              if (raw === null) return;
              commit(raw);
            }}
            onBlur={() => { if (isEditMode) savePart(activePart.part_id); }}
            readOnly={!isEditMode}
            tabIndex={isEditMode ? 0 : -1}
          />
        </WheelStepper>
      );
    };

    return (
      <div className="parts-track-levels">
        {field('main', 'TRK', volume.main)}
        {field('cue', 'CUE', volume.cue)}
      </div>
    );
  };

  /**
   * One track's header: badge, optionally the Sample Slot it plays, its machine type,
   * and the Track/Cue levels. Shared so every page shows the same row rather than each
   * layout growing its own variant.
   */
  const renderTrackHeader = (
    activePart: PartData,
    trackId: number,
    machineType: string,
    opts: { withSample?: boolean; withLevels?: boolean } = {},
  ) => (
    <div className="parts-track-header">
      <TrackBadge trackId={trackId} />
      {opts.withLevels && renderHeaderLevels(activePart, trackId)}
      <div className="parts-track-header-right">
        {opts.withSample && renderSlotField(activePart, activePart.machines[trackId])}
        {renderMachineField(activePart, trackId, machineType)}
      </div>
    </div>
  );

  // Helper function to render AMP section content (MAIN + SETUP)
  const renderAmpSectionContent = (activePart: PartData, amp: typeof activePart.amps[0]) => (
    <div className="params-vertical-layout">
      <div className="params-subsection">
        <div className="params-column-label">MAIN</div>
        <div className="params-grid">
          {renderParamWithKnob(activePart.part_id, 'amps', amp.track_id, 'atk', amp.atk, 'ATK')}
          {renderParamWithKnob(activePart.part_id, 'amps', amp.track_id, 'hold', amp.hold, 'HOLD')}
          {renderParamWithKnob(activePart.part_id, 'amps', amp.track_id, 'rel', amp.rel, 'REL')}
          {renderParamWithKnob(activePart.part_id, 'amps', amp.track_id, 'vol', amp.vol, 'VOL')}
          {renderParamWithKnob(activePart.part_id, 'amps', amp.track_id, 'bal', amp.bal, 'BAL')}
        </div>
      </div>
      <div className="params-subsection">
        <div className="params-column-label">SETUP</div>
        <div className="params-grid">
          {renderParamWithKnob(activePart.part_id, 'amps', amp.track_id, 'amp_setup_amp', amp.amp_setup_amp, 'AMP')}
          {renderParamWithKnob(activePart.part_id, 'amps', amp.track_id, 'amp_setup_sync', amp.amp_setup_sync, 'SYNC')}
          {renderParamWithKnob(activePart.part_id, 'amps', amp.track_id, 'amp_setup_atck', amp.amp_setup_atck, 'ATCK')}
          {renderParamWithKnob(activePart.part_id, 'amps', amp.track_id, 'amp_setup_fx1', amp.amp_setup_fx1, 'FX1', formatFxEnvTrig)}
          {renderParamWithKnob(activePart.part_id, 'amps', amp.track_id, 'amp_setup_fx2', amp.amp_setup_fx2, 'FX2', formatFxEnvTrig)}
        </div>
      </div>
    </div>
  );

  const renderAmpPage = (part: PartData) => {
    // Always use activePartsData to show current state
    const activePart = activePartsData.find(p => p.part_id === part.part_id) || part;
    const isShowingAllTracks = selectedTrack === undefined || selectedTrack < 0;
    const tracksToShow = isShowingAllTracks
      ? activePart.amps
      : [activePart.amps[selectedTrack]];

    // Use grid layout when showing all tracks
    if (isShowingAllTracks) {
      return (
        <div className="parts-individual-grid">
          {tracksToShow.map((amp) => {
            const machine = activePart.machines[amp.track_id];
            const machineType = machine.machine_type;
            return (
              <div key={amp.track_id} className="parts-individual-section">
                {renderTrackHeader(activePart, amp.track_id, machineType, { withLevels: true })}
                {renderAmpSectionContent(activePart, amp)}
              </div>
            );
          })}
        </div>
      );
    }

    // Single track view - use original layout
    return (
      <div className="parts-tracks">
        {tracksToShow.map((amp) => {
          // Get the machine type from the corresponding machine data
          const machine = activePart.machines[amp.track_id];
          const machineType = machine.machine_type;

          return (
            <div key={amp.track_id} className="parts-track">
              {renderTrackHeader(activePart, amp.track_id, machineType, { withLevels: true })}

              <div className="parts-params-section">
                <div className="params-column-label">MAIN</div>
                <div className="params-grid">
                  {renderParamWithKnob(activePart.part_id, 'amps', amp.track_id, 'atk', amp.atk, 'ATK')}
                  {renderParamWithKnob(activePart.part_id, 'amps', amp.track_id, 'hold', amp.hold, 'HOLD')}
                  {renderParamWithKnob(activePart.part_id, 'amps', amp.track_id, 'rel', amp.rel, 'REL')}
                  {renderParamWithKnob(activePart.part_id, 'amps', amp.track_id, 'vol', amp.vol, 'VOL')}
                  {renderParamWithKnob(activePart.part_id, 'amps', amp.track_id, 'bal', amp.bal, 'BAL')}
                </div>
              </div>

              <div className="parts-params-section">
                <div className="params-column-label">SETUP</div>
                <div className="params-grid">
                  {renderParamWithKnob(activePart.part_id, 'amps', amp.track_id, 'amp_setup_amp', amp.amp_setup_amp, 'AMP')}
                  {renderParamWithKnob(activePart.part_id, 'amps', amp.track_id, 'amp_setup_sync', amp.amp_setup_sync, 'SYNC')}
                  {renderParamWithKnob(activePart.part_id, 'amps', amp.track_id, 'amp_setup_atck', amp.amp_setup_atck, 'ATCK')}
                  {renderParamWithKnob(activePart.part_id, 'amps', amp.track_id, 'amp_setup_fx1', amp.amp_setup_fx1, 'FX1', formatFxEnvTrig)}
                  {renderParamWithKnob(activePart.part_id, 'amps', amp.track_id, 'amp_setup_fx2', amp.amp_setup_fx2, 'FX2', formatFxEnvTrig)}
                </div>
              </div>
            </div>
          );
        })}
      </div>
    );
  };

  // ponytail: the LFO DESIGN steps carry no lockAttrs, so they have no right-click menu
  // (the diffs window still reverts and locks them). Add it here: one step is
  // `custom_lfo_design.<n>` under 'lfos' or 'midi_lfos'.
  const renderLfoEnvelope = (
    lfo: PartTrackLfo,
    partId: number,
    section: 'lfos' | 'midi_lfos',
    trackId: number
  ) => {
    const customLfoDesign = lfo.custom_lfo_design;
    // Validate custom LFO design data
    if (!customLfoDesign || customLfoDesign.length !== 16) {
      return (
        <div className="lfo-envelope-container">
          <div className="param-value" style={{ textAlign: 'center', padding: '2rem', opacity: 0.5 }}>
            No custom LFO design data available
          </div>
        </div>
      );
    }

    // A backend without step modes sends no custom_lfo_interpolation: show every step stepped
    const shape: LfoShape = {
      values: customLfoDesign, interpolation: lfo.custom_lfo_interpolation ?? Array(16).fill(0),
    };
    const label = `${section === 'lfos' ? 'T' : 'M'}${trackId + 1}`;

    return (
      <div className="lfo-envelope-container">
        <div className="lfo-envelope-wrapper">
          <button
            type="button"
            className={`lfo-envelope-preview${isEditMode ? ' editable' : ''}`}
            aria-label={`Open the LFO design of ${label}`}
            title="Open the LFO design window"
            onClick={() => setLfoWindow({ partId, section, trackId })}
          >
            <svg className="lfo-envelope-svg" viewBox="0 0 100 60" preserveAspectRatio="none">
              <defs>
                {/* In user space: a flat shape has no height, and a bounding-box gradient would leave it undrawn */}
                <linearGradient id="lfoGradient" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="100" y2="0">
                  <stop offset="0%" style={{ stopColor: '#4ac8ff', stopOpacity: 1 }} />
                  <stop offset="50%" style={{ stopColor: '#7b68ee', stopOpacity: 1 }} />
                  <stop offset="100%" style={{ stopColor: '#ff6b9d', stopOpacity: 1 }} />
                </linearGradient>
              </defs>

              {/* The 17 edges of the 16 step columns, where waveformPoints puts the steps */}
              {Array.from({ length: 17 }).map((_, index) => (
                <line
                  key={`grid-${index}`}
                  className="lfo-envelope-grid"
                  x1={(index / 16) * 100}
                  y1="5"
                  x2={(index / 16) * 100}
                  y2="55"
                />
              ))}

              {/* Drawn 5 units in from the top and bottom, so the stroke at 127 and -128 is not cut */}
              <g transform="translate(0 5)">
                <polyline className="lfo-envelope-line" points={waveformPoints(shape, 100, 50)} />
              </g>
            </svg>
            {/* Shown on hover: the click opens the shape full size */}
            <svg className="lfo-envelope-expand" viewBox="0 0 24 24" aria-hidden="true">
              <path d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5" />
            </svg>
          </button>
        </div>

        {/* Step indicators */}
        <div className="lfo-envelope-steps">
          {customLfoDesign.map((value, index) => {
            // Convert unsigned byte to signed value for display
            const signedValue = value <= 127 ? value : value - 256;
            return (
              <div key={index} className="lfo-step-indicator">
                <div className="lfo-step-dot"></div>
                <div className="lfo-step-value">{signedValue}</div>
              </div>
            );
          })}
        </div>
      </div>
    );
  };

  /** The LFO design window, rendered in every return so a re-read never closes it. */
  const renderLfoWindow = () => {
    if (!lfoWindow) return null;
    const { partId, section, trackId } = lfoWindow;
    const entry = partsData.find(p => p.part_id === partId)?.[section][trackId];
    if (!entry) return null;
    const savedEntry = savedPart?.part_id === partId ? savedPart[section][trackId] : undefined;
    const label = `${section === 'lfos' ? 'T' : 'M'}${trackId + 1}`;
    const partName = partNames[partId] || `Part ${partId + 1}`;
    // A nudge waits out the save delay. Undo or Redo before it lands would take back the
    // write before it, and the late save would then write the re-read Part as a new step
    // and drop Redo. So the pending save goes first.
    const history: WriteHistory | undefined = writeHistory && {
      ...writeHistory,
      undo: () => { void flushPartSave().then(writeHistory.undo); },
      redo: () => { void flushPartSave().then(writeHistory.redo); },
    };
    const noModes = () => Array(16).fill(0);
    return (
      <LfoDesignWindow
        title={`LFO design - Part ${partId + 1}: ${partName} - ${label}`}
        fileName={shareFileName(projectPath, partId + 1, label)}
        shape={{ values: entry.custom_lfo_design, interpolation: entry.custom_lfo_interpolation ?? noModes() }}
        saved={savedEntry && {
          values: savedEntry.custom_lfo_design, interpolation: savedEntry.custom_lfo_interpolation ?? noModes(),
        }}
        editable={isEditMode}
        history={history}
        onChange={changeLfoDesign}
        onClose={() => setLfoWindow(null)}
      />
    );
  };

  const renderLfoPage = (part: PartData) => {
    // Always use activePartsData to show current state
    const activePart = activePartsData.find(p => p.part_id === part.part_id) || part;
    const isShowingAllTracks = selectedTrack === undefined || selectedTrack < 0;
    const tracksToShow = isShowingAllTracks
      ? activePart.lfos
      : [activePart.lfos[selectedTrack]];

    // Get field names based on active LFO tab
    const getLfoFieldNames = () => {
      if (activeLfoTab === 'LFO1') return { pmtr: 'lfo1_pmtr', wave: 'lfo1_wave', mult: 'lfo1_mult', trig: 'lfo1_trig', spd: 'spd1', dep: 'dep1' };
      if (activeLfoTab === 'LFO2') return { pmtr: 'lfo2_pmtr', wave: 'lfo2_wave', mult: 'lfo2_mult', trig: 'lfo2_trig', spd: 'spd2', dep: 'dep2' };
      if (activeLfoTab === 'LFO3') return { pmtr: 'lfo3_pmtr', wave: 'lfo3_wave', mult: 'lfo3_mult', trig: 'lfo3_trig', spd: 'spd3', dep: 'dep3' };
      return null;
    };

    // Helper to render a single LFO track section
    const renderLfoTrackSection = (lfo: typeof activePart.lfos[0], isGridMode: boolean) => {
      const machine = activePart.machines[lfo.track_id];
      const machineType = machine.machine_type;

      const lfoParams = activeLfoTab === 'LFO1' ? {
        pmtr: lfo.lfo1_pmtr,
        wave: lfo.lfo1_wave,
        mult: lfo.lfo1_mult,
        trig: lfo.lfo1_trig,
        spd: lfo.spd1,
        dep: lfo.dep1,
      } : activeLfoTab === 'LFO2' ? {
        pmtr: lfo.lfo2_pmtr,
        wave: lfo.lfo2_wave,
        mult: lfo.lfo2_mult,
        trig: lfo.lfo2_trig,
        spd: lfo.spd2,
        dep: lfo.dep2,
      } : activeLfoTab === 'LFO3' ? {
        pmtr: lfo.lfo3_pmtr,
        wave: lfo.lfo3_wave,
        mult: lfo.lfo3_mult,
        trig: lfo.lfo3_trig,
        spd: lfo.spd3,
        dep: lfo.dep3,
      } : null;

      const fieldNames = getLfoFieldNames();

      return (
        <div key={lfo.track_id} className={isGridMode ? "parts-individual-section" : "parts-track"}>
          {renderTrackHeader(activePart, lfo.track_id, machineType)}

          {activeLfoTab !== 'DESIGN' && lfoParams && fieldNames ? (
            <div className={isGridMode ? "params-vertical-layout" : "parts-params-section"}>
              <div className={isGridMode ? "params-subsection" : ""}>
                <div className="params-grid">
                  {renderParamWithKnob(activePart.part_id, 'lfos', lfo.track_id, fieldNames.pmtr, lfoParams.pmtr, 'PMTR', undefined, undefined, machineType)}
                  {renderParamWithKnob(activePart.part_id, 'lfos', lfo.track_id, fieldNames.wave, lfoParams.wave, 'WAVE')}
                  {renderParamWithKnob(activePart.part_id, 'lfos', lfo.track_id, fieldNames.mult, lfoParams.mult, 'MULT')}
                  {renderParamWithKnob(activePart.part_id, 'lfos', lfo.track_id, fieldNames.trig, lfoParams.trig, 'TRIG')}
                  {renderParamWithKnob(activePart.part_id, 'lfos', lfo.track_id, fieldNames.spd, lfoParams.spd, 'SPD')}
                  {renderParamWithKnob(activePart.part_id, 'lfos', lfo.track_id, fieldNames.dep, lfoParams.dep, 'DEP')}
                </div>
              </div>
            </div>
          ) : (
            renderLfoEnvelope(lfo, activePart.part_id, 'lfos', lfo.track_id)
          )}
        </div>
      );
    };

    return (
      <div className="parts-lfo-layout">
        {/* LFO Vertical Sidebar */}
        <div className="parts-lfo-sidebar">
          <button
            className={`parts-tab ${activeLfoTab === 'LFO1' ? 'active' : ''}`}
            title={sectionHelp('LFO 1')}
            onClick={() => setActiveLfoTab('LFO1')}
          >
            LFO 1
          </button>
          <button
            className={`parts-tab ${activeLfoTab === 'LFO2' ? 'active' : ''}`}
            title={sectionHelp('LFO 2')}
            onClick={() => setActiveLfoTab('LFO2')}
          >
            LFO 2
          </button>
          <button
            className={`parts-tab ${activeLfoTab === 'LFO3' ? 'active' : ''}`}
            title={sectionHelp('LFO 3')}
            onClick={() => setActiveLfoTab('LFO3')}
          >
            LFO 3
          </button>
          <button
            className={`parts-tab ${activeLfoTab === 'DESIGN' ? 'active' : ''}`}
            title={sectionHelp('DESIGN')}
            onClick={() => setActiveLfoTab('DESIGN')}
          >
            DESIGN
          </button>
        </div>

        {/* Use 2-column grid layout when showing all tracks */}
        {isShowingAllTracks ? (
          <div className="parts-lfo-individual-grid">
            {tracksToShow.map((lfo) => renderLfoTrackSection(lfo, true))}
          </div>
        ) : (
          <div className="parts-tracks" style={{ flex: 1 }}>
            {tracksToShow.map((lfo) => renderLfoTrackSection(lfo, false))}
          </div>
        )}
      </div>
    );
  };

  // Helper function to render FX1 section content (MAIN + SETUP)
  const renderFx1SectionContent = (activePart: PartData, fx: typeof activePart.fxs[0]) => {
    const mainFieldNames = ['fx1_param1', 'fx1_param2', 'fx1_param3', 'fx1_param4', 'fx1_param5', 'fx1_param6'];
    const setupFieldNames = ['fx1_setup1', 'fx1_setup2', 'fx1_setup3', 'fx1_setup4', 'fx1_setup5', 'fx1_setup6'];
    const mainLabels = getFxMainLabels(fx.fx1_type);
    const setupLabels = getFxSetupLabels(fx.fx1_type);
    const mainValues = [fx.fx1_param1, fx.fx1_param2, fx.fx1_param3, fx.fx1_param4, fx.fx1_param5, fx.fx1_param6];
    const setupValues = [fx.fx1_setup1, fx.fx1_setup2, fx.fx1_setup3, fx.fx1_setup4, fx.fx1_setup5, fx.fx1_setup6];

    return (
      <div className="params-vertical-layout">
        <div className="params-subsection">
          <div className="params-column-label">MAIN - {renderFxTypeField(activePart, fx.track_id, 'fx1', fx.fx1_type)}</div>
          <div className="params-grid">
            {mainLabels.some(label => label) ? (
              mainLabels.map((label, index) => {
                if (!label) return <div className="param-item param-item-empty" key={`gap-${index}`} />;
                return renderParamWithKnob(activePart.part_id, 'fxs', fx.track_id, mainFieldNames[index], mainValues[index], label, undefined, index);
              })
            ) : (
              <div className="params-empty-message">-</div>
            )}
          </div>
        </div>
        <div className="params-subsection">
          <div className="params-column-label">SETUP</div>
          <div className="params-grid">
            {setupLabels.some(label => label) ? (
              setupLabels.map((label, index) => {
                if (!label) return <div className="param-item param-item-empty" key={`gap-${index}`} />;
                return renderParamWithKnob(activePart.part_id, 'fxs', fx.track_id, setupFieldNames[index], setupValues[index], label, undefined, index);
              })
            ) : (
              <div className="params-empty-message">-</div>
            )}
          </div>
        </div>
      </div>
    );
  };

  // Helper function to render FX2 section content (MAIN + SETUP)
  const renderFx2SectionContent = (activePart: PartData, fx: typeof activePart.fxs[0]) => {
    const mainFieldNames = ['fx2_param1', 'fx2_param2', 'fx2_param3', 'fx2_param4', 'fx2_param5', 'fx2_param6'];
    const setupFieldNames = ['fx2_setup1', 'fx2_setup2', 'fx2_setup3', 'fx2_setup4', 'fx2_setup5', 'fx2_setup6'];
    const mainLabels = getFxMainLabels(fx.fx2_type);
    const setupLabels = getFxSetupLabels(fx.fx2_type);
    const mainValues = [fx.fx2_param1, fx.fx2_param2, fx.fx2_param3, fx.fx2_param4, fx.fx2_param5, fx.fx2_param6];
    const setupValues = [fx.fx2_setup1, fx.fx2_setup2, fx.fx2_setup3, fx.fx2_setup4, fx.fx2_setup5, fx.fx2_setup6];

    return (
      <div className="params-vertical-layout">
        <div className="params-subsection">
          <div className="params-column-label">MAIN - {renderFxTypeField(activePart, fx.track_id, 'fx2', fx.fx2_type)}</div>
          <div className="params-grid">
            {mainLabels.some(label => label) ? (
              mainLabels.map((label, index) => {
                if (!label) return <div className="param-item param-item-empty" key={`gap-${index}`} />;
                return renderParamWithKnob(activePart.part_id, 'fxs', fx.track_id, mainFieldNames[index], mainValues[index], label, undefined, index);
              })
            ) : (
              <div className="params-empty-message">-</div>
            )}
          </div>
        </div>
        <div className="params-subsection">
          <div className="params-column-label">SETUP</div>
          <div className="params-grid">
            {setupLabels.some(label => label) ? (
              setupLabels.map((label, index) => {
                if (!label) return <div className="param-item param-item-empty" key={`gap-${index}`} />;
                return renderParamWithKnob(activePart.part_id, 'fxs', fx.track_id, setupFieldNames[index], setupValues[index], label, undefined, index);
              })
            ) : (
              <div className="params-empty-message">-</div>
            )}
          </div>
        </div>
      </div>
    );
  };

  const renderFx1Page = (part: PartData) => {
    // Always use activePartsData to show current state
    const activePart = activePartsData.find(p => p.part_id === part.part_id) || part;
    const isShowingAllTracks = selectedTrack === undefined || selectedTrack < 0;
    const tracksToShow = isShowingAllTracks
      ? activePart.fxs
      : [activePart.fxs[selectedTrack]];

    const mainFieldNames = ['fx1_param1', 'fx1_param2', 'fx1_param3', 'fx1_param4', 'fx1_param5', 'fx1_param6'];
    const setupFieldNames = ['fx1_setup1', 'fx1_setup2', 'fx1_setup3', 'fx1_setup4', 'fx1_setup5', 'fx1_setup6'];

    // Use grid layout when showing all tracks
    if (isShowingAllTracks) {
      return (
        <div className="parts-individual-grid">
          {tracksToShow.map((fx) => {
            const machine = activePart.machines[fx.track_id];
            const machineType = machine.machine_type;
            return (
              <div key={fx.track_id} className="parts-individual-section">
                {renderTrackHeader(activePart, fx.track_id, machineType)}
                {renderFx1SectionContent(activePart, fx)}
              </div>
            );
          })}
        </div>
      );
    }

    // Single track view - use original layout
    return (
      <div className="parts-tracks">
        {tracksToShow.map((fx) => {
          const machine = activePart.machines[fx.track_id];
          const machineType = machine.machine_type;
          const mainLabels = getFxMainLabels(fx.fx1_type);
          const setupLabels = getFxSetupLabels(fx.fx1_type);
          const mainValues = [fx.fx1_param1, fx.fx1_param2, fx.fx1_param3, fx.fx1_param4, fx.fx1_param5, fx.fx1_param6];
          const setupValues = [fx.fx1_setup1, fx.fx1_setup2, fx.fx1_setup3, fx.fx1_setup4, fx.fx1_setup5, fx.fx1_setup6];

          return (
            <div key={fx.track_id} className="parts-track">
              {renderTrackHeader(activePart, fx.track_id, machineType)}

              <div className="parts-params-section">
                <div className="params-column-label">MAIN - {renderFxTypeField(activePart, fx.track_id, 'fx1', fx.fx1_type)}</div>
                <div className="params-grid">
                  {mainLabels.some(label => label) ? (
                    mainLabels.map((label, index) => {
                      if (!label) return <div className="param-item param-item-empty" key={`gap-${index}`} />;
                      return renderParamWithKnob(activePart.part_id, 'fxs', fx.track_id, mainFieldNames[index], mainValues[index], label);
                    })
                  ) : (
                    <div className="params-empty-message">-</div>
                  )}
                </div>
              </div>

              <div className="parts-params-section">
                <div className="params-column-label">SETUP</div>
                <div className="params-grid">
                  {setupLabels.some(label => label) ? (
                    setupLabels.map((label, index) => {
                      if (!label) return <div className="param-item param-item-empty" key={`gap-${index}`} />;
                      return renderParamWithKnob(activePart.part_id, 'fxs', fx.track_id, setupFieldNames[index], setupValues[index], label);
                    })
                  ) : (
                    <div className="params-empty-message">-</div>
                  )}
                </div>
              </div>
            </div>
          );
        })}
      </div>
    );
  };

  const renderFx2Page = (part: PartData) => {
    // Always use activePartsData to show current state
    const activePart = activePartsData.find(p => p.part_id === part.part_id) || part;
    const isShowingAllTracks = selectedTrack === undefined || selectedTrack < 0;
    const tracksToShow = isShowingAllTracks
      ? activePart.fxs
      : [activePart.fxs[selectedTrack]];

    const mainFieldNames = ['fx2_param1', 'fx2_param2', 'fx2_param3', 'fx2_param4', 'fx2_param5', 'fx2_param6'];
    const setupFieldNames = ['fx2_setup1', 'fx2_setup2', 'fx2_setup3', 'fx2_setup4', 'fx2_setup5', 'fx2_setup6'];

    // Use grid layout when showing all tracks
    if (isShowingAllTracks) {
      return (
        <div className="parts-individual-grid">
          {tracksToShow.map((fx) => {
            const machine = activePart.machines[fx.track_id];
            const machineType = machine.machine_type;
            return (
              <div key={fx.track_id} className="parts-individual-section">
                {renderTrackHeader(activePart, fx.track_id, machineType)}
                {renderFx2SectionContent(activePart, fx)}
              </div>
            );
          })}
        </div>
      );
    }

    // Single track view - use original layout
    return (
      <div className="parts-tracks">
        {tracksToShow.map((fx) => {
          const machine = activePart.machines[fx.track_id];
          const machineType = machine.machine_type;
          const mainLabels = getFxMainLabels(fx.fx2_type);
          const setupLabels = getFxSetupLabels(fx.fx2_type);
          const mainValues = [fx.fx2_param1, fx.fx2_param2, fx.fx2_param3, fx.fx2_param4, fx.fx2_param5, fx.fx2_param6];
          const setupValues = [fx.fx2_setup1, fx.fx2_setup2, fx.fx2_setup3, fx.fx2_setup4, fx.fx2_setup5, fx.fx2_setup6];

          return (
            <div key={fx.track_id} className="parts-track">
              {renderTrackHeader(activePart, fx.track_id, machineType)}

              <div className="parts-params-section">
                <div className="params-column-label">MAIN - {renderFxTypeField(activePart, fx.track_id, 'fx2', fx.fx2_type)}</div>
                <div className="params-grid">
                  {mainLabels.some(label => label) ? (
                    mainLabels.map((label, index) => {
                      if (!label) return <div className="param-item param-item-empty" key={`gap-${index}`} />;
                      return renderParamWithKnob(activePart.part_id, 'fxs', fx.track_id, mainFieldNames[index], mainValues[index], label);
                    })
                  ) : (
                    <div className="params-empty-message">-</div>
                  )}
                </div>
              </div>

              <div className="parts-params-section">
                <div className="params-column-label">SETUP</div>
                <div className="params-grid">
                  {setupLabels.some(label => label) ? (
                    setupLabels.map((label, index) => {
                      if (!label) return <div className="param-item param-item-empty" key={`gap-${index}`} />;
                      return renderParamWithKnob(activePart.part_id, 'fxs', fx.track_id, setupFieldNames[index], setupValues[index], label);
                    })
                  ) : (
                    <div className="params-empty-message">-</div>
                  )}
                </div>
              </div>
            </div>
          );
        })}
      </div>
    );
  };

  // MIDI Track Rendering Functions

  // Helper function to render NOTE section content (MAIN + SETUP)
  const renderNoteSectionContent = (activePart: PartData, midi_note: typeof activePart.midi_notes[0]) => (
    <div className="params-vertical-layout">
      <div className="params-subsection">
        <div className="params-column-label">MAIN</div>
        <div className="params-grid">
          {renderParamWithKnob(activePart.part_id, 'midi_notes', midi_note.track_id, 'note', midi_note.note, 'NOTE')}
          {renderParamWithKnob(activePart.part_id, 'midi_notes', midi_note.track_id, 'vel', midi_note.vel, 'VEL')}
          {renderParamWithKnob(activePart.part_id, 'midi_notes', midi_note.track_id, 'len', midi_note.len, 'LEN')}
          {renderParamWithKnob(activePart.part_id, 'midi_notes', midi_note.track_id, 'not2', midi_note.not2, 'NOT2')}
          {renderParamWithKnob(activePart.part_id, 'midi_notes', midi_note.track_id, 'not3', midi_note.not3, 'NOT3')}
          {renderParamWithKnob(activePart.part_id, 'midi_notes', midi_note.track_id, 'not4', midi_note.not4, 'NOT4')}
        </div>
      </div>
      <div className="params-subsection">
        <div className="params-column-label">SETUP</div>
        <div className="params-grid">
          {renderParamWithKnob(activePart.part_id, 'midi_notes', midi_note.track_id, 'chan', midi_note.chan, 'CHAN')}
          {renderParamWithKnob(activePart.part_id, 'midi_notes', midi_note.track_id, 'bank', midi_note.bank, 'BANK')}
          {renderParamWithKnob(activePart.part_id, 'midi_notes', midi_note.track_id, 'prog', midi_note.prog, 'PROG')}
          {renderParamWithKnob(activePart.part_id, 'midi_notes', midi_note.track_id, 'sbnk', midi_note.sbnk, 'SBNK')}
        </div>
      </div>
    </div>
  );

  // Helper function to render ARP section content (MAIN + SETUP)
  const renderArpSectionContent = (activePart: PartData, midi_arp: typeof activePart.midi_arps[0]) => (
    <div className="params-vertical-layout">
      <div className="params-subsection">
        <div className="params-column-label">MAIN</div>
        <div className="params-grid">
          {renderParamWithKnob(activePart.part_id, 'midi_arps', midi_arp.track_id, 'tran', midi_arp.tran, 'TRAN')}
          {renderParamWithKnob(activePart.part_id, 'midi_arps', midi_arp.track_id, 'leg', midi_arp.leg, 'LEG')}
          {renderParamWithKnob(activePart.part_id, 'midi_arps', midi_arp.track_id, 'mode', midi_arp.mode, 'MODE')}
          {renderParamWithKnob(activePart.part_id, 'midi_arps', midi_arp.track_id, 'spd', midi_arp.spd, 'SPD')}
          {renderParamWithKnob(activePart.part_id, 'midi_arps', midi_arp.track_id, 'rnge', midi_arp.rnge, 'RNGE')}
          {renderParamWithKnob(activePart.part_id, 'midi_arps', midi_arp.track_id, 'nlen', midi_arp.nlen, 'NLEN')}
        </div>
      </div>
      <div className="params-subsection">
        <div className="params-column-label">SETUP</div>
        <div className="params-grid">
          {renderParamWithKnob(activePart.part_id, 'midi_arps', midi_arp.track_id, 'len', midi_arp.len, 'LEN')}
          {renderParamWithKnob(activePart.part_id, 'midi_arps', midi_arp.track_id, 'key', midi_arp.key, 'KEY')}
        </div>
      </div>
    </div>
  );

  const renderNotePage = (part: PartData) => {
    // Always use activePartsData to show current state
    const activePart = activePartsData.find(p => p.part_id === part.part_id) || part;
    const isShowingAllTracks = selectedTrack === undefined || selectedTrack === ALL_MIDI_TRACKS;
    const tracksToShow = isShowingAllTracks
      ? activePart.midi_notes
      : [activePart.midi_notes[selectedTrack - 8]];

    // Use grid layout when showing all tracks
    if (isShowingAllTracks) {
      return (
        <div className="parts-individual-grid">
          {tracksToShow.map((midi_note) => (
            <div key={midi_note.track_id} className="parts-individual-section">
              {renderTrackHeader(activePart, midi_note.track_id + 8, "MIDI")}
              {renderNoteSectionContent(activePart, midi_note)}
            </div>
          ))}
        </div>
      );
    }

    // Single track view - use original layout
    return (
      <div className="parts-tracks">
        {tracksToShow.map((midi_note) => (
          <div key={midi_note.track_id} className="parts-track">
            {renderTrackHeader(activePart, midi_note.track_id + 8, "MIDI")}

            <div className="parts-params-section">
              <div className="params-column-label">MAIN</div>
              <div className="params-grid">
                {renderParamWithKnob(activePart.part_id, 'midi_notes', midi_note.track_id, 'note', midi_note.note, 'NOTE')}
                {renderParamWithKnob(activePart.part_id, 'midi_notes', midi_note.track_id, 'vel', midi_note.vel, 'VEL')}
                {renderParamWithKnob(activePart.part_id, 'midi_notes', midi_note.track_id, 'len', midi_note.len, 'LEN')}
                {renderParamWithKnob(activePart.part_id, 'midi_notes', midi_note.track_id, 'not2', midi_note.not2, 'NOT2')}
                {renderParamWithKnob(activePart.part_id, 'midi_notes', midi_note.track_id, 'not3', midi_note.not3, 'NOT3')}
                {renderParamWithKnob(activePart.part_id, 'midi_notes', midi_note.track_id, 'not4', midi_note.not4, 'NOT4')}
              </div>
            </div>

            <div className="parts-params-section">
              <div className="params-column-label">SETUP</div>
              <div className="params-grid">
                {renderParamWithKnob(activePart.part_id, 'midi_notes', midi_note.track_id, 'chan', midi_note.chan, 'CHAN')}
                {renderParamWithKnob(activePart.part_id, 'midi_notes', midi_note.track_id, 'bank', midi_note.bank, 'BANK')}
                {renderParamWithKnob(activePart.part_id, 'midi_notes', midi_note.track_id, 'prog', midi_note.prog, 'PROG')}
                {renderParamWithKnob(activePart.part_id, 'midi_notes', midi_note.track_id, 'sbnk', midi_note.sbnk, 'SBNK')}
              </div>
            </div>
          </div>
        ))}
      </div>
    );
  };

  const renderArpPage = (part: PartData) => {
    // Always use activePartsData to show current state
    const activePart = activePartsData.find(p => p.part_id === part.part_id) || part;
    const isShowingAllTracks = selectedTrack === undefined || selectedTrack === ALL_MIDI_TRACKS;
    const tracksToShow = isShowingAllTracks
      ? activePart.midi_arps
      : [activePart.midi_arps[selectedTrack - 8]];

    // Use grid layout when showing all tracks
    if (isShowingAllTracks) {
      return (
        <div className="parts-individual-grid">
          {tracksToShow.map((midi_arp) => (
            <div key={midi_arp.track_id} className="parts-individual-section">
              {renderTrackHeader(activePart, midi_arp.track_id + 8, "MIDI")}
              {renderArpSectionContent(activePart, midi_arp)}
            </div>
          ))}
        </div>
      );
    }

    // Single track view - use original layout
    return (
      <div className="parts-tracks">
        {tracksToShow.map((midi_arp) => (
          <div key={midi_arp.track_id} className="parts-track">
            {renderTrackHeader(activePart, midi_arp.track_id + 8, "MIDI")}

            <div className="parts-params-section">
              <div className="params-column-label">MAIN</div>
              <div className="params-grid">
                {renderParamWithKnob(activePart.part_id, 'midi_arps', midi_arp.track_id, 'tran', midi_arp.tran, 'TRAN')}
                {renderParamWithKnob(activePart.part_id, 'midi_arps', midi_arp.track_id, 'leg', midi_arp.leg, 'LEG')}
                {renderParamWithKnob(activePart.part_id, 'midi_arps', midi_arp.track_id, 'mode', midi_arp.mode, 'MODE')}
                {renderParamWithKnob(activePart.part_id, 'midi_arps', midi_arp.track_id, 'spd', midi_arp.spd, 'SPD')}
                {renderParamWithKnob(activePart.part_id, 'midi_arps', midi_arp.track_id, 'rnge', midi_arp.rnge, 'RNGE')}
                {renderParamWithKnob(activePart.part_id, 'midi_arps', midi_arp.track_id, 'nlen', midi_arp.nlen, 'NLEN')}
              </div>
            </div>

            <div className="parts-params-section">
              <div className="params-column-label">SETUP</div>
              <div className="params-grid">
                {renderParamWithKnob(activePart.part_id, 'midi_arps', midi_arp.track_id, 'len', midi_arp.len, 'LEN')}
                {renderParamWithKnob(activePart.part_id, 'midi_arps', midi_arp.track_id, 'key', midi_arp.key, 'KEY')}
              </div>
            </div>
          </div>
        ))}
      </div>
    );
  };

  const renderMidiLfoPage = (part: PartData) => {
    // Always use activePartsData to show current state
    const activePart = activePartsData.find(p => p.part_id === part.part_id) || part;
    const isShowingAllTracks = selectedTrack === undefined || selectedTrack === ALL_MIDI_TRACKS;
    const tracksToShow = isShowingAllTracks
      ? activePart.midi_lfos
      : [activePart.midi_lfos[selectedTrack - 8]];

    // Helper to render a single MIDI LFO track section
    const renderMidiLfoTrackSection = (lfo: typeof activePart.midi_lfos[0], isGridMode: boolean) => {
      const lfoData = activeLfoTab === 'LFO1' ? {
        pmtr: lfo.lfo1_pmtr, pmtrField: 'lfo1_pmtr',
        wave: lfo.lfo1_wave, waveField: 'lfo1_wave',
        mult: lfo.lfo1_mult, multField: 'lfo1_mult',
        trig: lfo.lfo1_trig, trigField: 'lfo1_trig',
        spd: lfo.spd1, spdField: 'spd1',
        dep: lfo.dep1, depField: 'dep1',
      } : activeLfoTab === 'LFO2' ? {
        pmtr: lfo.lfo2_pmtr, pmtrField: 'lfo2_pmtr',
        wave: lfo.lfo2_wave, waveField: 'lfo2_wave',
        mult: lfo.lfo2_mult, multField: 'lfo2_mult',
        trig: lfo.lfo2_trig, trigField: 'lfo2_trig',
        spd: lfo.spd2, spdField: 'spd2',
        dep: lfo.dep2, depField: 'dep2',
      } : activeLfoTab === 'LFO3' ? {
        pmtr: lfo.lfo3_pmtr, pmtrField: 'lfo3_pmtr',
        wave: lfo.lfo3_wave, waveField: 'lfo3_wave',
        mult: lfo.lfo3_mult, multField: 'lfo3_mult',
        trig: lfo.lfo3_trig, trigField: 'lfo3_trig',
        spd: lfo.spd3, spdField: 'spd3',
        dep: lfo.dep3, depField: 'dep3',
      } : null;

      return (
        <div key={lfo.track_id} className={isGridMode ? "parts-individual-section" : "parts-track"}>
          {renderTrackHeader(activePart, lfo.track_id + 8, "MIDI")}

          {activeLfoTab !== 'DESIGN' && lfoData ? (
            <div className={isGridMode ? "params-vertical-layout" : "parts-params-section"}>
              <div className={isGridMode ? "params-subsection" : ""}>
                <div className="params-grid">
                  {renderParamWithKnob(activePart.part_id, 'midi_lfos', lfo.track_id, lfoData.pmtrField, lfoData.pmtr, 'PMTR')}
                  {renderParamWithKnob(activePart.part_id, 'midi_lfos', lfo.track_id, lfoData.waveField, lfoData.wave, 'WAVE')}
                  {renderParamWithKnob(activePart.part_id, 'midi_lfos', lfo.track_id, lfoData.multField, lfoData.mult, 'MULT')}
                  {renderParamWithKnob(activePart.part_id, 'midi_lfos', lfo.track_id, lfoData.trigField, lfoData.trig, 'TRIG')}
                  {renderParamWithKnob(activePart.part_id, 'midi_lfos', lfo.track_id, lfoData.spdField, lfoData.spd, 'SPD')}
                  {renderParamWithKnob(activePart.part_id, 'midi_lfos', lfo.track_id, lfoData.depField, lfoData.dep, 'DEP')}
                </div>
              </div>
            </div>
          ) : (
            renderLfoEnvelope(lfo, activePart.part_id, 'midi_lfos', lfo.track_id)
          )}
        </div>
      );
    };

    return (
      <div className="parts-lfo-layout">
        {/* LFO Vertical Sidebar */}
        <div className="parts-lfo-sidebar">
          <button
            className={`parts-tab ${activeLfoTab === 'LFO1' ? 'active' : ''}`}
            title={sectionHelp('LFO 1')}
            onClick={() => setActiveLfoTab('LFO1')}
          >
            LFO 1
          </button>
          <button
            className={`parts-tab ${activeLfoTab === 'LFO2' ? 'active' : ''}`}
            title={sectionHelp('LFO 2')}
            onClick={() => setActiveLfoTab('LFO2')}
          >
            LFO 2
          </button>
          <button
            className={`parts-tab ${activeLfoTab === 'LFO3' ? 'active' : ''}`}
            title={sectionHelp('LFO 3')}
            onClick={() => setActiveLfoTab('LFO3')}
          >
            LFO 3
          </button>
          <button
            className={`parts-tab ${activeLfoTab === 'DESIGN' ? 'active' : ''}`}
            title={sectionHelp('DESIGN')}
            onClick={() => setActiveLfoTab('DESIGN')}
          >
            DESIGN
          </button>
        </div>

        {/* Use 2-column grid layout when showing all tracks */}
        {isShowingAllTracks ? (
          <div className="parts-lfo-individual-grid">
            {tracksToShow.map((lfo) => renderMidiLfoTrackSection(lfo, true))}
          </div>
        ) : (
          <div className="parts-tracks" style={{ flex: 1 }}>
            {tracksToShow.map((lfo) => renderMidiLfoTrackSection(lfo, false))}
          </div>
        )}
      </div>
    );
  };

  // Helper function to render CTRL1 section content (MAIN + SETUP)
  const renderCtrl1SectionContent = (activePart: PartData, midi_ctrl1: typeof activePart.midi_ctrl1s[0]) => (
    <div className="params-vertical-layout">
      <div className="params-subsection">
        <div className="params-column-label">MAIN</div>
        <div className="params-grid">
          {renderParamWithKnob(activePart.part_id, 'midi_ctrl1s', midi_ctrl1.track_id, 'pb', midi_ctrl1.pb, 'PB')}
          {renderParamWithKnob(activePart.part_id, 'midi_ctrl1s', midi_ctrl1.track_id, 'at', midi_ctrl1.at, 'AT')}
          {renderParamWithKnob(activePart.part_id, 'midi_ctrl1s', midi_ctrl1.track_id, 'cc1', midi_ctrl1.cc1, 'CC1')}
          {renderParamWithKnob(activePart.part_id, 'midi_ctrl1s', midi_ctrl1.track_id, 'cc2', midi_ctrl1.cc2, 'CC2')}
          {renderParamWithKnob(activePart.part_id, 'midi_ctrl1s', midi_ctrl1.track_id, 'cc3', midi_ctrl1.cc3, 'CC3')}
          {renderParamWithKnob(activePart.part_id, 'midi_ctrl1s', midi_ctrl1.track_id, 'cc4', midi_ctrl1.cc4, 'CC4')}
        </div>
      </div>
      <div className="params-subsection">
        <div className="params-column-label">SETUP</div>
        <div className="params-grid">
          {renderParamWithKnob(activePart.part_id, 'midi_ctrl1s', midi_ctrl1.track_id, 'cc1_num', midi_ctrl1.cc1_num, 'CC1#')}
          {renderParamWithKnob(activePart.part_id, 'midi_ctrl1s', midi_ctrl1.track_id, 'cc2_num', midi_ctrl1.cc2_num, 'CC2#')}
          {renderParamWithKnob(activePart.part_id, 'midi_ctrl1s', midi_ctrl1.track_id, 'cc3_num', midi_ctrl1.cc3_num, 'CC3#')}
          {renderParamWithKnob(activePart.part_id, 'midi_ctrl1s', midi_ctrl1.track_id, 'cc4_num', midi_ctrl1.cc4_num, 'CC4#')}
        </div>
      </div>
    </div>
  );

  // Helper function to render CTRL2 section content (MAIN + SETUP)
  const renderCtrl2SectionContent = (activePart: PartData, midi_ctrl2: typeof activePart.midi_ctrl2s[0]) => (
    <div className="params-vertical-layout">
      <div className="params-subsection">
        <div className="params-column-label">MAIN</div>
        <div className="params-grid">
          {renderParamWithKnob(activePart.part_id, 'midi_ctrl2s', midi_ctrl2.track_id, 'cc5', midi_ctrl2.cc5, 'CC5')}
          {renderParamWithKnob(activePart.part_id, 'midi_ctrl2s', midi_ctrl2.track_id, 'cc6', midi_ctrl2.cc6, 'CC6')}
          {renderParamWithKnob(activePart.part_id, 'midi_ctrl2s', midi_ctrl2.track_id, 'cc7', midi_ctrl2.cc7, 'CC7')}
          {renderParamWithKnob(activePart.part_id, 'midi_ctrl2s', midi_ctrl2.track_id, 'cc8', midi_ctrl2.cc8, 'CC8')}
          {renderParamWithKnob(activePart.part_id, 'midi_ctrl2s', midi_ctrl2.track_id, 'cc9', midi_ctrl2.cc9, 'CC9')}
          {renderParamWithKnob(activePart.part_id, 'midi_ctrl2s', midi_ctrl2.track_id, 'cc10', midi_ctrl2.cc10, 'CC10')}
        </div>
      </div>
      <div className="params-subsection">
        <div className="params-column-label">SETUP</div>
        <div className="params-grid">
          {renderParamWithKnob(activePart.part_id, 'midi_ctrl2s', midi_ctrl2.track_id, 'cc5_num', midi_ctrl2.cc5_num, 'CC5#')}
          {renderParamWithKnob(activePart.part_id, 'midi_ctrl2s', midi_ctrl2.track_id, 'cc6_num', midi_ctrl2.cc6_num, 'CC6#')}
          {renderParamWithKnob(activePart.part_id, 'midi_ctrl2s', midi_ctrl2.track_id, 'cc7_num', midi_ctrl2.cc7_num, 'CC7#')}
          {renderParamWithKnob(activePart.part_id, 'midi_ctrl2s', midi_ctrl2.track_id, 'cc8_num', midi_ctrl2.cc8_num, 'CC8#')}
          {renderParamWithKnob(activePart.part_id, 'midi_ctrl2s', midi_ctrl2.track_id, 'cc9_num', midi_ctrl2.cc9_num, 'CC9#')}
          {renderParamWithKnob(activePart.part_id, 'midi_ctrl2s', midi_ctrl2.track_id, 'cc10_num', midi_ctrl2.cc10_num, 'CC10#')}
        </div>
      </div>
    </div>
  );

  const renderCtrl1Page = (part: PartData) => {
    // Always use activePartsData to show current state
    const activePart = activePartsData.find(p => p.part_id === part.part_id) || part;
    const isShowingAllTracks = selectedTrack === undefined || selectedTrack === ALL_MIDI_TRACKS;
    const tracksToShow = isShowingAllTracks
      ? activePart.midi_ctrl1s
      : [activePart.midi_ctrl1s[selectedTrack - 8]];

    // Use grid layout when showing all tracks
    if (isShowingAllTracks) {
      return (
        <div className="parts-individual-grid">
          {tracksToShow.map((midi_ctrl1) => (
            <div key={midi_ctrl1.track_id} className="parts-individual-section">
              {renderTrackHeader(activePart, midi_ctrl1.track_id + 8, "MIDI")}
              {renderCtrl1SectionContent(activePart, midi_ctrl1)}
            </div>
          ))}
        </div>
      );
    }

    // Single track view - use original layout
    return (
      <div className="parts-tracks">
        {tracksToShow.map((midi_ctrl1) => (
          <div key={midi_ctrl1.track_id} className="parts-track">
            {renderTrackHeader(activePart, midi_ctrl1.track_id + 8, "MIDI")}

            <div className="parts-params-section">
              <div className="params-column-label">MAIN</div>
              <div className="params-grid">
                {renderParamWithKnob(activePart.part_id, 'midi_ctrl1s', midi_ctrl1.track_id, 'pb', midi_ctrl1.pb, 'PB')}
                {renderParamWithKnob(activePart.part_id, 'midi_ctrl1s', midi_ctrl1.track_id, 'at', midi_ctrl1.at, 'AT')}
                {renderParamWithKnob(activePart.part_id, 'midi_ctrl1s', midi_ctrl1.track_id, 'cc1', midi_ctrl1.cc1, 'CC1')}
                {renderParamWithKnob(activePart.part_id, 'midi_ctrl1s', midi_ctrl1.track_id, 'cc2', midi_ctrl1.cc2, 'CC2')}
                {renderParamWithKnob(activePart.part_id, 'midi_ctrl1s', midi_ctrl1.track_id, 'cc3', midi_ctrl1.cc3, 'CC3')}
                {renderParamWithKnob(activePart.part_id, 'midi_ctrl1s', midi_ctrl1.track_id, 'cc4', midi_ctrl1.cc4, 'CC4')}
              </div>
            </div>

            <div className="parts-params-section">
              <div className="params-column-label">SETUP</div>
              <div className="params-grid">
                {renderParamWithKnob(activePart.part_id, 'midi_ctrl1s', midi_ctrl1.track_id, 'cc1_num', midi_ctrl1.cc1_num, 'CC1#')}
                {renderParamWithKnob(activePart.part_id, 'midi_ctrl1s', midi_ctrl1.track_id, 'cc2_num', midi_ctrl1.cc2_num, 'CC2#')}
                {renderParamWithKnob(activePart.part_id, 'midi_ctrl1s', midi_ctrl1.track_id, 'cc3_num', midi_ctrl1.cc3_num, 'CC3#')}
                {renderParamWithKnob(activePart.part_id, 'midi_ctrl1s', midi_ctrl1.track_id, 'cc4_num', midi_ctrl1.cc4_num, 'CC4#')}
              </div>
            </div>
          </div>
        ))}
      </div>
    );
  };

  const renderCtrl2Page = (part: PartData) => {
    // Always use activePartsData to show current state
    const activePart = activePartsData.find(p => p.part_id === part.part_id) || part;
    const isShowingAllTracks = selectedTrack === undefined || selectedTrack === ALL_MIDI_TRACKS;
    const tracksToShow = isShowingAllTracks
      ? activePart.midi_ctrl2s
      : [activePart.midi_ctrl2s[selectedTrack - 8]];

    // Use grid layout when showing all tracks
    if (isShowingAllTracks) {
      return (
        <div className="parts-individual-grid">
          {tracksToShow.map((midi_ctrl2) => (
            <div key={midi_ctrl2.track_id} className="parts-individual-section">
              {renderTrackHeader(activePart, midi_ctrl2.track_id + 8, "MIDI")}
              {renderCtrl2SectionContent(activePart, midi_ctrl2)}
            </div>
          ))}
        </div>
      );
    }

    // Single track view - use original layout
    return (
      <div className="parts-tracks">
        {tracksToShow.map((midi_ctrl2) => (
          <div key={midi_ctrl2.track_id} className="parts-track">
            {renderTrackHeader(activePart, midi_ctrl2.track_id + 8, "MIDI")}

            <div className="parts-params-section">
              <div className="params-column-label">MAIN</div>
              <div className="params-grid">
                {renderParamWithKnob(activePart.part_id, 'midi_ctrl2s', midi_ctrl2.track_id, 'cc5', midi_ctrl2.cc5, 'CC5')}
                {renderParamWithKnob(activePart.part_id, 'midi_ctrl2s', midi_ctrl2.track_id, 'cc6', midi_ctrl2.cc6, 'CC6')}
                {renderParamWithKnob(activePart.part_id, 'midi_ctrl2s', midi_ctrl2.track_id, 'cc7', midi_ctrl2.cc7, 'CC7')}
                {renderParamWithKnob(activePart.part_id, 'midi_ctrl2s', midi_ctrl2.track_id, 'cc8', midi_ctrl2.cc8, 'CC8')}
                {renderParamWithKnob(activePart.part_id, 'midi_ctrl2s', midi_ctrl2.track_id, 'cc9', midi_ctrl2.cc9, 'CC9')}
                {renderParamWithKnob(activePart.part_id, 'midi_ctrl2s', midi_ctrl2.track_id, 'cc10', midi_ctrl2.cc10, 'CC10')}
              </div>
            </div>

            <div className="parts-params-section">
              <div className="params-column-label">SETUP</div>
              <div className="params-grid">
                {renderParamWithKnob(activePart.part_id, 'midi_ctrl2s', midi_ctrl2.track_id, 'cc5_num', midi_ctrl2.cc5_num, 'CC5#')}
                {renderParamWithKnob(activePart.part_id, 'midi_ctrl2s', midi_ctrl2.track_id, 'cc6_num', midi_ctrl2.cc6_num, 'CC6#')}
                {renderParamWithKnob(activePart.part_id, 'midi_ctrl2s', midi_ctrl2.track_id, 'cc7_num', midi_ctrl2.cc7_num, 'CC7#')}
                {renderParamWithKnob(activePart.part_id, 'midi_ctrl2s', midi_ctrl2.track_id, 'cc8_num', midi_ctrl2.cc8_num, 'CC8#')}
                {renderParamWithKnob(activePart.part_id, 'midi_ctrl2s', midi_ctrl2.track_id, 'cc9_num', midi_ctrl2.cc9_num, 'CC9#')}
                {renderParamWithKnob(activePart.part_id, 'midi_ctrl2s', midi_ctrl2.track_id, 'cc10_num', midi_ctrl2.cc10_num, 'CC10#')}
              </div>
            </div>
          </div>
        ))}
      </div>
    );
  };

  // Render all Audio pages - same style as individual tabs with MAIN/SETUP side by side
  const renderAllAudioPages = (part: PartData) => {
    // Always use activePartsData to show current state
    const activePart = activePartsData.find(p => p.part_id === part.part_id) || part;
    const tracksToShow = selectedTrack !== undefined && selectedTrack >= 0 && selectedTrack <= 7
      ? [selectedTrack]
      : [0, 1, 2, 3, 4, 5, 6, 7];

    return (
      <div className="parts-tracks full-width">
        {tracksToShow.map((trackIdx) => {
          const machine = activePart.machines[trackIdx];
          const amp = activePart.amps[trackIdx];
          const lfo = activePart.lfos[trackIdx];
          const fx = activePart.fxs[trackIdx];
          const machineType = machine.machine_type;
          const fx1MainLabels = getFxMainLabels(fx.fx1_type);
          const fx2MainLabels = getFxMainLabels(fx.fx2_type);
          const fx1SetupLabels = getFxSetupLabels(fx.fx1_type);
          const fx2SetupLabels = getFxSetupLabels(fx.fx2_type);
          const fx1MainValues = [fx.fx1_param1, fx.fx1_param2, fx.fx1_param3, fx.fx1_param4, fx.fx1_param5, fx.fx1_param6];
          const fx2MainValues = [fx.fx2_param1, fx.fx2_param2, fx.fx2_param3, fx.fx2_param4, fx.fx2_param5, fx.fx2_param6];
          const fx1SetupValues = [fx.fx1_setup1, fx.fx1_setup2, fx.fx1_setup3, fx.fx1_setup4, fx.fx1_setup5, fx.fx1_setup6];
          const fx2SetupValues = [fx.fx2_setup1, fx.fx2_setup2, fx.fx2_setup3, fx.fx2_setup4, fx.fx2_setup5, fx.fx2_setup6];

          return (
            <div key={trackIdx} className="parts-track parts-track-wide">
              {renderTrackHeader(activePart, trackIdx, machineType, { withSample: true, withLevels: true })}

              {/* Row 1: SRC, AMP, LFO1, LFO2 */}
              <div className="parts-all-row">
                {/* SRC Section */}
                <div className="parts-all-section">
                  <div className="params-label">SRC</div>
                  <div className="params-vertical-layout">
                    <div className="params-subsection">
                      <div className="params-column-label">MAIN</div>
                      <div className="params-grid">
                        {machineType === 'Thru' ? (
                          <>
                            {renderParamWithKnob(activePart.part_id, 'machines', trackIdx, 'machine_params.in_ab', machine.machine_params.in_ab, 'INAB', undefined, undefined, machine.machine_type)}
                            {renderParamWithKnob(activePart.part_id, 'machines', trackIdx, 'machine_params.vol_ab', machine.machine_params.vol_ab, 'VOL', undefined, undefined, machine.machine_type)}
                            {renderParamWithKnob(activePart.part_id, 'machines', trackIdx, 'machine_params.in_cd', machine.machine_params.in_cd, 'INCD', undefined, undefined, machine.machine_type)}
                            {renderParamWithKnob(activePart.part_id, 'machines', trackIdx, 'machine_params.vol_cd', machine.machine_params.vol_cd, 'VOL', undefined, undefined, machine.machine_type)}
                          </>
                        ) : machineType === 'Neighbor' ? (
                          <div className="params-empty-message">-</div>
                        ) : machineType === 'Pickup' ? (
                          <>
                            {renderParamWithKnob(activePart.part_id, 'machines', trackIdx, 'machine_params.ptch', machine.machine_params.ptch, 'PITCH', undefined, undefined, machine.machine_type)}
                            {renderParamWithKnob(activePart.part_id, 'machines', trackIdx, 'machine_params.dir', machine.machine_params.dir, 'DIR', undefined, undefined, machine.machine_type)}
                            {renderParamWithKnob(activePart.part_id, 'machines', trackIdx, 'machine_params.len', machine.machine_params.len, 'LEN', undefined, undefined, machine.machine_type)}
                            {renderParamWithKnob(activePart.part_id, 'machines', trackIdx, 'machine_params.gain', machine.machine_params.gain, 'GAIN', undefined, undefined, machine.machine_type)}
                            {renderParamWithKnob(activePart.part_id, 'machines', trackIdx, 'machine_params.op', machine.machine_params.op, 'OP', undefined, undefined, machine.machine_type)}
                          </>
                        ) : (
                          <>
                            {renderParamWithKnob(activePart.part_id, 'machines', trackIdx, 'machine_params.ptch', machine.machine_params.ptch, 'PTCH', undefined, undefined, machine.machine_type)}
                            {renderParamWithKnob(activePart.part_id, 'machines', trackIdx, 'machine_params.strt', machine.machine_params.strt, 'STRT', undefined, undefined, machine.machine_type)}
                            {renderParamWithKnob(activePart.part_id, 'machines', trackIdx, 'machine_params.len', machine.machine_params.len, 'LEN', undefined, undefined, machine.machine_type)}
                            {renderParamWithKnob(activePart.part_id, 'machines', trackIdx, 'machine_params.rate', machine.machine_params.rate, 'RATE', undefined, undefined, machine.machine_type)}
                            {renderParamWithKnob(activePart.part_id, 'machines', trackIdx, 'machine_params.rtrg', machine.machine_params.rtrg, 'RTRG', undefined, undefined, machine.machine_type)}
                            {renderParamWithKnob(activePart.part_id, 'machines', trackIdx, 'machine_params.rtim', machine.machine_params.rtim, 'RTIM', undefined, undefined, machine.machine_type)}
                          </>
                        )}
                      </div>
                    </div>
                    <div className="params-subsection">
                      <div className="params-column-label">SETUP</div>
                      <div className="params-grid">
                        {machineType === 'Thru' || machineType === 'Neighbor' ? (
                          <div className="params-empty-message">-</div>
                        ) : machineType === 'Pickup' ? (
                          <>
                            {renderParamWithKnob(activePart.part_id, 'machines', trackIdx, 'machine_setup.tstr', machine.machine_setup.tstr, 'TSTR', undefined, undefined, machine.machine_type)}
                            {renderParamWithKnob(activePart.part_id, 'machines', trackIdx, 'machine_setup.tsns', machine.machine_setup.tsns, 'TSNS', undefined, undefined, machine.machine_type)}
                          </>
                        ) : (
                          <>
                            {renderParamWithKnob(activePart.part_id, 'machines', trackIdx, 'machine_setup.xloop', machine.machine_setup.xloop, 'LOOP', undefined, undefined, machine.machine_type)}
                            {renderParamWithKnob(activePart.part_id, 'machines', trackIdx, 'machine_setup.slic', machine.machine_setup.slic, 'SLIC', undefined, undefined, machine.machine_type)}
                            {renderParamWithKnob(activePart.part_id, 'machines', trackIdx, 'machine_setup.len', machine.machine_setup.len, 'LEN', undefined, undefined, machine.machine_type)}
                            {renderParamWithKnob(activePart.part_id, 'machines', trackIdx, 'machine_setup.rate', machine.machine_setup.rate, 'RATE', undefined, undefined, machine.machine_type)}
                            {renderParamWithKnob(activePart.part_id, 'machines', trackIdx, 'machine_setup.tstr', machine.machine_setup.tstr, 'TSTR', undefined, undefined, machine.machine_type)}
                            {renderParamWithKnob(activePart.part_id, 'machines', trackIdx, 'machine_setup.tsns', machine.machine_setup.tsns, 'TSNS', undefined, undefined, machine.machine_type)}
                          </>
                        )}
                      </div>
                    </div>
                  </div>
                </div>

                {/* AMP Section */}
                <div className="parts-all-section">
                  <div className="params-label">AMP</div>
                  <div className="params-vertical-layout">
                    <div className="params-subsection">
                      <div className="params-column-label">MAIN</div>
                      <div className="params-grid">
                        {renderParamWithKnob(activePart.part_id, 'amps', trackIdx, 'atk', amp.atk, 'ATK')}
                        {renderParamWithKnob(activePart.part_id, 'amps', trackIdx, 'hold', amp.hold, 'HOLD')}
                        {renderParamWithKnob(activePart.part_id, 'amps', trackIdx, 'rel', amp.rel, 'REL')}
                        {renderParamWithKnob(activePart.part_id, 'amps', trackIdx, 'vol', amp.vol, 'VOL')}
                        {renderParamWithKnob(activePart.part_id, 'amps', trackIdx, 'bal', amp.bal, 'BAL')}
                      </div>
                    </div>
                    <div className="params-subsection">
                      <div className="params-column-label">SETUP</div>
                      <div className="params-grid">
                        {renderParamWithKnob(activePart.part_id, 'amps', trackIdx, 'amp_setup_amp', amp.amp_setup_amp, 'AMP')}
                        {renderParamWithKnob(activePart.part_id, 'amps', trackIdx, 'amp_setup_sync', amp.amp_setup_sync, 'SYNC')}
                        {renderParamWithKnob(activePart.part_id, 'amps', trackIdx, 'amp_setup_atck', amp.amp_setup_atck, 'ATCK')}
                        {renderParamWithKnob(activePart.part_id, 'amps', trackIdx, 'amp_setup_fx1', amp.amp_setup_fx1, 'FX1')}
                        {renderParamWithKnob(activePart.part_id, 'amps', trackIdx, 'amp_setup_fx2', amp.amp_setup_fx2, 'FX2')}
                      </div>
                    </div>
                  </div>
                </div>

                {/* LFO 1 and LFO 2 Section */}
                <div className="parts-all-section">
                  <div className="params-label">LFO 1 / LFO 2</div>
                  <div className="params-vertical-layout">
                    <div className="params-subsection">
                      <div className="params-column-label">LFO 1</div>
                      <div className="params-grid">
                        {renderParamWithKnob(activePart.part_id, 'lfos', trackIdx, 'lfo1_pmtr', lfo.lfo1_pmtr, 'PMTR', undefined, undefined, activePart.machines[trackIdx]?.machine_type)}
                        {renderParamWithKnob(activePart.part_id, 'lfos', trackIdx, 'lfo1_wave', lfo.lfo1_wave, 'WAVE')}
                        {renderParamWithKnob(activePart.part_id, 'lfos', trackIdx, 'lfo1_mult', lfo.lfo1_mult, 'MULT')}
                        {renderParamWithKnob(activePart.part_id, 'lfos', trackIdx, 'lfo1_trig', lfo.lfo1_trig, 'TRIG')}
                        {renderParamWithKnob(activePart.part_id, 'lfos', trackIdx, 'spd1', lfo.spd1, 'SPD')}
                        {renderParamWithKnob(activePart.part_id, 'lfos', trackIdx, 'dep1', lfo.dep1, 'DEP')}
                      </div>
                    </div>
                    <div className="params-subsection">
                      <div className="params-column-label">LFO 2</div>
                      <div className="params-grid">
                        {renderParamWithKnob(activePart.part_id, 'lfos', trackIdx, 'lfo2_pmtr', lfo.lfo2_pmtr, 'PMTR', undefined, undefined, activePart.machines[trackIdx]?.machine_type)}
                        {renderParamWithKnob(activePart.part_id, 'lfos', trackIdx, 'lfo2_wave', lfo.lfo2_wave, 'WAVE')}
                        {renderParamWithKnob(activePart.part_id, 'lfos', trackIdx, 'lfo2_mult', lfo.lfo2_mult, 'MULT')}
                        {renderParamWithKnob(activePart.part_id, 'lfos', trackIdx, 'lfo2_trig', lfo.lfo2_trig, 'TRIG')}
                        {renderParamWithKnob(activePart.part_id, 'lfos', trackIdx, 'spd2', lfo.spd2, 'SPD')}
                        {renderParamWithKnob(activePart.part_id, 'lfos', trackIdx, 'dep2', lfo.dep2, 'DEP')}
                      </div>
                    </div>
                  </div>
                </div>

                {/* LFO 3 and DESIGN Section */}
                <div className="parts-all-section">
                  <div className="params-label">LFO 3 / DESIGN</div>
                  <div className="params-vertical-layout">
                    <div className="params-subsection">
                      <div className="params-column-label">LFO 3</div>
                      <div className="params-grid">
                        {renderParamWithKnob(activePart.part_id, 'lfos', trackIdx, 'lfo3_pmtr', lfo.lfo3_pmtr, 'PMTR', undefined, undefined, activePart.machines[trackIdx]?.machine_type)}
                        {renderParamWithKnob(activePart.part_id, 'lfos', trackIdx, 'lfo3_wave', lfo.lfo3_wave, 'WAVE')}
                        {renderParamWithKnob(activePart.part_id, 'lfos', trackIdx, 'lfo3_mult', lfo.lfo3_mult, 'MULT')}
                        {renderParamWithKnob(activePart.part_id, 'lfos', trackIdx, 'lfo3_trig', lfo.lfo3_trig, 'TRIG')}
                        {renderParamWithKnob(activePart.part_id, 'lfos', trackIdx, 'spd3', lfo.spd3, 'SPD')}
                        {renderParamWithKnob(activePart.part_id, 'lfos', trackIdx, 'dep3', lfo.dep3, 'DEP')}
                      </div>
                    </div>
                    <div className="params-subsection">
                      <div className="params-column-label">DESIGN</div>
                      {renderLfoEnvelope(lfo, activePart.part_id, 'lfos', trackIdx)}
                    </div>
                  </div>
                </div>
              </div>

              {/* Row 2: FX1, FX2, REC */}
              <div className="parts-all-row">
                {/* FX1 Section */}
                <div className="parts-all-section">
                  <div className="params-label">FX1 - {renderFxTypeField(activePart, trackIdx, 'fx1', fx.fx1_type)}</div>
                  <div className="params-vertical-layout">
                    <div className="params-subsection">
                      <div className="params-column-label">MAIN</div>
                      <div className="params-grid">
                        {fx1MainLabels.some(label => label) ? (
                          fx1MainLabels.map((label, index) => {
                            if (!label) return <div className="param-item param-item-empty" key={`gap-${index}`} />;
                            const fieldName = `fx1_param${index + 1}`;
                            return renderParamWithKnob(activePart.part_id, 'fxs', trackIdx, fieldName, fx1MainValues[index], label, undefined, index);
                          })
                        ) : (
                          <div className="params-empty-message">-</div>
                        )}
                      </div>
                    </div>
                    <div className="params-subsection">
                      <div className="params-column-label">SETUP</div>
                      <div className="params-grid">
                        {fx1SetupLabels.some(label => label) ? (
                          fx1SetupLabels.map((label, index) => {
                            if (!label) return <div className="param-item param-item-empty" key={`gap-${index}`} />;
                            const fieldName = `fx1_setup${index + 1}`;
                            return renderParamWithKnob(activePart.part_id, 'fxs', trackIdx, fieldName, fx1SetupValues[index], label, undefined, index);
                          })
                        ) : (
                          <div className="params-empty-message">-</div>
                        )}
                      </div>
                    </div>
                  </div>
                </div>

                {/* FX2 Section */}
                <div className="parts-all-section">
                  <div className="params-label">FX2 - {renderFxTypeField(activePart, trackIdx, 'fx2', fx.fx2_type)}</div>
                  <div className="params-vertical-layout">
                    <div className="params-subsection">
                      <div className="params-column-label">MAIN</div>
                      <div className="params-grid">
                        {fx2MainLabels.some(label => label) ? (
                          fx2MainLabels.map((label, index) => {
                            if (!label) return <div className="param-item param-item-empty" key={`gap-${index}`} />;
                            const fieldName = `fx2_param${index + 1}`;
                            return renderParamWithKnob(activePart.part_id, 'fxs', trackIdx, fieldName, fx2MainValues[index], label, undefined, index);
                          })
                        ) : (
                          <div className="params-empty-message">-</div>
                        )}
                      </div>
                    </div>
                    <div className="params-subsection">
                      <div className="params-column-label">SETUP</div>
                      <div className="params-grid">
                        {fx2SetupLabels.some(label => label) ? (
                          fx2SetupLabels.map((label, index) => {
                            if (!label) return <div className="param-item param-item-empty" key={`gap-${index}`} />;
                            const fieldName = `fx2_setup${index + 1}`;
                            return renderParamWithKnob(activePart.part_id, 'fxs', trackIdx, fieldName, fx2SetupValues[index], label, undefined, index);
                          })
                        ) : (
                          <div className="params-empty-message">-</div>
                        )}
                      </div>
                    </div>
                  </div>
                </div>

                {/* REC Section - the track recorder's two setup pages */}
                <div className="parts-all-section">
                  <div className="params-label">REC</div>
                  {renderRecSectionContent(activePart, trackIdx)}
                </div>
              </div>
            </div>
          );
        })}
      </div>
    );
  };

  // Render all MIDI pages - 2-row layout matching Audio tracks
  const renderAllMidiPages = (part: PartData) => {
    // Always use activePartsData to show current state
    const activePart = activePartsData.find(p => p.part_id === part.part_id) || part;
    const tracksToShow = selectedTrack !== undefined && selectedTrack >= 8
      ? [selectedTrack - 8]
      : [0, 1, 2, 3, 4, 5, 6, 7];

    return (
      <div className="parts-tracks full-width">
        {tracksToShow.map((trackIdx) => {
          const midi_note = activePart.midi_notes[trackIdx];
          const midi_arp = activePart.midi_arps[trackIdx];
          const midi_lfo = activePart.midi_lfos[trackIdx];
          const midi_ctrl1 = activePart.midi_ctrl1s[trackIdx];
          const midi_ctrl2 = activePart.midi_ctrl2s[trackIdx];

          return (
            <div key={trackIdx} className="parts-track parts-track-wide">
              {renderTrackHeader(activePart, trackIdx + 8, "MIDI")}

              {/* Row 1: NOTE, ARP, LFO1, LFO2 */}
              <div className="parts-all-row">
                {/* NOTE Section */}
                <div className="parts-all-section">
                  <div className="params-label">NOTE</div>
                  <div className="params-vertical-layout">
                    <div className="params-subsection">
                      <div className="params-column-label">MAIN</div>
                      <div className="params-grid">
                        {renderParamWithKnob(activePart.part_id, 'midi_notes', trackIdx, 'note', midi_note.note, 'NOTE')}
                        {renderParamWithKnob(activePart.part_id, 'midi_notes', trackIdx, 'vel', midi_note.vel, 'VEL')}
                        {renderParamWithKnob(activePart.part_id, 'midi_notes', trackIdx, 'len', midi_note.len, 'LEN')}
                        {renderParamWithKnob(activePart.part_id, 'midi_notes', trackIdx, 'not2', midi_note.not2, 'NOT2')}
                        {renderParamWithKnob(activePart.part_id, 'midi_notes', trackIdx, 'not3', midi_note.not3, 'NOT3')}
                        {renderParamWithKnob(activePart.part_id, 'midi_notes', trackIdx, 'not4', midi_note.not4, 'NOT4')}
                      </div>
                    </div>
                    <div className="params-subsection">
                      <div className="params-column-label">SETUP</div>
                      <div className="params-grid">
                        {renderParamWithKnob(activePart.part_id, 'midi_notes', trackIdx, 'chan', midi_note.chan, 'CHAN')}
                        {renderParamWithKnob(activePart.part_id, 'midi_notes', trackIdx, 'bank', midi_note.bank, 'BANK')}
                        {renderParamWithKnob(activePart.part_id, 'midi_notes', trackIdx, 'prog', midi_note.prog, 'PROG')}
                        {renderParamWithKnob(activePart.part_id, 'midi_notes', trackIdx, 'sbnk', midi_note.sbnk, 'SBNK')}
                      </div>
                    </div>
                  </div>
                </div>

                {/* ARP Section */}
                <div className="parts-all-section">
                  <div className="params-label">ARP</div>
                  <div className="params-vertical-layout">
                    <div className="params-subsection">
                      <div className="params-column-label">MAIN</div>
                      <div className="params-grid">
                        {renderParamWithKnob(activePart.part_id, 'midi_arps', trackIdx, 'tran', midi_arp.tran, 'TRAN')}
                        {renderParamWithKnob(activePart.part_id, 'midi_arps', trackIdx, 'leg', midi_arp.leg, 'LEG')}
                        {renderParamWithKnob(activePart.part_id, 'midi_arps', trackIdx, 'mode', midi_arp.mode, 'MODE')}
                        {renderParamWithKnob(activePart.part_id, 'midi_arps', trackIdx, 'spd', midi_arp.spd, 'SPD')}
                        {renderParamWithKnob(activePart.part_id, 'midi_arps', trackIdx, 'rnge', midi_arp.rnge, 'RNGE')}
                        {renderParamWithKnob(activePart.part_id, 'midi_arps', trackIdx, 'nlen', midi_arp.nlen, 'NLEN')}
                      </div>
                    </div>
                    <div className="params-subsection">
                      <div className="params-column-label">SETUP</div>
                      <div className="params-grid">
                        {renderParamWithKnob(activePart.part_id, 'midi_arps', trackIdx, 'len', midi_arp.len, 'LEN')}
                        {renderParamWithKnob(activePart.part_id, 'midi_arps', trackIdx, 'key', midi_arp.key, 'KEY')}
                      </div>
                    </div>
                  </div>
                </div>

                {/* LFO 1 and LFO 2 Section */}
                <div className="parts-all-section">
                  <div className="params-label">LFO 1 / LFO 2</div>
                  <div className="params-vertical-layout">
                    <div className="params-subsection">
                      <div className="params-column-label">LFO 1</div>
                      <div className="params-grid">
                        {renderParamWithKnob(activePart.part_id, 'midi_lfos', trackIdx, 'lfo1_pmtr', midi_lfo.lfo1_pmtr, 'PMTR')}
                        {renderParamWithKnob(activePart.part_id, 'midi_lfos', trackIdx, 'lfo1_wave', midi_lfo.lfo1_wave, 'WAVE')}
                        {renderParamWithKnob(activePart.part_id, 'midi_lfos', trackIdx, 'lfo1_mult', midi_lfo.lfo1_mult, 'MULT')}
                        {renderParamWithKnob(activePart.part_id, 'midi_lfos', trackIdx, 'lfo1_trig', midi_lfo.lfo1_trig, 'TRIG')}
                        {renderParamWithKnob(activePart.part_id, 'midi_lfos', trackIdx, 'spd1', midi_lfo.spd1, 'SPD')}
                        {renderParamWithKnob(activePart.part_id, 'midi_lfos', trackIdx, 'dep1', midi_lfo.dep1, 'DEP')}
                      </div>
                    </div>
                    <div className="params-subsection">
                      <div className="params-column-label">LFO 2</div>
                      <div className="params-grid">
                        {renderParamWithKnob(activePart.part_id, 'midi_lfos', trackIdx, 'lfo2_pmtr', midi_lfo.lfo2_pmtr, 'PMTR')}
                        {renderParamWithKnob(activePart.part_id, 'midi_lfos', trackIdx, 'lfo2_wave', midi_lfo.lfo2_wave, 'WAVE')}
                        {renderParamWithKnob(activePart.part_id, 'midi_lfos', trackIdx, 'lfo2_mult', midi_lfo.lfo2_mult, 'MULT')}
                        {renderParamWithKnob(activePart.part_id, 'midi_lfos', trackIdx, 'lfo2_trig', midi_lfo.lfo2_trig, 'TRIG')}
                        {renderParamWithKnob(activePart.part_id, 'midi_lfos', trackIdx, 'spd2', midi_lfo.spd2, 'SPD')}
                        {renderParamWithKnob(activePart.part_id, 'midi_lfos', trackIdx, 'dep2', midi_lfo.dep2, 'DEP')}
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              {/* Row 2: LFO3, DESIGN, CTRL1, CTRL2 */}
              <div className="parts-all-row">
                {/* LFO 3 and DESIGN Section */}
                <div className="parts-all-section">
                  <div className="params-label">LFO 3 / DESIGN</div>
                  <div className="params-vertical-layout">
                    <div className="params-subsection">
                      <div className="params-column-label">LFO 3</div>
                      <div className="params-grid">
                        {renderParamWithKnob(activePart.part_id, 'midi_lfos', trackIdx, 'lfo3_pmtr', midi_lfo.lfo3_pmtr, 'PMTR')}
                        {renderParamWithKnob(activePart.part_id, 'midi_lfos', trackIdx, 'lfo3_wave', midi_lfo.lfo3_wave, 'WAVE')}
                        {renderParamWithKnob(activePart.part_id, 'midi_lfos', trackIdx, 'lfo3_mult', midi_lfo.lfo3_mult, 'MULT')}
                        {renderParamWithKnob(activePart.part_id, 'midi_lfos', trackIdx, 'lfo3_trig', midi_lfo.lfo3_trig, 'TRIG')}
                        {renderParamWithKnob(activePart.part_id, 'midi_lfos', trackIdx, 'spd3', midi_lfo.spd3, 'SPD')}
                        {renderParamWithKnob(activePart.part_id, 'midi_lfos', trackIdx, 'dep3', midi_lfo.dep3, 'DEP')}
                      </div>
                    </div>
                    <div className="params-subsection">
                      <div className="params-column-label">DESIGN</div>
                      {renderLfoEnvelope(midi_lfo, activePart.part_id, 'midi_lfos', trackIdx)}
                    </div>
                  </div>
                </div>

                {/* CTRL1 Section */}
                <div className="parts-all-section">
                  <div className="params-label">CTRL 1</div>
                  <div className="params-vertical-layout">
                    <div className="params-subsection">
                      <div className="params-column-label">MAIN</div>
                      <div className="params-grid">
                        {renderParamWithKnob(activePart.part_id, 'midi_ctrl1s', trackIdx, 'pb', midi_ctrl1.pb, 'PB')}
                        {renderParamWithKnob(activePart.part_id, 'midi_ctrl1s', trackIdx, 'at', midi_ctrl1.at, 'AT')}
                        {renderParamWithKnob(activePart.part_id, 'midi_ctrl1s', trackIdx, 'cc1', midi_ctrl1.cc1, 'CC1')}
                        {renderParamWithKnob(activePart.part_id, 'midi_ctrl1s', trackIdx, 'cc2', midi_ctrl1.cc2, 'CC2')}
                        {renderParamWithKnob(activePart.part_id, 'midi_ctrl1s', trackIdx, 'cc3', midi_ctrl1.cc3, 'CC3')}
                        {renderParamWithKnob(activePart.part_id, 'midi_ctrl1s', trackIdx, 'cc4', midi_ctrl1.cc4, 'CC4')}
                      </div>
                    </div>
                    <div className="params-subsection">
                      <div className="params-column-label">SETUP</div>
                      <div className="params-grid">
                        {renderParamWithKnob(activePart.part_id, 'midi_ctrl1s', trackIdx, 'cc1_num', midi_ctrl1.cc1_num, 'CC1#')}
                        {renderParamWithKnob(activePart.part_id, 'midi_ctrl1s', trackIdx, 'cc2_num', midi_ctrl1.cc2_num, 'CC2#')}
                        {renderParamWithKnob(activePart.part_id, 'midi_ctrl1s', trackIdx, 'cc3_num', midi_ctrl1.cc3_num, 'CC3#')}
                        {renderParamWithKnob(activePart.part_id, 'midi_ctrl1s', trackIdx, 'cc4_num', midi_ctrl1.cc4_num, 'CC4#')}
                      </div>
                    </div>
                  </div>
                </div>

                {/* CTRL2 Section */}
                <div className="parts-all-section">
                  <div className="params-label">CTRL 2</div>
                  <div className="params-vertical-layout">
                    <div className="params-subsection">
                      <div className="params-column-label">MAIN</div>
                      <div className="params-grid">
                        {renderParamWithKnob(activePart.part_id, 'midi_ctrl2s', trackIdx, 'cc5', midi_ctrl2.cc5, 'CC5')}
                        {renderParamWithKnob(activePart.part_id, 'midi_ctrl2s', trackIdx, 'cc6', midi_ctrl2.cc6, 'CC6')}
                        {renderParamWithKnob(activePart.part_id, 'midi_ctrl2s', trackIdx, 'cc7', midi_ctrl2.cc7, 'CC7')}
                        {renderParamWithKnob(activePart.part_id, 'midi_ctrl2s', trackIdx, 'cc8', midi_ctrl2.cc8, 'CC8')}
                        {renderParamWithKnob(activePart.part_id, 'midi_ctrl2s', trackIdx, 'cc9', midi_ctrl2.cc9, 'CC9')}
                        {renderParamWithKnob(activePart.part_id, 'midi_ctrl2s', trackIdx, 'cc10', midi_ctrl2.cc10, 'CC10')}
                      </div>
                    </div>
                    <div className="params-subsection">
                      <div className="params-column-label">SETUP</div>
                      <div className="params-grid">
                        {renderParamWithKnob(activePart.part_id, 'midi_ctrl2s', trackIdx, 'cc5_num', midi_ctrl2.cc5_num, 'CC5#')}
                        {renderParamWithKnob(activePart.part_id, 'midi_ctrl2s', trackIdx, 'cc6_num', midi_ctrl2.cc6_num, 'CC6#')}
                        {renderParamWithKnob(activePart.part_id, 'midi_ctrl2s', trackIdx, 'cc7_num', midi_ctrl2.cc7_num, 'CC7#')}
                        {renderParamWithKnob(activePart.part_id, 'midi_ctrl2s', trackIdx, 'cc8_num', midi_ctrl2.cc8_num, 'CC8#')}
                        {renderParamWithKnob(activePart.part_id, 'midi_ctrl2s', trackIdx, 'cc9_num', midi_ctrl2.cc9_num, 'CC9#')}
                        {renderParamWithKnob(activePart.part_id, 'midi_ctrl2s', trackIdx, 'cc10_num', midi_ctrl2.cc10_num, 'CC10#')}
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          );
        })}
      </div>
    );
  };

  // Every return puts the LFO design window at the same spot (second child of a
  // fragment): a portal is remounted when its parent moves, and every Undo and Redo
  // swaps the loading return for the main one while the window must stay as it is.
  const withLfoWindow = (body: React.ReactNode) => (
    <>
      {body}
      {renderLfoWindow()}
    </>
  );

  if (loading) {
    return withLfoWindow(<div className="parts-panel-loading">Loading Parts data...</div>);
  }

  if (error) {
    return withLfoWindow(<div className="parts-panel-error">Error loading Parts: {error}</div>);
  }

  if (partsData.length === 0) {
    return withLfoWindow(<div className="parts-panel-empty">No Parts data available</div>);
  }

  const activePart = partsData[activePartIndex];

  return withLfoWindow(
    <div
      className={`bank-card ${modifiedPartIds.size > 0 ? 'edit-mode' : ''}`}
      data-bank-id={bankId}
      onContextMenu={isEditMode ? e => commits.openFieldMenu(e, activePartIndex) : undefined}
    >
      <div className="bank-card-header">
        <div className="bank-card-header-left">
          <h3>{bankName} - Parts</h3>
        </div>
        <PartSaveControls
          state={commits}
          activePartIndex={activePartIndex}
          partNames={partNames}
          visible={isEditMode}
        />
        <div className="parts-part-tabs">
          {partNames.map((partName, index) => (
            <button
              key={index}
              className={`parts-part-tab ${activePartIndex === index ? 'active' : ''} ${modifiedPartIds.has(index) ? 'modified' : ''}`}
              onClick={() => setActivePartIndex(index)}
              onContextMenu={isEditMode ? e => commits.openTabMenu(e, index) : undefined}
              title={[
                `${partName} (${index + 1}) - ${sectionHelp('Part')}`,
                modifiedPartIds.has(index)
                  ? 'Modified. Save keeps the changes; Reload discards them.'
                  : null,
              ].filter(Boolean).join('\n')}
            >
              {partName} ({index + 1})<span className={`unsaved-indicator ${modifiedPartIds.has(index) ? 'visible' : ''}`}>*</span>
            </button>
          ))}
        </div>
      </div>

      {/* Page Tabs - Audio or MIDI based on selected track */}
      <div className="parts-page-tabs" ref={pageTabsWheelRef}>
        {!isMidiTrack ? (
          <>
            <button
              className={`parts-tab ${activePageIndex === -1 ? 'active' : ''}`}
              onClick={() => setActivePageIndex(-1)}
              title={pageHelp('All')}
            >
              All
            </button>
            <button
              className={`parts-tab ${activePageIndex === 0 ? 'active' : ''}`}
              onClick={() => setActivePageIndex(0)}
              title={pageHelp('SRC')}
            >
              SRC
            </button>
            <button
              className={`parts-tab ${activePageIndex === 1 ? 'active' : ''}`}
              onClick={() => setActivePageIndex(1)}
              title={pageHelp('AMP')}
            >
              AMP
            </button>
            <button
              className={`parts-tab ${activePageIndex === 2 ? 'active' : ''}`}
              onClick={() => setActivePageIndex(2)}
              title={pageHelp('LFO')}
            >
              LFO
            </button>
            <button
              className={`parts-tab ${activePageIndex === 3 ? 'active' : ''}`}
              onClick={() => setActivePageIndex(3)}
              title={pageHelp('FX1')}
            >
              FX1
            </button>
            <button
              className={`parts-tab ${activePageIndex === 4 ? 'active' : ''}`}
              onClick={() => setActivePageIndex(4)}
              title={pageHelp('FX2')}
            >
              FX2
            </button>
            <button
              className={`parts-tab ${activePageIndex === 5 ? 'active' : ''}`}
              onClick={() => setActivePageIndex(5)}
              title={pageHelp('REC')}
            >
              REC
            </button>
          </>
        ) : (
          <>
            <button
              className={`parts-tab ${activePageIndex === -1 ? 'active' : ''}`}
              onClick={() => setActivePageIndex(-1)}
              title={pageHelp('All')}
            >
              All
            </button>
            <button
              className={`parts-tab ${activePageIndex === 0 ? 'active' : ''}`}
              onClick={() => setActivePageIndex(0)}
              title={pageHelp('NOTE')}
            >
              NOTE
            </button>
            <button
              className={`parts-tab ${activePageIndex === 1 ? 'active' : ''}`}
              onClick={() => setActivePageIndex(1)}
              title={pageHelp('ARP')}
            >
              ARP
            </button>
            <button
              className={`parts-tab ${activePageIndex === 2 ? 'active' : ''}`}
              onClick={() => setActivePageIndex(2)}
              title={pageHelp('LFO')}
            >
              LFO
            </button>
            <button
              className={`parts-tab ${activePageIndex === 3 ? 'active' : ''}`}
              onClick={() => setActivePageIndex(3)}
              title={pageHelp('CTRL 1')}
            >
              CTRL 1
            </button>
            <button
              className={`parts-tab ${activePageIndex === 4 ? 'active' : ''}`}
              onClick={() => setActivePageIndex(4)}
              title={pageHelp('CTRL 2')}
            >
              CTRL 2
            </button>
          </>
        )}
      </div>

      {/* Content for selected part */}
      <div className="parts-content centered">
        {activePart && !isMidiTrack && (
          <>
            {activeAudioPage === 'ALL' && renderAllAudioPages(activePart)}
            {activeAudioPage === 'SRC' && renderSrcPage(activePart)}
            {activeAudioPage === 'AMP' && renderAmpPage(activePart)}
            {activeAudioPage === 'LFO' && renderLfoPage(activePart)}
            {activeAudioPage === 'FX1' && renderFx1Page(activePart)}
            {activeAudioPage === 'FX2' && renderFx2Page(activePart)}
            {activeAudioPage === 'REC' && renderRecPage(activePart)}
          </>
        )}
        {activePart && isMidiTrack && (
          <>
            {activeMidiPage === 'ALL' && renderAllMidiPages(activePart)}
            {activeMidiPage === 'NOTE' && renderNotePage(activePart)}
            {activeMidiPage === 'ARP' && renderArpPage(activePart)}
            {activeMidiPage === 'LFO' && renderMidiLfoPage(activePart)}
            {activeMidiPage === 'CTRL1' && renderCtrl1Page(activePart)}
            {activeMidiPage === 'CTRL2' && renderCtrl2Page(activePart)}
          </>
        )}
      </div>

      {slotPicker && sampleSlots && (
        <SlotPickerModal
          pool={slotPicker.pool}
          slots={slotPicker.pool === 'Static' ? sampleSlots.static_slots : sampleSlots.flex_slots}
          currentSlotId={slotPicker.current}
          projectPath={projectPath}
          trackLabel={`T${slotPicker.trackId + 1}`}
          partLabel={partNames[slotPicker.partId] ?? `Part ${slotPicker.partId + 1}`}
          onPick={(slotIdZeroBased) => {
            const field = slotPicker.pool === 'Static' ? 'static_slot_id' : 'flex_slot_id';
            updatePartParamLocal(slotPicker.partId, 'machines', slotPicker.trackId, field, slotIdZeroBased);
            savePart(slotPicker.partId, { slotAssignmentChanged: true });
          }}
          onClearCurrentSlot={() => {
            // The track stays on its slot and the slot is emptied, which is the state
            // the device leaves behind. The bank does not change, so the Part is not
            // marked modified - only the pool is written.
            invoke('clear_sample_slots', {
              path: projectPath,
              slotType: slotPicker.pool.toUpperCase(),
              slotIndices: [slotPicker.current + 1],
            }).then(() => {
              onWriteStatusChange?.(writeStatus.success('Sample slot emptied'));
              setTimeout(() => onWriteStatusChange?.(writeStatus.idle()), 2000);
              onPoolChanged?.();
            }).catch(err => {
              console.error('Failed to clear the sample slot:', err);
              onWriteStatusChange?.(writeStatus.error('Could not empty the slot'));
              setTimeout(() => onWriteStatusChange?.(writeStatus.idle()), 3000);
            });
          }}
          onClose={() => setSlotPicker(null)}
        />
      )}
    </div>
  );
}
