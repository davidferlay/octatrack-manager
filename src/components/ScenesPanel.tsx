import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { WriteStatus, writeStatus } from '../types/writeStatus';
import { FieldSpec, clampToSpec } from '../utils/partFieldSpecs';
import { fieldHelp, helpTitle } from '../utils/partFieldHelp';
import {
  Slot, SceneData, SceneTrackLocks, ScenesResponse, slotsForTrack, emptyTracks, countLocks,
  sceneAssignments, AssignmentRow, lockAt, savedNote, mixerSlots, MIXER_TRACK,
} from './sceneModel';
import { randomizedTracks, type RandomizeBounds } from './sceneRandomize';
import { SceneRandomizeModal } from './SceneRandomizeModal';
import { SceneValue } from './SceneValue';

export type { ScenesResponse } from './sceneModel';
import { useWheelStep } from '../utils/wheelStep';
import { usePartCommits, PartSaveControls } from './PartSaveControls';
import { SceneMatrix, SceneCompare, SceneTrackName, lockMarks } from './SceneViews';
import { scenePath } from '../utils/partLocks';
import './ScenesPanel.css';

interface ScenesPanelProps {
  projectPath: string;
  bankId: string;
  bankName: string;
  partId: number;
  partNames: string[];
  isEditMode?: boolean;
  onPartChange: (partId: number) => void;
  onWriteStatusChange?: (status: WriteStatus) => void;
  /** Already read by the project page, so the tab opens on data rather than a spinner. */
  preloaded?: ScenesResponse;
  /** Bumped when the bank was rewritten underneath us, so it is read again. */
  reloadKey?: number;
  /** Go to param from the diffs window: show where one of these values is edited. */
  onGoToParam?: (partIndex: number, paths: string[]) => void;
  /** Backs a bank up before its first write of this Edit mode session. */
  backUpBank?: (bankId: string) => Promise<void>;
  /** Which scene is open. Held by the project page so it survives leaving the tab. */
  selectedScene: number;
  onSceneChange: (sceneId: number) => void;
}

/**
 * One end of the crossfader, named and muted in the same control.
 *
 * Muting is FUNC + SCENE A/B on the hardware, and it is the letter itself that the
 * device shows crossed out - so the letter is the switch here too, rather than a second
 * thing beside it. It is kept with the project rather than with the Part, so it holds
 * across Part and pattern changes, which is also why a scene full of locks can appear
 * to do nothing.
 */
function EndLabel({ end, muted, editable, onToggle }: {
  end: 'A' | 'B';
  muted: boolean;
  editable: boolean;
  onToggle: () => void;
}) {
  const state = muted
    ? `Scene slot ${end} is MUTED: its locks are disregarded and the Part's own values apply at that end.`
    : `Scene slot ${end} is live, so the scene assigned to it applies.`;
  return (
    <button
      type="button"
      className={`crossfader-end-label ${muted ? 'muted' : ''}`}
      aria-pressed={muted}
      aria-label={`Scene slot ${end}, ${muted ? 'muted' : 'live'}`}
      disabled={!editable}
      onClick={onToggle}
      title={`${state} Click to ${muted ? 'unmute' : 'mute'} it, as FUNC + SCENE ${end} does on the device. Kept with the project, not with the Part.`}
    >
      {end}
    </button>
  );
}

/**
 * A Part's sixteen scenes: which parameters each one holds, and at what.
 *
 * A scene is a snapshot of parameter values that the crossfader morphs towards. It is
 * not a copy of the whole Part - it records only the parameters put into it, and every
 * other one carries on from the Part itself. That is why this reads as a list of what a
 * scene holds rather than as a second set of parameter pages.
 */
/** How long a run of edits settles before the bank is rewritten, as the Parts editor. */

const SAVE_DELAY = 500;

export function ScenesPanel({
  projectPath, bankId, bankName, partId, partNames, isEditMode = false,
  onPartChange, onWriteStatusChange, preloaded, reloadKey, selectedScene, onSceneChange, onGoToParam,
  backUpBank,
}: ScenesPanelProps) {
  const [data, setData] = useState<ScenesResponse | null>(preloaded ?? null);
  const [error, setError] = useState<string | null>(null);
  // The scene number means the same thing in every Part and every bank, so the one the
  // project page remembers is used as it is rather than clamped or reset
  const selected = selectedScene;
  const [showAll, setShowAll] = useState(false);
  const [randomizeOpen, setRandomizeOpen] = useState(false);
  const [clipboard, setClipboard] = useState<{
    from: number; tracks: SceneTrackLocks[]; xdir: SceneData['xdir'];
  } | null>(null);
  // One track's worth, kept apart from the whole-scene clipboard so taking a copy of
  // one track does not throw away a scene already copied
  const [trackClip, setTrackClip] = useState<
    { from: number; trackId: number; track: SceneTrackLocks } | null
  >(null);
  // Writes still waiting out their delay, one per thing being written
  const pendingWrites = useRef<Record<string, {
    timer: ReturnType<typeof setTimeout>; what: string; run: () => Promise<unknown>;
  }>>({});

  /** Runs one queued write now, whether its timer fired or a flush asked. */
  const fireWrite = useCallback((key: string): Promise<void> => {
    const pending = pendingWrites.current[key];
    if (!pending) return Promise.resolve();
    clearTimeout(pending.timer);
    delete pendingWrites.current[key];
    const { what } = pending;
    return pending.run()
      .then(() => {
        onWriteStatusChange?.(writeStatus.success(`${what} saved`));
        setTimeout(() => onWriteStatusChange?.(writeStatus.idle()), 2000);
      })
      .catch(err => {
        console.error(`Failed to save the ${what.toLowerCase()}:`, err);
        onWriteStatusChange?.(writeStatus.error(`Could not save the ${what.toLowerCase()}`));
        setTimeout(() => onWriteStatusChange?.(writeStatus.idle()), 3000);
      });
  }, [onWriteStatusChange]);

  /**
   * Writes everything still queued, and resolves once it is in the file. Reload, Revert
   * and Lock work on the file: a scene write that landed after them would put back the
   * values they had just changed.
   */
  const flushWrites = useCallback(
    async () => { await Promise.all(Object.keys(pendingWrites.current).map(fireWrite)); },
    [fireWrite],
  );

  // Scene data lives in the Part, so this editor writes the same `parts.unsaved` the
  // Parts editor does and offers the device's same way back from it
  const commits = usePartCommits({
    projectPath, bankId, partNames, onWriteStatusChange, goTo: onGoToParam,
    // Reload puts the saved Part back, so every scene in it has to be read again
    onReloaded: () => { reload(); },
    onError: setError,
    reloadKey,
    flush: flushWrites,
    backUpBank,
  });
  const { markModified, adoptBankState, readCopies, refreshLocks, writeBank } = commits;

  // The Part's saved copy, so values that differ from it can say what Save and Reload
  // would overwrite. Only read while the Part holds edits and has one.
  const [saved, setSaved] = useState<ScenesResponse | null>(null);
  const comparing = isEditMode && commits.modifiedPartIds.has(partId)
    && commits.partsSavedState[partId] === 1;
  useEffect(() => {
    if (!comparing) {
      setSaved(null);
      return;
    }
    let live = true;
    readCopies(partId).then(
      copies => live && setSaved(copies.saved?.scenes ?? null),
      () => live && setSaved(null),
    );
    return () => { live = false; };
  }, [comparing, partId, readCopies, reloadKey]);

  /** What the saved copy holds at a position of the selected scene, when compared. */
  const savedAt = (trackId: number, slot: Slot) =>
    (saved ? lockAt(saved, selected, trackId, slot.page, slot.index) : undefined);

  const reload = useCallback(() => {
    invoke<ScenesResponse>('load_scenes', { path: projectPath, bankId, partId })
      .then(response => {
        setData(response);
        adoptBankState(response.parts_edited_bitmask, response.parts_saved_state);
      })
      .catch(err => setError(String(err)));
  }, [projectPath, bankId, partId, adoptBankState]);

  // Read ahead by the project page where it could be, so switching to this tab - or
  // to All Banks - shows the scenes rather than a row of "Reading bank...". Anything
  // not read ahead is still read here, so this works either way.
  useEffect(() => {
    let current = true;
    setError(null);
    if (preloaded) {
      setData(preloaded);
      adoptBankState(preloaded.parts_edited_bitmask, preloaded.parts_saved_state);
      return;
    }
    setData(null);
    invoke<ScenesResponse>('load_scenes', { path: projectPath, bankId, partId })
      .then(response => {
        if (!current) return;
        setData(response);
        adoptBankState(response.parts_edited_bitmask, response.parts_saved_state);
      })
      .catch(err => { if (current) setError(String(err)); });
    return () => { current = false; };
    // reloadKey changes when an undo rewrote the files: the scenes are read again in
    // place, so which view is open and which scene is chosen are left alone
  }, [projectPath, bankId, partId, adoptBankState, preloaded, reloadKey]);

  useEffect(() => () => {
    for (const { timer } of Object.values(pendingWrites.current)) clearTimeout(timer);
  }, []);

  /**
   * Queues a write, the way the Parts editor queues one behind its knobs.
   *
   * Nothing here goes to the file as it is typed or dragged: a run of keystrokes or
   * wheel notches would otherwise be a run of bank rewrites. One timer per thing being
   * written, so moving the crossfader does not cancel a scene edit still in flight.
   */
  const queueWrite = useCallback((
    key: string, what: string, run: () => Promise<unknown>,
  ) => {
    clearTimeout(pendingWrites.current[key]?.timer);
    onWriteStatusChange?.(writeStatus.writing());
    pendingWrites.current[key] = {
      what, run, timer: setTimeout(() => { void fireWrite(key); }, SAVE_DELAY),
    };
  }, [onWriteStatusChange, fireWrite]);

  /**
   * Writes a whole scene.
   *
   * One call covers everything a scene needs - changing a value, taking a parameter out,
   * putting one in, pasting another scene over this one, emptying it - because they
   * differ only in what is sent. The device records "not held" as a value of its own,
   * so there is nothing special about removing one.
   */
  const writeScene = useCallback((
    sceneId: number, tracks: SceneTrackLocks[], newXdir?: SceneData['xdir'],
  ) => {
    // Sent every time: a write still waiting is replaced by the next one of its scene,
    // which would otherwise drop the change a Clear or a Paste had just made
    const xdir = newXdir ?? data?.scenes[sceneId].xdir ?? [null, null];
    setData(prev => prev && {
      ...prev,
      scenes: prev.scenes.map(s => s.scene_id === sceneId
        ? { ...s, tracks, xdir, locked_count: countLocks(tracks, xdir) }
        : s),
    });
    markModified(partId);
    queueWrite(`scene:${sceneId}`, `Scene ${sceneId + 1}`, () => writeBank(
      'save_scene', { partId, sceneId, tracks, xdir },
    ).then(refreshLocks));
  }, [writeBank, partId, data, markModified, queueWrite, refreshLocks]);

  const scene = data?.scenes[selected];

  /**
   * A passing note about the edit just made.
   *
   * It floats rather than sitting in the panel: these are remarks about a move, not
   * states of the panel, so anywhere inline would push the controls about as they came
   * and went. The CSS fades it out; the timer clears it just after.
   */
  /** Which way the Part is being read: one scene, all sixteen, or two side by side. */
  const [view, setView] = useState<'detail' | 'matrix' | 'compare'>('detail');
  /**
   * Where a right-click on the grid opened the menu, and on which scene.
   *
   * Assigning an end is the one thing the grid cannot already do by clicking, and it
   * is what the two cards are for - so it belongs on the cards rather than only in
   * the drop-downs under the fader.
   */
  const [sceneMenu, setSceneMenu] = useState<
    { x: number; y: number; sceneId: number } | null
  >(null);
  const sceneMenuRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!sceneMenu) return;
    // Only a press outside closes it: a press on the menu itself is the one that is
    // about to become a click on one of its buttons
    const onDown = (event: MouseEvent) => {
      if (!sceneMenuRef.current?.contains(event.target as Node)) setSceneMenu(null);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setSceneMenu(null);
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [sceneMenu]);

  /**
   * The two scenes the comparison reads, as scene ids or null for "follow the end".
   *
   * It opens on the crossfader's own ends, which is the comparison the device cannot
   * show. Following them rather than copying them means moving an end re-reads.
   */
  const [compareSides, setCompareSides] = useState<{
    left: number | null; right: number | null;
  }>({ left: null, right: null });

  /**
   * The scenes Paste, Clear and Randomize act on.
   *
   * The matrix lays every scene out at once, so it is where several are picked at a
   * time (Shift for a run, Ctrl for one more); the comparison acts on both of its
   * sides; the scene view on the one it shows.
   */
  const [extra, setExtra] = useState<number[]>([]);
  const targets = useMemo(() => {
    if (view === 'compare' && data) {
      return [...new Set([compareSides.left ?? data.scene_a, compareSides.right ?? data.scene_b])];
    }
    if (view === 'matrix') return [...new Set([selected, ...extra])].sort((a, b) => a - b);
    return [selected];
  }, [view, data, compareSides, selected, extra]);
  const scenesNamed = (ids: number[]) => (ids.length === 1
    ? `Scene ${ids[0] + 1}`
    : `Scenes ${ids.map(id => id + 1).join(', ')}`);

  const selectOne = useCallback((sceneId: number) => {
    setExtra([]);
    onSceneChange(sceneId);
  }, [onSceneChange]);

  /** A click on a scene in the grid or a matrix heading, with its modifier keys. */
  const pickScene = useCallback((
    sceneId: number, mods: { shiftKey: boolean; ctrlKey: boolean; metaKey: boolean },
  ) => {
    if (view === 'matrix' && mods.shiftKey) {
      // A run from the selected scene, which stays the anchor
      const lo = Math.min(selected, sceneId);
      setExtra(Array.from({ length: Math.abs(selected - sceneId) + 1 }, (_, i) => lo + i));
      return;
    }
    if (view === 'matrix' && (mods.ctrlKey || mods.metaKey)) {
      const next = targets.includes(sceneId)
        ? targets.filter(id => id !== sceneId)
        : [...targets, sceneId];
      if (next.length === 0) return;
      if (!next.includes(selected)) onSceneChange(Math.min(...next));
      setExtra(next);
      return;
    }
    selectOne(sceneId);
    // In the comparison the grid picks what is being compared against, which is the
    // thing being looked at there
    if (view === 'compare') setCompareSides(prev => ({ ...prev, left: sceneId }));
  }, [view, selected, targets, onSceneChange, selectOne]);

  const [tip, setTip] = useState<string | null>(null);
  const tipTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const showTip = useCallback((message: string) => {
    if (tipTimer.current) clearTimeout(tipTimer.current);
    setTip(message);
    tipTimer.current = setTimeout(() => setTip(null), 2800);
  }, []);
  useEffect(() => () => {
    if (tipTimer.current) clearTimeout(tipTimer.current);
  }, []);

  /**
   * Moves one or both ends of the crossfader.
   *
   * Which scenes it sits between belongs to the Part, not to either scene, so this is
   * written on its own and leaves what the scenes hold untouched.
   */
  const setCrossfader = useCallback((sceneA: number, sceneB: number) => {
    setData(prev => prev && { ...prev, scene_a: sceneA, scene_b: sceneB });
    // Said at the moment the ends are made equal, which is when it is worth knowing
    if (sceneA === sceneB) {
      showTip('Both ends are the same scene, so moving the fader changes nothing');
    }
    markModified(partId);
    queueWrite('crossfader', 'Crossfader', () => writeBank(
      'save_crossfader', { partId, sceneA, sceneB },
    ).then(refreshLocks));
  }, [writeBank, partId, markModified, queueWrite, showTip, refreshLocks]);

  /**
   * Mutes or unmutes one end.
   *
   * Unlike everything else here this is a project setting, not a Part or scene one, so
   * it is written to the project file and is the same whichever Part is open.
   */
  const setSceneMute = useCallback((end: 'A' | 'B', muted: boolean) => {
    setData(prev => prev && (end === 'A'
      ? { ...prev, scene_a_muted: muted }
      : { ...prev, scene_b_muted: muted }));
    // No markModified: this is project state, not Part data, so there is nothing for
    // Save or Reload Part to do with it
    queueWrite(`mute:${end}`, `Scene ${end} mute`, () =>
      invoke('save_scene_mute', { path: projectPath, end, muted })
        .catch(err => {
          // Put it back: the device still has it the other way round
          setData(prev => prev && (end === 'A'
            ? { ...prev, scene_a_muted: !muted }
            : { ...prev, scene_b_muted: !muted }));
          throw err;
        }));
  }, [projectPath, queueWrite]);

  /**
   * One track's worth of a scene, taken from one scene and put into another.
   *
   * Scenes are mostly built a track at a time - a filter sweep on one track, a volume
   * drop on another - so moving one track's settings to the next scene is the edit
   * that comes up, and copying the whole scene to get it would bring seven other
   * tracks along with it.
   *
   * It only ever goes back into the same track: position four of the SRC page is a
   * different parameter on a Flex machine than on a Pickup one, so the same bytes in
   * another track would not mean the same thing.
   */
  const copyTrack = useCallback((trackId: number) => {
    const track = scene?.tracks.find(t => t.track_id === trackId);
    if (!scene || !track) return;
    setTrackClip({ from: scene.scene_id, trackId, track });
    showTip(`T${trackId + 1} scene params copied from scene ${scene.scene_id + 1}`);
  }, [scene, showTip]);

  const pasteTrack = useCallback((trackId: number) => {
    if (!scene || !trackClip || trackClip.trackId !== trackId) return;
    writeScene(scene.scene_id, scene.tracks.map(t => (
      t.track_id === trackId ? { ...trackClip.track, track_id: trackId } : t
    )));
    showTip(
      `T${trackId + 1} scene params from scene ${trackClip.from + 1}`
      + ` put into scene ${scene.scene_id + 1}`,
    );
  }, [scene, trackClip, writeScene, showTip]);

  // The row of sixteen is one control, so the wheel runs through it anywhere over the
  // grid rather than only over a card - there is no "label" here to keep clear
  const gridWheelRef = useWheelStep(
    (by: 1 | -1) => selectOne(Math.min(15, Math.max(0, selected + by))),
    null,
  );

  /** Copies what one end's scene holds into the other end's scene. */
  const copyEnd = useCallback((from: 'A' | 'B', to: 'A' | 'B') => {
    if (!data) return;
    const source = from === 'A' ? data.scene_a : data.scene_b;
    const target = to === 'A' ? data.scene_a : data.scene_b;
    if (source === target) return;
    writeScene(target, data.scenes[source].tracks, data.scenes[source].xdir);
    onSceneChange(target);
    showTip(`Scene ${source + 1} copied into scene ${target + 1}, the ${to} end`);
  }, [data, writeScene, showTip, onSceneChange]);

  /**
   * Exchanges what the two ends' scenes hold.
   *
   * The ends keep pointing where they point: what changes is the scenes themselves, so
   * a fader move that built towards one sound now builds towards the other. Both
   * scenes are read before either is written, or the second write would copy back what
   * the first one just put there.
   */
  const swapEnds = useCallback(() => {
    if (!data) return;
    const { scene_a: a, scene_b: b } = data;
    if (a === b) return;
    const { [a]: atA, [b]: atB } = data.scenes;
    writeScene(a, atB.tracks, atB.xdir);
    writeScene(b, atA.tracks, atA.xdir);
    showTip(`Scenes ${a + 1} and ${b + 1} swapped, so the A and B ends trade places`);
  }, [data, writeScene, showTip]);

  /**
   * Gives every value each target scene holds a new one, at random.
   *
   * Only the parameters it already holds are touched: which parameters a scene reaches
   * for is the musical decision, and the values are the part worth shuffling. Each one
   * stays inside its own legal range, gaps included.
   */
  const randomise = useCallback(() => {
    if (!data) return;
    const roll = (spec: FieldSpec) =>
      clampToSpec(spec.min + Math.floor(Math.random() * (spec.max - spec.min + 1)), spec);

    for (const id of targets) {
      const tracks = data.scenes[id].tracks.map(track => {
        const slots = slotsForTrack(
          track,
          data.machine_types[track.track_id],
          data.fx1_types[track.track_id],
          data.fx2_types[track.track_id],
        );
        const next: SceneTrackLocks = {
          ...track,
          machine: [...track.machine], lfo: [...track.lfo], amp: [...track.amp],
          fx1: [...track.fx1], fx2: [...track.fx2],
        };
        for (const slot of slots) {
          if (slot.value === null) continue;
          if (slot.page === 'xlv') next.xlv = roll(slot.spec);
          else if (slot.page !== 'xdir') next[slot.page][slot.index] = roll(slot.spec);
        }
        return next;
      });
      writeScene(id, tracks);
    }
    showTip(`${scenesNamed(targets)} randomized, within each parameter's own range`);
  }, [data, targets, writeScene, showTip]);

  /** Every parameter this Part holds, which is what the popover offers to reroll. The
   *  inputs' XDIR is left alone, as a reroll of everything leaves it. */
  const assignments = useMemo(
    () => (data ? sceneAssignments(data).filter(row => row.page !== 'xdir') : []), [data]);

  /**
   * The same reroll, over whichever scenes and parameters were picked.
   *
   * One write per scene, because that is how a scene is written - the popover's job
   * was only to decide which values move and how far.
   */
  const randomiseWithin = useCallback((
    scenes: number[], rows: AssignmentRow[], bounds: RandomizeBounds,
  ) => {
    if (!data) return;
    let values = 0;
    let touched = 0;
    for (const id of scenes) {
      const subject = data.scenes[id];
      if (!subject) continue;
      const { tracks, changed } = randomizedTracks(subject, rows, bounds);
      if (changed === 0) continue;
      writeScene(id, tracks);
      values += changed;
      touched++;
    }
    setRandomizeOpen(false);
    showTip(values === 0
      ? 'Nothing to randomize: those scenes hold none of the parameters picked'
      : `${values} value${values > 1 ? 's' : ''} randomized across `
        + `${touched} scene${touched > 1 ? 's' : ''}`);
  }, [data, writeScene, showTip]);

  /**
   * Changes one parameter of any scene, which is what the matrix and the comparison
   * edit: they show the whole Part at once, so the scene is part of the address
   * rather than whichever one happens to be selected.
   */
  const setAssignment = useCallback((
    row: { trackId: number; page: Slot['page']; index: number },
    sceneId: number,
    value: number | null,
  ) => {
    const target = data?.scenes[sceneId];
    if (!target) return;
    const { page: at } = row;
    if (at === 'xdir') {
      writeScene(sceneId, target.tracks, target.xdir.map((v, i) => (i === row.index ? value : v)));
      return;
    }
    const tracks = target.tracks.map(t => {
      if (t.track_id !== row.trackId) return t;
      if (at === 'xlv') return { ...t, xlv: value };
      const page = [...t[at]];
      page[row.index] = value;
      return { ...t, [at]: page };
    });
    writeScene(sceneId, tracks);
  }, [data, writeScene]);

  /** Puts one track's whole scene state from one scene into another. */
  const copyTrackBetween = useCallback((trackId: number, from: number, to: number) => {
    const source = data?.scenes[from];
    const target = data?.scenes[to];
    if (!source || !target || from === to) return;
    const taken = source.tracks.find(t => t.track_id === trackId);
    if (!taken) return;
    writeScene(to, target.tracks.map(t => (t.track_id === trackId ? { ...taken } : t)));
    showTip(`T${trackId + 1} scene params copied from scene ${from + 1} to scene ${to + 1}`);
  }, [data, writeScene, showTip]);

  const setSlot = useCallback((trackId: number, slot: Slot, value: number | null) => {
    if (!scene) return;
    const { page: at } = slot;
    if (at === 'xdir') {
      setAssignment({ trackId, page: at, index: slot.index }, scene.scene_id, value);
      return;
    }
    const tracks = scene.tracks.map(t => {
      if (t.track_id !== trackId) return t;
      if (at === 'xlv') return { ...t, xlv: value };
      const page = [...t[at]];
      page[slot.index] = value;
      return { ...t, [at]: page };
    });
    writeScene(scene.scene_id, tracks);
  }, [scene, writeScene, setAssignment]);

  const tracks = useMemo(() => {
    if (!data || !scene) return [];
    return [
      ...scene.tracks.map(track => ({
        trackId: track.track_id,
        slots: slotsForTrack(
          track,
          data.machine_types[track.track_id],
          data.fx1_types[track.track_id],
          data.fx2_types[track.track_id],
        ),
      })),
      { trackId: MIXER_TRACK, slots: mixerSlots(scene.xdir) },
    ]
      .map(({ trackId, slots }) => ({
        trackId,
        held: slots.filter(s => s.value !== null).length,
        shown: showAll ? slots : slots.filter(s => s.value !== null),
      }))
      .filter(entry => entry.shown.length > 0);
  }, [data, scene, showAll]);

  if (error) {
    return <div className="scenes-panel-error">Could not read the scenes: {error}</div>;
  }
  if (!data || !scene) {
    return <div className="scenes-panel-loading">Reading scenes...</div>;
  }

  const targetsEmpty = targets.every(id => data.scenes[id].locked_count === 0);
  // Randomize leaves XDIR alone, so a scene holding nothing else has nothing to reroll
  const nothingToRoll = targets.every(id => countLocks(data.scenes[id].tracks, []) === 0);

  const endLabel = (id: number) => [
    id === data.scene_a ? 'A' : null,
    id === data.scene_b ? 'B' : null,
  ].filter(Boolean).join('/');

  /** Every scene, for the two end pickers. A scene with nothing in it is still a
   *  legitimate end - the crossfader just has nothing to morph towards there. */
  const sceneOptions = data.scenes.map(s => (
    <option key={s.scene_id} value={s.scene_id}>
      {s.scene_id + 1}{s.locked_count ? '' : ' (empty)'}
    </option>
  ));

  const crossfaderRow = (
        <div className="crossfader">
          <div className={`crossfader-end-picker ${data.scene_a_muted ? 'muted' : ''}`}>
            <EndLabel
              end="A"
              muted={data.scene_a_muted}
              editable={isEditMode}
              onToggle={() => setSceneMute('A', !data.scene_a_muted)}
            />
            <select
              className={`crossfader-scene${saved && saved.scene_a !== data.scene_a ? ' param-changed' : ''}`}
              value={data.scene_a}
              disabled={!isEditMode}
              onChange={e => setCrossfader(Number(e.target.value), data.scene_b)}
              title="The scene the crossfader reaches at its left end"
            >
              {sceneOptions}
            </select>
          </div>

          {/* The travel between the two ends. Nothing moves here - the fader is on the
              device - so it shows which scenes sit at each end rather than a position. */}
          <div className="crossfader-track" aria-hidden="true">
            <span className="crossfader-cap" />
            <span className="crossfader-line" />
            <span className="crossfader-cap" />
          </div>

          <div className={`crossfader-end-picker ${data.scene_b_muted ? 'muted' : ''}`}>
            <select
              className={`crossfader-scene${saved && saved.scene_b !== data.scene_b ? ' param-changed' : ''}`}
              value={data.scene_b}
              disabled={!isEditMode}
              onChange={e => setCrossfader(data.scene_a, Number(e.target.value))}
              title="The scene the crossfader reaches at its right end"
            >
              {sceneOptions}
            </select>
            <EndLabel
              end="B"
              muted={data.scene_b_muted}
              editable={isEditMode}
              onToggle={() => setSceneMute('B', !data.scene_b_muted)}
            />
          </div>
        </div>
  );

  return (
    <div
      className={`scenes-panel bank-card ${commits.modifiedPartIds.size > 0 ? 'edit-mode' : ''}`}
      data-bank-id={bankId}
      onContextMenu={isEditMode ? e => commits.openFieldMenu(e, partId) : undefined}
    >
      {randomizeOpen && (
        <SceneRandomizeModal
          rows={assignments}
          selected={targets}
          onApply={randomiseWithin}
          onClose={() => setRandomizeOpen(false)}
        />
      )}
      <div className="bank-card-header">
        {/* Name and write controls together, so the header is three columns and the
            fader can have the middle one to itself */}
        <div className="bank-card-header-left">
          <h3>{bankName} - Scenes</h3>
          <PartSaveControls
            state={commits}
            activePartIndex={partId}
            partNames={partNames}
            visible={isEditMode}
          />
        </div>
        {crossfaderRow}
        <div className="parts-part-tabs">
          {partNames.map((name, index) => (
            <button
              key={index}
              className={`parts-part-tab ${partId === index ? 'active' : ''} ${commits.modifiedPartIds.has(index) ? 'modified' : ''}`}
              onClick={() => onPartChange(index)}
              onContextMenu={isEditMode ? e => commits.openTabMenu(e, index) : undefined}
              title={commits.modifiedPartIds.has(index)
                ? 'Modified. Save keeps the changes; Reload discards them.'
                : undefined}
            >
              {name} ({index + 1})
              <span className={`unsaved-indicator ${commits.modifiedPartIds.has(index) ? 'visible' : ''}`}>*</span>
            </button>
          ))}
        </div>
      </div>

      <div className="scenes-grid" ref={gridWheelRef}>
        {data.scenes.map(s => {
          const end = endLabel(s.scene_id);
          return (
            <button
              key={s.scene_id}
              className={[
                'scene-card',
                targets.includes(s.scene_id) ? 'active' : '',
                s.locked_count === 0 ? 'empty' : '',
                end ? 'crossfader-end' : '',
              ].filter(Boolean).join(' ')}
              onClick={event => pickScene(s.scene_id, event)}
              onContextMenu={event => {
                event.preventDefault();
                setSceneMenu({ x: event.clientX, y: event.clientY, sceneId: s.scene_id });
              }}
              title={[
                `Scene ${s.scene_id + 1}`,
                s.locked_count === 0
                  ? 'Holds nothing, so the crossfader has nothing to morph towards here'
                  : `Holds ${s.locked_count} parameter${s.locked_count === 1 ? '' : 's'}`,
                end === 'A/B' ? 'Both ends of the crossfader' : end
                  ? `The crossfader's ${end} end` : null,
              ].filter(Boolean).join('\n')}
            >
              {end && <span className="scene-end">{end}</span>}
              <span className="scene-number">{s.scene_id + 1}</span>
              <span className="scene-count">{s.locked_count || '-'}</span>
            </button>
          );
        })}
      </div>

      {/* Three ways of reading the same Part: the scene on its own, every scene at
          once, or two of them against each other. */}
      <div className="scene-view-row">
      <div className="scene-view-tabs" role="tablist">
        {([
          ['detail', 'Scene', 'What the selected scene holds'],
          ['matrix', 'Matrix', 'Every parameter any scene of this Part holds, against all sixteen'],
          ['compare', 'Compare', 'Two scenes side by side, and what differs between them'],
        ] as const).map(([key, label, hint]) => (
          <button
            key={key}
            role="tab"
            aria-selected={view === key}
            className={`scene-view-tab ${view === key ? 'active' : ''}`}
            onClick={() => setView(key)}
            title={hint}
          >
            {label}
          </button>
        ))}
      </div>

      {/* The same operations whichever way the Part is being read: Copy takes the
          selected scene, the others act on every scene in `targets`. */}
        <div className="scene-actions">
          {isEditMode && (
            <>
              <button
                className="scene-action"
                onClick={() => {
                  setClipboard({ from: selected, tracks: scene.tracks, xdir: scene.xdir });
                  showTip(`Scene ${selected + 1} copied`);
                }}
                title="Take a copy of this scene"
              >
                Copy
              </button>
              <button
                className="scene-action"
                disabled={!clipboard}
                onClick={() => {
                  if (!clipboard) return;
                  for (const id of targets) writeScene(id, clipboard.tracks, clipboard.xdir);
                  showTip(`Scene ${clipboard.from + 1} pasted into ${scenesNamed(targets).toLowerCase()}`);
                }}
                title={clipboard
                  ? `Put scene ${clipboard.from + 1} into ${scenesNamed(targets).toLowerCase()}, replacing what they hold`
                  : 'Copy a scene first'}
              >
                Paste
              </button>
              <button
                className="scene-action danger"
                disabled={targetsEmpty}
                onClick={() => {
                  for (const id of targets) {
                    writeScene(id, emptyTracks(data.scenes[id].tracks), [null, null]);
                  }
                  showTip(`${scenesNamed(targets)} emptied`);
                }}
                title={`Empty ${scenesNamed(targets).toLowerCase()}, so the crossfader leaves everything as the Part sets it`}
              >
                Clear
              </button>
              {/* One button at rest, two under the pointer: the plain reroll, and
                  the same thing with the dial turned down beside it. */}
              <div className="scene-split">
                <button
                  className="scene-action scene-split-main"
                  disabled={nothingToRoll}
                  onClick={randomise}
                  title={`${scenesNamed(targets)}: give every value held a new one at random, within each parameter's own range. Which parameters are held stays as it is.`}
                >
                  Randomize
                </button>
                <button
                  className={`scene-action scene-split-more scene-randomize-more ${randomizeOpen ? 'on' : ''}`}
                  aria-label="Randomize with bounds"
                  aria-expanded={randomizeOpen}
                  onClick={() => setRandomizeOpen(true)}
                  title="Randomize with bounds: pick the scenes, the parameters, and how far each value may move"
                >
                  <i className="fas fa-cog" aria-hidden="true"></i>
                </button>
              </div>
              <button
                className="scene-action"
                disabled={data.scene_a === data.scene_b}
                onClick={() => copyEnd('A', 'B')}
                title="Put what the A end's scene holds into the B end's scene, replacing it"
              >
                Copy A to B
              </button>
              <button
                className="scene-action"
                disabled={data.scene_a === data.scene_b}
                onClick={() => copyEnd('B', 'A')}
                title="Put what the B end's scene holds into the A end's scene, replacing it"
              >
                Copy B to A
              </button>
              <button
                className="scene-action"
                disabled={data.scene_a === data.scene_b}
                onClick={swapEnds}
                title="Exchange what the two ends' scenes hold, so the fader builds towards the other one"
              >
                Swap A/B
              </button>
            </>
          )}
          {/* Last in the row on purpose: the buttons above it come and go with Edit
              mode, and anything after them would move when they do. */}
          <button
            className={`scene-action scene-show-all ${showAll ? 'on' : ''}`}
            aria-pressed={showAll}
            onClick={() => setShowAll(!showAll)}
            title="List every parameter this scene could hold, not only the ones it does"
          >
            Show all params
          </button>
        </div>
      </div>

      {view === 'matrix' && (
        <SceneMatrix
          data={data}
          selected={selected}
          targets={targets}
          editable={!!isEditMode}
          showAll={showAll}
          onSet={setAssignment}
          onSceneChange={selectOne}
          onPick={pickScene}
          saved={saved}
          locks={commits.locks[partId]}
        />
      )}

      {view === 'compare' && (
        <SceneCompare
          data={data}
          left={compareSides.left ?? data.scene_a}
          right={compareSides.right ?? data.scene_b}
          onPick={(side, sceneId) => setCompareSides(prev => ({ ...prev, [side]: sceneId }))}
          editable={!!isEditMode}
          showAll={showAll}
          onSet={setAssignment}
          onCopyTrack={copyTrackBetween}
          saved={saved}
          locks={commits.locks[partId]}
        />
      )}

      {view === 'detail' && (
      <div className="scene-detail">
        <div className="scene-detail-head">
          <span className="scene-detail-title">Scene {selected + 1}</span>
          <span className="scene-detail-sub">
            {scene.locked_count
              ? `${scene.locked_count} parameter${scene.locked_count === 1 ? '' : 's'}`
              : 'Nothing held'}
          </span>

        </div>

        {tracks.length === 0 ? (
          <div className="scene-empty-message">
            This scene holds no parameters. Moving the crossfader towards it leaves
            everything as the Part sets it.
            {isEditMode ? ' Turn on "Show all params" to put something into it.' : ''}
          </div>
        ) : (
          <div className="scene-tracks">
            {tracks.map(({ trackId, shown, held }) => (
              <div className="scene-track" key={trackId}>
                <div className="scene-track-head">
                  <SceneTrackName trackId={trackId} machine={data.machine_types[trackId]} />
                  {isEditMode && trackId !== MIXER_TRACK && (
                    <span className="scene-track-actions">
                      <button
                        className="scene-track-action"
                        onClick={() => copyTrack(trackId)}
                        title={`Take a copy of what scene ${selected + 1} holds for this track`}
                        aria-label={`Copy track ${trackId + 1}`}
                      >
                        <i className="fas fa-copy" />
                      </button>
                      <button
                        className={`scene-track-action ${
                          trackClip && trackClip.trackId === trackId
                            && trackClip.from !== selected ? 'armed' : ''}`}
                        disabled={!trackClip
                          || trackClip.trackId !== trackId
                          || trackClip.from === selected}
                        onClick={() => pasteTrack(trackId)}
                        title={trackClip && trackClip.trackId === trackId
                          ? (trackClip.from === selected
                            ? 'Already this scene'
                            : `Put this track's settings from scene ${trackClip.from + 1} here, replacing them`)
                          : 'Copy this track from another scene first'}
                        aria-label={`Paste track ${trackId + 1}`}
                      >
                        <i className="fas fa-paste" />
                      </button>
                    </span>
                  )}
                  <span className="scene-track-count">{held}</span>
                </div>
                <table className="scene-locks">
                  <tbody>
                    {shown.map(slot => (
                      <tr
                        key={`${slot.page}-${slot.index}`}
                        className={slot.value === null ? 'unheld' : ''}
                        title={helpTitle(slot.label, fieldHelp(
                          slot.field,
                          data.machine_types[trackId],
                          {
                            label: slot.label,
                            fxType: slot.page === 'fx1'
                              ? data.fx1_types[trackId]
                              : slot.page === 'fx2'
                                ? data.fx2_types[trackId]
                                : undefined,
                          },
                        ))}
                      >
                        {/* The card is already headed MIXER */}
                        {slot.page !== 'xdir' && <td className="scene-lock-page">{slot.pageName}</td>}
                        <td className="scene-lock-label" colSpan={slot.page === 'xdir' ? 2 : undefined}>
                          {slot.label}
                        </td>
                        <td
                          className="scene-lock-value"
                          {...lockMarks(scenePath(selected, trackId, slot.page, slot.index),
                            commits.locks[partId], !!isEditMode)}
                        >
                          {slot.value === null ? (
                            <button
                              className={`scene-add${savedAt(trackId, slot) != null ? ' param-changed' : ''}`}
                              disabled={!isEditMode}
                              onClick={() => setSlot(trackId, slot, slot.spec.default)}
                              title={[
                                isEditMode
                                  ? 'Put this parameter into the scene, at its default'
                                  : 'Turn on Edit mode to change what a scene holds',
                                // A lock the edits took out: say what Reload would put back
                                savedAt(trackId, slot) != null
                                  ? savedNote(savedAt(trackId, slot)!, slot.spec)
                                  : null,
                              ].filter(Boolean).join('\n')}
                            >
                              -
                            </button>
                          ) : (
                            <SceneValue
                              slot={slot}
                              editable={isEditMode}
                              onChange={value => setSlot(trackId, slot, value)}
                              saved={savedAt(trackId, slot)}
                            />
                          )}
                        </td>
                        <td className="scene-lock-clear">
                          {isEditMode && slot.value !== null && (
                            <button
                              className="scene-clear-one"
                              onClick={() => setSlot(trackId, slot, null)}
                              title="Take this parameter out of the scene"
                              aria-label={`Take ${slot.label} out of the scene`}
                            >
                              {/* A multiplication sign, not a lowercase x: the letter
                                  sits on the baseline and reads low against the value */}
                              &times;
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ))}
          </div>
        )}
      </div>
      )}

      {sceneMenu && (
        <div
          ref={sceneMenuRef}
          className="context-menu"
          style={{ position: 'fixed', left: sceneMenu.x, top: sceneMenu.y }}
          onClick={event => event.stopPropagation()}
        >
          <div className="context-menu-heading">Scene {sceneMenu.sceneId + 1}</div>
          {(['A', 'B'] as const).map(end => {
            const already = (end === 'A' ? data.scene_a : data.scene_b) === sceneMenu.sceneId;
            return (
              <button
                key={end}
                className="context-menu-item"
                disabled={!isEditMode || already}
                onClick={() => {
                  setCrossfader(
                    end === 'A' ? sceneMenu.sceneId : data.scene_a,
                    end === 'B' ? sceneMenu.sceneId : data.scene_b,
                  );
                  setSceneMenu(null);
                }}
                title={!isEditMode
                  ? 'Turn on Edit mode to move a crossfader end'
                  : already
                    ? `The ${end} end is already here`
                    : `Point the ${end} end at this scene`}
              >
                <i className="fas fa-arrows-left-right" /> Assign to {end}
              </button>
            );
          })}
          {/* Reading it against something: the two ends, or whatever is open */}
          {([
            ['A', data.scene_a, 'the A end'],
            ['B', data.scene_b, 'the B end'],
            ['selected', selected, `scene ${selected + 1}`],
          ] as const).map(([name, against, describe]) => (
            <button
              key={name}
              className="context-menu-item"
              disabled={sceneMenu.sceneId === against}
              onClick={() => {
                setCompareSides({ left: against, right: sceneMenu.sceneId });
                setView('compare');
                setSceneMenu(null);
              }}
              title={sceneMenu.sceneId === against
                ? `This is ${describe}`
                : `Read this scene against ${describe}, and see what differs`}
            >
              <i className="fas fa-code-compare" /> Compare with {name}
            </button>
          ))}
        </div>
      )}

      {/* Floating, because it is advice about the move just made rather than a state of
          the panel - leaving it in the row would push the fader about as it came and went. */}
      {tip && (
        <div className="toast-notification tip">
          <i className="fas fa-lightbulb"></i> {tip}
        </div>
      )}
    </div>
  );
}
