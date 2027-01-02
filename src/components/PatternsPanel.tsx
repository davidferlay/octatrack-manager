import { Fragment, useCallback, useState, useEffect, useMemo, useRef, type ReactNode, type TransitionStartFunction } from "react";
import type { Bank, ProjectMetadata, TrigStep } from "../context/ProjectsContext";
import { BankSelector, ALL_BANKS, formatBankName } from "./BankSelector";
import { TrackSelector, ALL_AUDIO_TRACKS, ALL_MIDI_TRACKS } from "./TrackSelector";
import { PatternSelector, ALL_PATTERNS } from "./PatternSelector";
import { TrackBadge } from "./TrackBadge";
import { PatternSettingsBlock, TrackSettings } from "./PatternSettingsBlock";
import { chordName } from "../utils/chords";
import { REC_SOURCES, detailsHeader, getStepNotes, recDetailItems } from "../utils/stepDetails";
import { RecSources, StepAddLock, StepEditor, type StepWindow } from "./StepEditor";
import { isPatternEmpty, type PatternEdit } from "../utils/patternSettings";
import { BRUSH_INDICATOR, MAIN_BRUSHES, SOURCE_NAMES, brushNote, type Brush } from "../utils/trigBrushes";
import { hoverStep, useTrigBrush, type BrushGrid } from "../hooks/useTrigBrush";
import { TrigBrushPalette } from "./TrigBrushPalette";
import { isModalOpen } from "../hooks/useEscapeClose";
import { PatternMenu, clearStepsEdit, holdsTrigs } from "./PatternMenu";
import {
  keyPlace, kindsIn, landing, pasteEdit, pasteRefusal, patternName, trackName,
  type Clip, type CopyWhat, type Held, type Kinds, type Level, type Place,
} from "../utils/patternClipboard";
import { NO_STEPS, arrowOrigin, clickSelection, rangeSelection, singleSelection, type StepSelection } from "../utils/stepSelection";

// The Patterns tab: banks, patterns and tracks as step grids, with each pattern's settings.

// Every step indicator shown in the pattern grid, in display order. Shared by the
// global filter chips, the per-pattern legend, and the show/hide logic.
const INDICATOR_DEFS: { key: string; label: string; glyph: ReactNode }[] = [
  { key: 'trigger', label: 'Trigger', glyph: <span className="indicator-trigger"><i className="fas fa-circle"></i></span> },
  { key: 'oneshot', label: 'One-Shot', glyph: <span className="indicator-oneshot"><i className="fas fa-circle"></i></span> },
  { key: 'trigless', label: 'Trigless', glyph: <span className="indicator-trigless"><i className="fas fa-circle"></i></span> },
  { key: 'lock', label: 'Lock', glyph: <span className="indicator-lock"><i className="far fa-circle"></i></span> },
  { key: 'plock', label: 'P-Lock', glyph: <span className="indicator-plock">P</span> },
  { key: 'swing', label: 'Swing', glyph: <span className="indicator-swing"><svg viewBox="0 0 20 14" width="14" height="11"><path d="M1 7 C4 1 7 1 10 7 C13 13 16 13 19 7" fill="none" stroke="currentColor" strokeWidth="3.5" strokeLinecap="round"/></svg></span> },
  { key: 'slide', label: 'Slide', glyph: <span className="indicator-slide">↗</span> },
  { key: 'recorder', label: 'Recorder', glyph: <span className="indicator-recorder">R</span> },
  { key: 'recorder-oneshot', label: 'One-Shot Rec', glyph: <span className="indicator-recorder-oneshot">R</span> },
  { key: 'condition', label: 'Condition', glyph: <span className="indicator-condition">%</span> },
  { key: 'repeats', label: 'Repeats', glyph: <span className="indicator-repeats"><i className="fas fa-repeat"></i></span> },
  { key: 'timing', label: 'Micro-timing', glyph: <span className="indicator-timing">µ</span> },
  { key: 'note', label: 'MIDI Note/Chord', glyph: <span className="indicator-note">C4</span> },
  { key: 'velocity', label: 'Volume', glyph: <span className="indicator-velocity">V</span> },
  { key: 'sample', label: 'Sample', glyph: <span className="indicator-sample">S</span> },
];


// Collect the indicator keys actually present in a track's steps. Shared by the
// per-pattern legend and the global filter chips (to disable chips for
// indicators absent from every displayed pattern).
// `swingTrigs`: the Swing brush is chosen, which shows the stored swing trigs, silent ones included
function collectUsedIndicators(steps: TrigStep[], trackData: any, into: Set<string>, swingTrigs = false) {
  steps.forEach((step) => {
    if (swingTrigs && step.swing_trig) into.add('swing');
    // One-shot and lock (plock-mask) trigs stand on their own,
    // without a trigger/trigless bit.
    const hasTrig = step.trigger || step.trigless || step.oneshot || step.plock;
    if (!hasTrig && !step.recorder) return; // Only track indicators for steps with trigs

    const allNotes = getStepNotes(step, trackData);
    if (step.trigger && !(trackData.track_type === "MIDI" && allNotes.length > 0)) into.add('trigger');
    if (step.trigless) into.add('trigless');
    if (step.plock) into.add('lock');
    if (step.plock_count > 0) into.add('plock');
    if (step.oneshot) into.add('oneshot');
    if (step.swing) into.add('swing');
    if (step.slide) into.add('slide');
    if (step.recorder && !step.recorder_oneshot) into.add('recorder');
    if (step.recorder_oneshot) into.add('recorder-oneshot');
    if (step.trig_condition) into.add('condition');
    if (step.trig_repeats > 0) into.add('repeats');
    if (step.micro_timing) into.add('timing');
    if (allNotes.length > 0) into.add('note');
    if (step.velocity !== null) into.add('velocity');
    if (step.sample_slot !== null) into.add('sample');
  });
}

// Recorder trigs live on a separate grid, like on the hardware (manual 12.4:
// sample/note trigs vs recorder trigs, "REC TRIG" in the TRACK TRIG EDIT menu).
const REC_INDICATOR_KEYS = ['recorder', 'recorder-oneshot'];

// The sources a recorder trig samples from when it does not use all three, the
// default; each can be switched off per trig on the device (manual 9.2.2).
const partialRecSources = (step: TrigStep): string | null =>
  step.recorder && step.recorder_sources && step.recorder_sources.length < 3
    ? step.recorder_sources.join(' ')
    : null;

const recTrigLabel = (step: TrigStep): string => {
  const only = partialRecSources(step);
  return `${step.recorder_oneshot ? 'One-shot recorder trig' : 'Recorder trig'}${only ? `, from ${only} only` : ''}`;
};

// Both cells of the step under the pointer light up, whichever it is on
const stepHover = {
  onMouseOver: (e: React.MouseEvent) => hoverStep(e.currentTarget, e.target as Element),
  onMouseLeave: (e: React.MouseEvent) => hoverStep(e.currentTarget, null),
};

const HIDDEN_INDICATORS_KEY = 'otm.patterns.hiddenIndicators';

function loadHiddenIndicators(): string[] {
  try {
    const parsed = JSON.parse(localStorage.getItem(HIDDEN_INDICATORS_KEY) ?? '[]');
    return Array.isArray(parsed) ? parsed.filter((k) => typeof k === 'string') : [];
  } catch {
    return [];
  }
}

/**
 * The tab's view state. ProjectDetail holds it, so the selected step, the Trigs view
 * and the filters survive leaving the tab and coming back.
 */
export function usePatternsView() {
  // Selected steps, and the card they are on: no other card shows them selected
  const [selection, setSelection] = useState<StepSelection>(NO_STEPS);
  const [selectedPlace, setSelectedPlace] = useState<Place | null>(null);
  // Indicator visibility filters: global (persisted) and per pattern card (session-only,
  // keyed "bank-pattern-track"). An indicator renders only if hidden in neither.
  const [hiddenIndicators, setHiddenIndicators] = useState<string[]>(loadHiddenIndicators);
  const [cardHiddenIndicators, setCardHiddenIndicators] = useState<Record<string, string[]>>({});
  const toggleGlobalIndicator = (key: string) => {
    setHiddenIndicators((prev) => {
      const next = prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key];
      localStorage.setItem(HIDDEN_INDICATORS_KEY, JSON.stringify(next));
      return next;
    });
  };
  const setAllIndicators = (visible: boolean) => {
    const next = visible ? [] : INDICATOR_DEFS.map((d) => d.key);
    localStorage.setItem(HIDDEN_INDICATORS_KEY, JSON.stringify(next));
    setHiddenIndicators(next);
  };
  const toggleCardIndicator = (cardKey: string, key: string) => {
    setCardHiddenIndicators((prev) => {
      const current = prev[cardKey] ?? [];
      const next = current.includes(key) ? current.filter((k) => k !== key) : [...current, key];
      return { ...prev, [cardKey]: next };
    });
  };
  // Pattern display settings
  const [hideEmptyPatterns, setHideEmptyPatterns] = useState<boolean>(false); // Hide patterns with no trigs
  const [hideEmptyPatternsVisual, setHideEmptyPatternsVisual] = useState<boolean>(false); // Immediate visual state for toggle
  const [showPatternSettings, setShowPatternSettings] = useState<boolean>(true); // Show the pattern settings block in patterns tab
  const [showPatternSettingsVisual, setShowPatternSettingsVisual] = useState<boolean>(true); // Immediate visual state for toggle
  const [trigView, setTrigView] = useState<'track' | 'both' | 'rec'>('both'); // Which trig grids to display
  // The last copy, of steps, a track or a pattern: kept until the project is closed
  const [held, setHeld] = useState<Held | null>(null);
  return {
    selection,
    setSelection,
    selectedPlace,
    setSelectedPlace,
    hiddenIndicators,
    cardHiddenIndicators,
    toggleGlobalIndicator,
    setAllIndicators,
    toggleCardIndicator,
    hideEmptyPatterns,
    setHideEmptyPatterns,
    hideEmptyPatternsVisual,
    setHideEmptyPatternsVisual,
    showPatternSettings,
    setShowPatternSettings,
    showPatternSettingsVisual,
    setShowPatternSettingsVisual,
    trigView,
    setTrigView,
    held,
    setHeld,
  };
}

export type PatternsView = ReturnType<typeof usePatternsView>;

export interface PatternsPanelProps {
  view: PatternsView;
  /** Absolute project directory: the step panel's slot picker plays samples from it */
  projectPath: string;
  banks: Bank[];
  loadedBankIndices: Set<number>;
  failedBankIndices: Map<number, string>;
  allBanksLoaded: boolean;
  metadata: ProjectMetadata;
  audioTrackMachineTypes: Record<number, string>;
  selectedBankIndex: number;
  setSelectedBankIndex: (bank: number) => void;
  selectedTrackIndex: number;
  setSelectedTrackIndex: (track: number) => void;
  selectedPatternIndex: number;
  setSelectedPatternIndex: (pattern: number) => void;
  isEditMode: boolean;
  editPattern: (bankIndex: number, patternIndex: number, edit: PatternEdit) => Promise<void>;
  /** Reads what a paste takes back, once the edits before it have landed */
  copyPatternData: (bankIndex: number, patternIndex: number, what: CopyWhat) => Promise<Clip>;
  setPatternTempoMode: (enabled: boolean) => Promise<void>;
  /** ProjectDetail's transition: also pending while banks load in the background */
  isPending: boolean;
  startTransition: TransitionStartFunction;
}

export function PatternsPanel({
  view,
  projectPath,
  banks,
  loadedBankIndices,
  failedBankIndices,
  allBanksLoaded,
  metadata,
  audioTrackMachineTypes,
  selectedBankIndex,
  setSelectedBankIndex,
  selectedTrackIndex,
  setSelectedTrackIndex,
  selectedPatternIndex,
  setSelectedPatternIndex,
  isEditMode,
  editPattern,
  copyPatternData,
  setPatternTempoMode,
  isPending,
  startTransition,
}: PatternsPanelProps) {
  const {
    selection,
    setSelection,
    selectedPlace,
    setSelectedPlace,
    hiddenIndicators,
    cardHiddenIndicators,
    toggleGlobalIndicator,
    setAllIndicators,
    toggleCardIndicator,
    hideEmptyPatterns,
    setHideEmptyPatterns,
    hideEmptyPatternsVisual,
    setHideEmptyPatternsVisual,
    showPatternSettings,
    setShowPatternSettings,
    showPatternSettingsVisual,
    setShowPatternSettingsVisual,
    trigView,
    setTrigView,
    held,
    setHeld,
  } = view;

  const cardOf = ({ bank, pattern, track }: Place) => `${bank}-${pattern}-${track}`;
  /** The card of the selected steps, null while it is off screen: they wait there, out of reach of the keys */
  const activePlace = keyPlace(selectedPlace, {
    bank: selectedBankIndex === ALL_BANKS ? null : selectedBankIndex,
    pattern: selectedPatternIndex === ALL_PATTERNS ? null : selectedPatternIndex,
    tracks: selectedTrackIndex === ALL_AUDIO_TRACKS ? [0, 1, 2, 3, 4, 5, 6, 7]
      : selectedTrackIndex === ALL_MIDI_TRACKS ? [8, 9, 10, 11, 12, 13, 14, 15] : [selectedTrackIndex],
  });
  /** The selected steps of a card, in step order */
  const stepsOn = (card: Place): number[] => (activePlace && cardOf(activePlace) === cardOf(card) ? selection.steps : []);
  const select = ({ bank, pattern, track }: Place, steps: StepSelection) => {
    setSelectedPlace({ bank, pattern, track });
    setSelection(steps);
  };
  const clearSelection = () => setSelection(NO_STEPS);
  // A click on a step: Ctrl (Cmd) adds or removes it, Shift selects from the last clicked one,
  // both among the steps of its card
  const clickStep = (e: React.MouseEvent, step: number, card: Place) =>
    select(card, clickSelection(stepsOn(card).length ? selection : NO_STEPS, step, { toggle: e.ctrlKey || e.metaKey, range: e.shiftKey }));
  const [menu, setMenu] = useState<{ x: number; y: number; onStep: boolean; place: Place } | null>(null);
  const closeMenu = useCallback(() => setMenu(null), []);
  /** What waits for an answer, and the pattern it would take the trigs of */
  const [asking, setAsking] = useState<{ what: 'Clear' | 'Paste'; place: Place } | null>(null);
  /** The open window of the selected trigs' values, and the card it acts on */
  const [stepWindow, setStepWindow] = useState<{ cardKey: string; open: StepWindow } | null>(null);

  // Steps a brush write is still landing on: their cells show the old trigs until the
  // write's bank reload, so they take no click meanwhile; other steps do
  const [writingSteps, setWritingSteps] = useState<ReadonlySet<string>>(new Set());
  const stepKey = (g: Place, step: number) => `${g.bank}:${g.pattern}:${g.track}:${step}`;
  const onBrushEdit = useCallback((grid: Place, edit: PatternEdit) => {
    const keys = 'steps' in edit && Array.isArray(edit.steps) ? edit.steps.map((s) => stepKey(grid, typeof s === 'number' ? s : s.step)) : [];
    const mark = (on: boolean) => setWritingSteps((prev) => {
      const next = new Set(prev);
      keys.forEach((k) => (on ? next.add(k) : next.delete(k)));
      return next;
    });
    mark(true);
    return editPattern(grid.bank, grid.pattern, edit).finally(() => mark(false));
  }, [editPattern]);
  const trigBrush = useTrigBrush({
    isEditMode,
    onEdit: onBrushEdit,
    onSelectRange: (grid, from, to) => select(grid, rangeSelection(from, to)),
    busy: (g, step) => writingSteps.has(stepKey(g, step)),
  });
  const brushHeld = trigBrush.brush !== 'select';
  // A brush never acts on trigs the Trigs view hides: Rec brushes need rec trigs shown,
  // the others track trigs, Erase both
  const recBrush = trigBrush.brush === 'rec' || trigBrush.brush === 'rec_oneshot';
  // What the brush does to a cell's trig, for its look: puts one in (its place, when it held
  // another), or takes it away; swing and slide trigs leave it alone
  const brushTrig = (props: ReturnType<typeof trigBrush.cellProps>) => {
    const action = props['data-pending'] ?? props['data-brush'];
    if (action === 'place' && (recBrush || MAIN_BRUSHES.includes(trigBrush.brush))) return ' brush-replaces';
    return action === 'remove' && !['swing', 'slide'].includes(trigBrush.brush) ? ' brush-clears' : '';
  };
  const brushPlaces = (props: ReturnType<typeof trigBrush.cellProps>) => (props['data-pending'] ?? props['data-brush']) === 'place';
  const glyphOf = (b: Brush) => INDICATOR_DEFS.find((d) => d.key === BRUSH_INDICATOR[b])?.glyph;
  const chooseBrush = (b: Brush) => {
    trigBrush.setBrush(b);
    const rec = b === 'rec' || b === 'rec_oneshot';
    const needsAll = b === 'erase' ? trigView !== 'both'
      : rec ? trigView === 'track'
      : b !== 'select' && trigView === 'rec';
    if (needsAll) setTrigView('both');
  };
  const patternAt = ({ bank, pattern }: Place) =>
    (loadedBankIndices.has(bank) ? banks[bank]?.parts[0]?.patterns[pattern] : undefined);
  const copyAt = (place: Place, level: Level) => {
    const pattern = patternAt(place);
    if (!pattern) return;
    const { track } = place;
    const steps = level === 'steps' ? stepsOn(place).filter((n) => n < pattern.length) : [];
    if (level === 'steps' && !steps.length) return;
    const own = pattern.tracks[track].steps;
    const copied = level === 'steps' ? steps.map((n) => own[n]) : level === 'track' ? own : pattern.tracks.flatMap((t) => t.steps);
    const clip = copyPatternData(place.bank, place.pattern,
      level === 'steps' ? { level, track, steps } : level === 'track' ? { level, track } : { level });
    const copy: Held = { level, from: place, steps, kinds: kindsIn(copied), clip };
    setHeld(copy);
    // Nothing read, nothing held: the header says why
    clip.catch(() => setHeld((now) => (now === copy ? null : now)));
  };
  // An edit whose trigs the Trigs view hides brings them in sight, as the Clear brush does
  const showKinds = ({ main, rec }: Kinds) => {
    if ((trigView === 'track' && rec) || (trigView === 'rec' && main)) setTrigView('both');
  };
  const pasteAt = (place: Place) => {
    const pattern = patternAt(place);
    if (!held || !pattern || pasteRefusal(held, held.level, place.track)) return;
    const own = pattern.tracks[place.track].steps;
    const under = held.level === 'steps' ? landing(held.steps, stepsOn(place), pattern.length).map(({ to }) => own[to])
      : held.level === 'track' ? own : pattern.tracks.flatMap((t) => t.steps);
    if (!under.length) return;
    const gone = kindsIn(under);
    showKinds({ main: held.kinds.main || gone.main, rec: held.kinds.rec || gone.rec });
    void held.clip.then((clip) => {
      const edit = pasteEdit(held, clip, place, stepsOn(place), pattern.length);
      return edit && onBrushEdit(place, edit);
    }, () => {});
  };
  const clearAt = (place: Place, edit: PatternEdit) => {
    const pattern = patternAt(place);
    if (!pattern) return;
    const own = pattern.tracks[place.track].steps;
    showKinds(kindsIn(edit.kind === 'trigs' ? edit.steps.map((n) => own[n])
      : edit.kind === 'clear_track' ? own : pattern.tracks.flatMap((t) => t.steps)));
    void onBrushEdit(place, edit);
  };
  /** Text was selected when the mouse was pressed: macOS selects the word under a right-click before it tells of the click */
  const textMarked = useRef(false);
  // A right-click on a card: on a step, the menu of the selected steps (it selects the step first
  // when it is not one of them, as file managers do); elsewhere, that of the track and the pattern
  const openMenu = (e: React.MouseEvent, place: Place) => {
    const target = e.target as Element;
    // React hands the card the clicks of the windows opened from it too
    if (!e.currentTarget.contains(target)) return;
    const at = target.closest('[data-step]')?.getAttribute('data-step');
    // A field and selected text have the system's own menu
    if (at == null && (target.closest('input, textarea') || textMarked.current)) return;
    e.preventDefault();
    if (!textMarked.current) window.getSelection()?.removeAllRanges();
    if (at != null && !stepsOn(place).includes(Number(at))) select(place, singleSelection(Number(at)));
    setMenu({ x: e.clientX, y: e.clientY, onStep: at != null, place });
  };

  // Ctrl+C, Ctrl+V and Delete on the selected steps. On every render: it reads most of the view
  useEffect(() => {
    if (!activePlace || !selection.steps.length) return;
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as Element | null;
      if (e.altKey || e.shiftKey || ['INPUT', 'SELECT', 'TEXTAREA'].includes(target?.tagName ?? '')) return;
      if (isModalOpen() || document.querySelector('.context-menu')) return;
      const mod = e.ctrlKey || e.metaKey;
      const key = e.key.toLowerCase();
      const act = mod ? { c: 'copy', v: 'paste' }[key] : { delete: 'clear', backspace: 'clear' }[key];
      if (!act) return;
      // Text selected on the page is what a copy is for; Delete on a value of the step
      // details is not meant for its step
      if (act === 'copy' && String(window.getSelection())) return;
      if (act === 'clear' && target?.closest('.parameter-details-panel')) return;
      const pattern = patternAt(activePlace);
      if (!pattern) return;
      e.preventDefault();
      if (act === 'copy') copyAt(activePlace, 'steps');
      if (!isEditMode || act === 'copy') return;
      if (act === 'paste') {
        if (held?.level === 'steps') pasteAt(activePlace);
        return;
      }
      const edit = clearStepsEdit(pattern, activePlace.track, selection.steps);
      if (edit) clearAt(activePlace, edit);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  });

  // Indicator keys present somewhere in the currently displayed bank/pattern/track
  // selection. Global filter chips for absent indicators are disabled.
  const swingBrush = trigBrush.brush === 'swing';
  const usedIndicatorKeys = useMemo(() => {
    const used = new Set<string>();
    const bankIdxs = selectedBankIndex === ALL_BANKS
      ? Array.from(loadedBankIndices).sort((a, b) => a - b)
      : loadedBankIndices.has(selectedBankIndex) ? [selectedBankIndex] : [];
    const patternIdxs = selectedPatternIndex === ALL_PATTERNS
      ? [...Array(16)].map((_, i) => i)
      : [selectedPatternIndex];
    const trackIdxs = selectedTrackIndex === ALL_AUDIO_TRACKS ? [0, 1, 2, 3, 4, 5, 6, 7]
      : selectedTrackIndex === ALL_MIDI_TRACKS ? [8, 9, 10, 11, 12, 13, 14, 15]
      : [selectedTrackIndex];
    bankIdxs.forEach((b) => patternIdxs.forEach((p) => {
      const pattern = banks[b]?.parts[0]?.patterns[p];
      if (!pattern) return;
      trackIdxs.forEach((t) => {
        const trackData = pattern.tracks[t];
        if (trackData) collectUsedIndicators(trackData.steps.slice(0, pattern.length), trackData, used, swingBrush);
      });
    }));
    return used;
  }, [banks, loadedBankIndices, selectedBankIndex, selectedPatternIndex, selectedTrackIndex, swingBrush]);

  // Keyboard navigation through pattern steps once a step is selected:
  // Left/Right and Tab/Shift+Tab move by one step, Up/Down by a page row (16),
  // Escape deselects. In single-pattern view, moving horizontally past the
  // first/last step switches to the previous/next pattern.
  useEffect(() => {
    const origin = arrowOrigin(selection);
    if (!activePlace || origin === null) return;
    const lengthOf = (pattern: number) => patternAt({ ...activePlace, pattern })?.length ?? 64;
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return;
      // A dialog's keys are its own: the slot picker's arrows walk its list
      if (isModalOpen()) return;
      // A panel control (a knob is an SVG) keeps its own keys
      if ((e.target as Element | null)?.closest?.('.parameter-details-panel')) return;
      let delta: number;
      switch (e.key) {
        case 'ArrowRight': delta = 1; break;
        case 'ArrowLeft': delta = -1; break;
        case 'ArrowDown': delta = 16; break;
        case 'ArrowUp': delta = -16; break;
        case 'Tab': delta = e.shiftKey ? -1 : 1; break;
        default: return;
      }
      e.preventDefault();
      const length = lengthOf(activePlace.pattern);
      // From several steps, the arrows go back to one, next to the last clicked
      const next = origin + delta;
      if (next >= 0 && next < length) {
        setSelection(singleSelection(next));
        return;
      }
      // Only single-step horizontal moves cross pattern boundaries, with one pattern shown.
      if (selectedPatternIndex === ALL_PATTERNS || Math.abs(delta) !== 1) return;
      const pattern = activePlace.pattern + delta;
      if (pattern < 0 || pattern > 15) return;
      setSelectedPatternIndex(pattern);
      select({ ...activePlace, pattern }, singleSelection(delta > 0 ? 0 : lengthOf(pattern) - 1));
    };
    // Escape in the capture phase and stopped, as useEscapeClose does: the page's own
    // Escape (back to the projects list) must not see it. Menus and dialogs close first.
    const onEscape = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (e.key !== 'Escape' || tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return;
      if (isModalOpen() || document.querySelector('.context-menu')) return;
      // One layer per press: a held brush goes down first, the step stays selected
      if (brushHeld) return;
      e.stopPropagation();
      setSelection(NO_STEPS);
    };
    document.addEventListener('keydown', onKey);
    document.addEventListener('keydown', onEscape, true);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('keydown', onEscape, true);
    };
  }, [selection, selectedPlace, selectedPatternIndex, selectedBankIndex, selectedTrackIndex, banks, loadedBankIndices, brushHeld]);

  return (
    <div className={`banks-tab patterns-tab${brushHeld ? ` painting brush-${trigBrush.brush}` : ''}`}>
      <div className="bank-selector-section">
        <BankSelector
          id="patterns-bank-select"
          banks={banks}
          value={selectedBankIndex}
          onChange={setSelectedBankIndex}
          currentBank={metadata?.current_state.bank}
          loadedBankIndices={loadedBankIndices}
          failedBankIndices={failedBankIndices}
          allBanksLoaded={allBanksLoaded}
        />

        <label className={`toggle-switch ${isPending ? 'pending' : ''}`}>
          <span className="toggle-label">Hide empty</span>
          <div className="toggle-slider-container">
            <input
              type="checkbox"
              checked={hideEmptyPatternsVisual}
              onChange={(e) => {
                const newValue = e.target.checked;
                // Update visual state immediately for smooth toggle animation
                setHideEmptyPatternsVisual(newValue);
                // Update actual filter state in a transition for smooth UI
                startTransition(() => {
                  setHideEmptyPatterns(newValue);
                });
              }}
            />
            <span className="toggle-slider"></span>
          </div>
        </label>

        {/* Sample/note trigs vs recorder trigs, like the hardware's
            TRACK TRIG EDIT choice between trig types */}
        <div className="toggle-switch trig-view-toggle">
          <span className="toggle-label">Trigs</span>
          <div className="tri-toggle">
            {([
              { value: 'track', label: 'Track', title: 'Sample and note trigs only' },
              { value: 'both', label: 'All', title: 'Track and recorder trigs together' },
              { value: 'rec', label: 'Rec', title: 'Recorder trigs only' },
            ] as const).map((opt) => (
              <button
                key={opt.value}
                type="button"
                className={`tri-toggle-option${trigView === opt.value ? ' active' : ''}`}
                title={opt.title}
                onClick={() => setTrigView(opt.value)}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        <label className={`toggle-switch ${isPending ? 'pending' : ''}`}>
          <span className="toggle-label">Pattern settings</span>
          <div className="toggle-slider-container">
            <input
              type="checkbox"
              checked={showPatternSettingsVisual}
              onChange={(e) => {
                const newValue = e.target.checked;
                setShowPatternSettingsVisual(newValue);
                startTransition(() => {
                  setShowPatternSettings(newValue);
                });
              }}
            />
            <span className="toggle-slider"></span>
          </div>
        </label>

        <TrackSelector
          id="patterns-track-select"
          value={selectedTrackIndex}
          onChange={setSelectedTrackIndex}
          currentTrack={metadata?.current_state.track}
          audioTrackMachineTypes={audioTrackMachineTypes}
        />
      </div>

      {/* Global indicator filter: toggles apply to every pattern. Legend
          badges on each pattern card refine this per pattern. */}
      <div className="indicator-filters">
        {(() => {
          // MIDI Note/Chord only makes sense while MIDI tracks are displayed.
          const showingMidi = selectedTrackIndex === ALL_MIDI_TRACKS || selectedTrackIndex >= 8;
          const defs = INDICATOR_DEFS.filter((def) => def.key !== 'note' || showingMidi);
          return [defs.slice(0, 6), defs.slice(6)].map((row, rowIdx) => (
          <div key={rowIdx} className="indicator-filters-row">
            {rowIdx === 0 && <span className="indicator-filters-label">Show:</span>}
            {rowIdx === 0 && (
              <>
                <button type="button" className="indicator-filter-chip" title="Show all indicators" onClick={() => setAllIndicators(true)}>All</button>
                <button type="button" className="indicator-filter-chip" title="Hide all indicators" onClick={() => setAllIndicators(false)}>None</button>
              </>
            )}
            {row.map((def) => {
              // Chips for indicators the current Trigs view can't display are disabled too.
              const isRec = REC_INDICATOR_KEYS.includes(def.key);
              const hiddenByView = trigView === 'rec' ? !isRec : trigView === 'track' ? isRec : false;
              const absent = !usedIndicatorKeys.has(def.key);
              return (
              <button
                key={def.key}
                type="button"
                disabled={absent || hiddenByView}
                className={`indicator-filter-chip${hiddenIndicators.includes(def.key) ? ' off' : ''}`}
                title={hiddenByView
                  ? `${def.label} trigs are not displayed in the current Trigs view`
                  : absent
                  ? `No ${def.label} trig in the displayed patterns`
                  : `Show or hide ${def.label} trigs in all patterns`}
                onClick={() => toggleGlobalIndicator(def.key)}
              >
                {def.glyph} {def.label}
              </button>
              );
            })}
          </div>
          ));
        })()}
      </div>

      {loadedBankIndices.size === 0 ? (
        <div className="loading-section">
          <div className="loading-spinner"></div>
          <p>Loading banks...</p>
        </div>
      ) : (
      <div className="bank-cards">
        {(() => {
          // Determine which banks to display (only show loaded banks)
          const banksToDisplay = selectedBankIndex === ALL_BANKS
            ? Array.from(loadedBankIndices).sort((a, b) => a - b)
            : loadedBankIndices.has(selectedBankIndex) ? [selectedBankIndex] : [];

          return banksToDisplay.map((bankIndex) => {
            const bank = banks[bankIndex];
            if (!bank) return null;

            return (
              <div key={`bank-patterns-${bankIndex}`} className="bank-card">
                <div className="bank-card-header">
                  <h3>{formatBankName(bank.name, bankIndex)} - Pattern Details</h3>
                  <PatternSelector
                    id={`pattern-select-${bankIndex}`}
                    value={selectedPatternIndex}
                    onChange={setSelectedPatternIndex}
                    currentPattern={metadata?.current_state.pattern}
                    emptyPatterns={bank.parts[0]?.patterns.map(isPatternEmpty)}
                  />
                </div>
                <div className="patterns-list">
                  {(() => {
                    // Determine which patterns to display
                    const patternsToDisplay = selectedPatternIndex === ALL_PATTERNS
                      ? [...Array(16)].map((_, i) => i)
                      : [selectedPatternIndex];

                    return patternsToDisplay.map((patternIndex) => {
                      // Get the pattern
                      const pattern = bank.parts[0]?.patterns[patternIndex];
                      if (!pattern) return null;

                // Determine which tracks to display
                let tracksToDisplay: number[];
                if (selectedTrackIndex === ALL_AUDIO_TRACKS) {
                  tracksToDisplay = [0, 1, 2, 3, 4, 5, 6, 7];
                } else if (selectedTrackIndex === ALL_MIDI_TRACKS) {
                  tracksToDisplay = [8, 9, 10, 11, 12, 13, 14, 15];
                } else {
                  tracksToDisplay = [selectedTrackIndex];
                }

                      // Render pattern card for each track
                      const cards = tracksToDisplay.map((trackIndex) => {
                        const trackData = pattern.tracks[trackIndex];

                        // All shows recorder trigs on the track grid, next to the steps
                        // that play what they record: a thin row above each row of
                        // steps. Rec shows them on their own grid. Hide empty drops the recorder trigs of a track without
                        // any, and the card once nothing is left.
                        const stepsInRange = trackData.steps.slice(0, pattern.length);
                        const hasTrackTrigs = stepsInRange.some(
                          (step: TrigStep) => step.trigger || step.trigless || step.oneshot || step.plock
                        );
                        const hasRecTrigs = stepsInRange.some((step: TrigStep) => step.recorder);
                        // A Rec brush keeps the rec row of a shown track grid, to place the first rec trig
                        const showRecGrid = trigView !== 'track' && (!hideEmptyPatterns || hasRecTrigs || (recBrush && hasTrackTrigs));
                        const showTrackGrid = trigView !== 'rec'
                          && (!hideEmptyPatterns || hasTrackTrigs || (trigView === 'both' && hasRecTrigs));
                        const recRows = trigView === 'both' && showRecGrid;

                        // Skip the card entirely when nothing is left to display
                        if (!showTrackGrid && !showRecGrid) {
                          return null;
                        }

                        const place = { bank: bankIndex, pattern: patternIndex, track: trackIndex };
                        const cardKey = cardOf(place);
                        const selectedSteps = stepsOn(place);
                        return (
                      <div key={`pattern-${patternIndex}-track-${trackIndex}`} className="pattern-card"
                        onMouseDownCapture={() => { textMarked.current = !!window.getSelection()?.toString(); }}
                        onContextMenu={(e) => openMenu(e, place)}
                      >
                  <div className="pattern-header">
                    <span className="pattern-name">{pattern.name}</span>
                    <TrackBadge trackId={trackData.track_id} />
                    {/* The track's own settings; the pattern-wide ones are in the block above the cards */}
                    <TrackSettings
                      pattern={pattern} track={trackIndex} isEditMode={isEditMode}
                      onEdit={(edit) => { void editPattern(bankIndex, patternIndex, edit); }}
                    />
                    <button
                      type="button" className="pattern-menu-button" title={"Copy, paste and clear the track or the pattern\nA right-click on the card does the same"} aria-haspopup="menu"
                      aria-label={`Copy, paste and clear ${trackName(trackIndex)} or ${pattern.name}`}
                      onClick={(e) => {
                        const { left, bottom } = e.currentTarget.getBoundingClientRect();
                        setMenu({ x: left, y: bottom + 4, onStep: false, place });
                      }}
                    >
                      <i className="fas fa-ellipsis-v" />
                    </button>
                  </div>
                  {/* Pattern Grid Visualization */}
                  <div className="pattern-grid-section">
                    <div className="pattern-grid-container">
                      {(() => {
                        // Helper to convert MIDI note to name
                        const noteName = (note: number) => {
                          const names = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
                          const octave = Math.floor(note / 12) - 1;
                          return names[note % 12] + octave;
                        };

                        /** The chord the notes make on the lowest; two notes read as notes, a power chord apart */
                        const detectChord = (notes: number[]) => {
                          const [lowest, ...others] = [...notes].sort((a, b) => a - b);
                          const name = chordName(others.map((n) => n - lowest));
                          return name && (others.length > 1 || name === '5') ? `${noteName(lowest)}${name}` : null;
                        };

                        // Track which indicators are actually used in this pattern
                        const usedIndicators = new Set<string>();
                        const steps = trackData.steps.slice(0, pattern.length);
                        collectUsedIndicators(steps, trackData, usedIndicators, swingBrush);

                        // Effective indicator visibility for this pattern card:
                        // hidden globally (filter chips) or via this card's legend.
                        const cardHidden = cardHiddenIndicators[cardKey] ?? [];
                        const show = (key: string) => !hiddenIndicators.includes(key) && !cardHidden.includes(key);

                        // A recorder trig's R, followed by its sources when it does not
                        // record from all three
                        const recMark = (step: TrigStep) => {
                          const key = step.recorder_oneshot ? 'recorder-oneshot' : 'recorder';
                          if (!step.recorder || !show(key)) return null;
                          const only = partialRecSources(step);
                          return (
                            <span className="rec-mark">
                              <span className={`indicator-${key}`}>R</span>
                              {only && <span className="indicator-rec-sources">{only}</span>}
                            </span>
                          );
                        };

                        // The grid a brush drag stays in: this card, one kind of cell
                        const brushGrid = (row: BrushGrid['row']): BrushGrid =>
                          ({ bank: bankIndex, pattern: patternIndex, track: trackIndex, midi: trackIndex >= 8, row });

                        // A recorder trig cell: on the Rec view's own grid, or on the
                        // thin row above each row of steps in All
                        const recCell = (step: TrigStep) => {
                          const brushProps = trigBrush.cellProps(brushGrid('rec'), step, steps);
                          // What a click places: an R from all three sources, or the one there converted
                          const placed = recBrush && brushPlaces(brushProps) ? {
                            ...step, recorder: true, recorder_oneshot: trigBrush.brush === 'rec_oneshot',
                            recorder_sources: step.recorder ? step.recorder_sources : SOURCE_NAMES,
                          } : null;
                          return (
                            <div
                              key={`rec-${step.step}`}
                              data-step={step.step}
                              {...brushProps}
                              className={`pattern-step rec-step ${step.recorder ? 'has-trig' : ''} ${selectedSteps.includes(step.step) ? 'selected' : ''}${brushTrig(brushProps)}`}
                              title={step.recorder ? `Step ${step.step + 1}\n${recTrigLabel(step)}` : `Step ${step.step + 1}`}
                              onClick={(e) => clickStep(e, step.step, brushGrid('track'))}
                              style={{ cursor: 'pointer' }}
                            >
                              <div className="step-number">{step.step + 1}</div>
                              {step.recorder && <div className="step-indicators trig-mark">{recMark(step)}</div>}
                              {placed && <div className="step-indicators"><span className="brush-preview">{recMark(placed)}</span></div>}
                            </div>
                          );
                        };

                        return (
                          <>
                            {showTrackGrid && (
                            <>
                            {/* Grid */}
                            <div className={`pattern-grid track-grid${recRows ? ' with-rec' : ''}`} {...stepHover}>
                              {steps.flatMap((step, i) => {
                                const hasTrig = step.trigger || step.trigless || step.oneshot || step.plock;
                                const trigTypes = [];
                                if (step.trigger) trigTypes.push('trigger');
                                if (step.trigless) trigTypes.push('trigless');
                                if (step.plock) trigTypes.push('lock');
                                if (step.oneshot) trigTypes.push('oneshot');
                                if (step.swing) trigTypes.push('swing');
                                if (step.slide) trigTypes.push('slide');

                          const allNotes = getStepNotes(step, trackData);
                          const chord = detectChord(allNotes);

                          // Build comprehensive tooltip
                          const tooltipParts = [`Step ${step.step + 1}`];
                          if (trigTypes.length > 0) tooltipParts.push(`Trigs: ${trigTypes.join(', ')}`);
                          if (step.trig_condition) tooltipParts.push(`Condition: ${step.trig_condition}`);
                          if (step.trig_repeats > 0) tooltipParts.push(`Repeats: ${step.trig_repeats + 1}x`);
                          if (step.micro_timing) tooltipParts.push(`Timing: ${step.micro_timing}`);
                          if (allNotes.length > 0) {
                            const notesStr = allNotes.map(noteName).join(', ');
                            tooltipParts.push(chord ? `Chord: ${chord} (${notesStr})` : `Notes: ${notesStr}`);
                          }
                          if (step.velocity !== null) tooltipParts.push(`${trackData.track_type === "MIDI" ? "Velocity" : "Volume"}: ${step.velocity}`);
                          if (step.plock_count > 0) tooltipParts.push(`P-Locks: ${step.plock_count}`);
                          if (step.sample_slot !== null) tooltipParts.push(`Sample: ${step.sample_slot}`);
                          const note = brushNote(trigBrush.brush, step);
                          if (note) tooltipParts.push(note);

                          // With the Swing brush, the swing trigs a swing of 50 leaves silent show too, dimmed
                          const swingShown = trigBrush.brush === 'swing' ? (step.swing_trig ?? step.swing) : step.swing;

                          // Check if step has any data to display (p-locks, velocity, sample, notes, etc.)
                          // For MIDI tracks, only show notes if there's a trigger (otherwise it's just showing default note on empty steps)
                          const hasData = hasTrig || step.plock_count > 0 || step.velocity !== null ||
                                          step.sample_slot !== null || (allNotes.length > 0 && (hasTrig || trackData.track_type !== "MIDI")) ||
                                          step.trig_condition || step.trig_repeats > 0 || step.micro_timing ||
                                          swingShown || step.slide || step.oneshot;

                          const brushProps = trigBrush.cellProps(brushGrid('track'), step, steps);
                          // What a click places, among the step's indicators: a main trig in the place of
                          // the one it replaces (hidden meanwhile), a swing or slide trig beside the trig
                          const replaces = MAIN_BRUSHES.includes(trigBrush.brush);
                          const preview = brushPlaces(brushProps) && <span className="brush-preview">{glyphOf(trigBrush.brush)}</span>;
                          const cell = (
                            <div
                              key={step.step}
                              data-step={step.step}
                              {...brushProps}
                              className={`pattern-step ${hasTrig ? 'has-trig' : ''} ${trigTypes.join(' ')} ${selectedSteps.includes(step.step) ? 'selected' : ''}${brushTrig(brushProps)}`}
                              title={tooltipParts.join('\n')}
                              onClick={(e) => clickStep(e, step.step, brushGrid('track'))}
                              // A row starts at the first column even after a short rec row
                              style={{ cursor: 'pointer', gridColumnStart: i % 16 === 0 ? 1 : undefined }}
                            >
                              <div className="step-number">{step.step + 1}</div>
                              {(hasData || preview) && (
                                <div className="step-indicators">
                                  {replaces && preview}

                                  {/* 1. Trig indicators first */}
                                  {show('trigger') && step.trigger && !(trackData.track_type === "MIDI" && allNotes.length > 0) && <span className="indicator-trigger trig-mark"><i className="fas fa-circle"></i></span>}
                                  {show('oneshot') && step.oneshot && <span className="indicator-oneshot trig-mark"><i className="fas fa-circle"></i></span>}
                                  {show('trigless') && step.trigless && <span className="indicator-trigless trig-mark"><i className="fas fa-circle"></i></span>}
                                  {show('lock') && step.plock && <span className="indicator-lock trig-mark"><i className="far fa-circle"></i></span>}

                                  {/* 2. MIDI Notes */}
                                  {show('note') && allNotes.length > 0 && (hasTrig || trackData.track_type !== "MIDI") && (
                                    <div className="note-indicator-wrapper">
                                      {allNotes.map((note, idx) => (
                                        <span key={idx} className={`indicator-note ${chord ? 'indicator-chord' : ''}`}>
                                          {noteName(note)}
                                        </span>
                                      ))}
                                    </div>
                                  )}

                                  {/* 3. P-lock count */}
                                  {show('plock') && step.plock_count === 1 && <span className="indicator-plock">P</span>}
                                  {show('plock') && step.plock_count > 1 && <span className="indicator-plock-count">{step.plock_count}P</span>}

                                  {/* 4. Other indicators */}
                                  {show('slide') && step.slide && <span className="indicator-slide">↗</span>}
                                  {show('condition') && step.trig_condition && <span className="indicator-condition">%</span>}
                                  {show('repeats') && step.trig_repeats > 0 && <span className="indicator-repeats"><i className="fas fa-repeat"></i></span>}
                                  {show('timing') && step.micro_timing && <span className="indicator-timing">µ</span>}
                                  {show('velocity') && step.velocity !== null && <span className="indicator-velocity">V</span>}
                                  {show('sample') && step.sample_slot !== null && <span className="indicator-sample">S</span>}

                                  {/* 5. Swing last */}
                                  {show('swing') && swingShown && <span className={`indicator-swing${step.swing ? '' : ' dim'}`}><svg viewBox="0 0 20 14" width="13" height="11"><path d="M1 7 C4 1 7 1 10 7 C13 13 16 13 19 7" fill="none" stroke="currentColor" strokeWidth="3.5" strokeLinecap="round"/></svg></span>}
                                  {!replaces && preview}
                                </div>
                              )}
                            </div>
                          );
                          // Rows: each row of 16 steps gets its recorder trigs on a thin row above it
                          return recRows && i % 16 === 0 ? [...steps.slice(i, i + 16).map((s) => recCell(s)), cell] : [cell];
                        })}
                      </div>

                      {/* Legend: only indicators actually used and not globally
                          hidden. Clicking a badge hides/shows that indicator for
                          this pattern card only. */}
                      {INDICATOR_DEFS.some((def) => usedIndicators.has(def.key) && (showRecGrid || !REC_INDICATOR_KEYS.includes(def.key))) && (
                        <div className="pattern-grid-legend">
                          {INDICATOR_DEFS
                            .filter((def) => usedIndicators.has(def.key) && (showRecGrid || !REC_INDICATOR_KEYS.includes(def.key)) && !hiddenIndicators.includes(def.key))
                            .map((def) => (
                              <button
                                key={def.key}
                                type="button"
                                className={`legend-item${cardHidden.includes(def.key) ? ' off' : ''}`}
                                title={`Show or hide ${def.label} indicators in this pattern`}
                                onClick={() => toggleCardIndicator(cardKey, def.key)}
                              >
                                {def.glyph} {def.key === 'velocity' && trackData.track_type === "MIDI" ? 'Velocity' : def.label}
                              </button>
                            ))}
                        </div>
                      )}
                      {/* Parameter Details Panel (track trigs): the selected steps, by page */}
                      {selectedSteps.length > 0 && (() => {
                        const chosen = selectedSteps.map((n) => trackData.steps[n]).filter(Boolean);
                        if (!chosen.some((st) => st.step < pattern.length)) return null;
                        const stepProps = {
                          steps: chosen,
                          track: trackData,
                          length: pattern.length,
                          showRec: showRecGrid,
                          busy: chosen.some((st) => writingSteps.has(stepKey(brushGrid('track'), st.step))),
                          onEdit: (edit: PatternEdit) => { void onBrushEdit(brushGrid('track'), edit); },
                        };
                        return (
                        <div className="parameter-details-panel">
                          <div className="parameter-panel-header">
                            <h4>{detailsHeader(chosen, pattern.length, false)}</h4>
                            {isEditMode && <StepAddLock {...stepProps} />}
                            <button onClick={clearSelection} className="close-button">×</button>
                          </div>
                          <div className="parameter-panel-content">
                            <StepEditor
                              {...stepProps} sampleSlots={metadata.sample_slots} projectPath={projectPath} editable={isEditMode}
                              open={stepWindow?.cardKey === cardKey ? stepWindow.open : null} onOpen={(open) => setStepWindow(open && { cardKey, open })}
                            />
                          </div>
                        </div>
                        );
                      })()}
                      </>
                      )}

                      {/* Rec view: recorder trigs on their own grid, as on the hardware */}
                      {trigView === 'rec' && showRecGrid && (
                        <>
                          <div className="pattern-grid rec-grid" {...stepHover}>
                            {steps.map((step) => recCell(step))}
                          </div>
                          {INDICATOR_DEFS.some((def) => usedIndicators.has(def.key) && REC_INDICATOR_KEYS.includes(def.key)) && (
                            <div className="pattern-grid-legend rec-grid-legend">
                              {INDICATOR_DEFS
                                .filter((def) => usedIndicators.has(def.key) && REC_INDICATOR_KEYS.includes(def.key) && !hiddenIndicators.includes(def.key))
                                .map((def) => (
                                  <button
                                    key={def.key}
                                    type="button"
                                    className={`legend-item${cardHidden.includes(def.key) ? ' off' : ''}`}
                                    title={`Show or hide ${def.label} indicators in this pattern`}
                                    onClick={() => toggleCardIndicator(cardKey, def.key)}
                                  >
                                    {def.glyph} {def.label}
                                  </button>
                                ))}
                            </div>
                          )}

                          {/* Recorder step details */}
                          {selectedSteps.length > 0 && (() => {
                            const chosen = selectedSteps.map((n) => trackData.steps[n]).filter(Boolean);
                            const items = recDetailItems(chosen, pattern.length);
                            if (!items.length) return null;
                            return (
                              <div className="parameter-details-panel rec-details">
                                <div className="parameter-panel-header">
                                  <h4>{detailsHeader(chosen, pattern.length, true)}</h4>
                                  <button onClick={clearSelection} className="close-button">×</button>
                                </div>
                                <div className="parameter-panel-content">
                                  <div className="param-grid">
                                    {items.map((item, i) => (isEditMode && item.label === REC_SOURCES ? (
                                      <RecSources
                                        key={i} steps={chosen} track={trackData} length={pattern.length}
                                        busy={chosen.some((st) => writingSteps.has(stepKey(brushGrid('rec'), st.step)))}
                                        onEdit={(edit) => { void onBrushEdit(brushGrid('rec'), edit); }}
                                      />
                                    ) : (
                                      <div className="param-item" key={i}><span>{item.label}:</span> {item.text}</div>
                                    )))}
                                  </div>
                                </div>
                              </div>
                            );
                          })()}
                        </>
                      )}
                      </>
                    );
                  })()}
                </div>
              </div>
            </div>
            );
          });

                      // Hide empty can leave a pattern without any card: its settings go with them
                      if (!cards.some(Boolean)) return null;
                      return (
                        <Fragment key={`pattern-${patternIndex}`}>
                          {showPatternSettings && (
                            <PatternSettingsBlock
                              pattern={pattern}
                              patternIndex={patternIndex}
                              partNames={[0, 1, 2, 3].map((i) => bank.parts[i]?.name ?? '')}
                              isEditMode={isEditMode}
                              patternTempoEnabled={metadata.pattern_tempo_enabled}
                              onEdit={(edit) => { void editPattern(bankIndex, patternIndex, edit); }}
                              onTempoModeChange={(on) => { void setPatternTempoMode(on); }}
                            />
                          )}
                          {cards}
                        </Fragment>
                      );
        });
      })()}
    </div>
  </div>
  );
});
        })()}
      </div>
      )}
      {menu && patternAt(menu.place) && (
        <PatternMenu
          {...menu}
          pattern={patternAt(menu.place)!}
          selected={stepsOn(menu.place)}
          held={held}
          isEditMode={isEditMode}
          onCopy={(level) => copyAt(menu.place, level)}
          onPaste={() => (held?.level === 'pattern' && holdsTrigs(patternAt(menu.place)!.tracks)
            ? setAsking({ what: 'Paste', place: menu.place }) : pasteAt(menu.place))}
          onClear={(edit) => (edit.kind === 'clear_pattern' ? setAsking({ what: 'Clear', place: menu.place }) : clearAt(menu.place, edit))}
          onOpen={(open) => {
            // In the Rec view the trig is out of sight, and the details that hold its windows
            showKinds({ main: true, rec: false });
            setStepWindow({ cardKey: cardOf(menu.place), open });
          }}
          onClose={closeMenu}
        />
      )}
      {asking && patternAt(asking.place) && (
        <div className="modal-overlay" onClick={() => setAsking(null)}>
          <div className="modal-content warning-modal" role="dialog" aria-label={`${asking.what} pattern`} onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h3><i className="fas fa-exclamation-triangle" aria-hidden="true"></i> {asking.what} pattern</h3>
              <span className="modal-header-subtitle">
                {asking.what === 'Paste' && held ? `${patternName(held.from)} on ` : ''}{patternName(asking.place)}
              </span>
              <button type="button" className="modal-close" aria-label="Close" onClick={() => setAsking(null)}>×</button>
            </div>
            <div className="modal-body">
              <p>
                This {asking.what === 'Paste' ? 'replaces' : 'clears'} all 16 tracks of the pattern, audio (T1-T8) and
                MIDI (M1-M8), including those not on screen now
                {asking.what === 'Paste' ? ', and its settings, tempo and Part link.' : '. The Octatrack does the same.'}
              </p>
              <p>Tracks with trigs: {patternAt(asking.place)!.tracks.flatMap((t, i) => (holdsTrigs([t]) ? [trackName(i)] : [])).join(', ')}. Undo brings them back.</p>
            </div>
            <div className="modal-footer">
              <div className="modal-buttons-row">
                <button type="button" className="modal-button" autoFocus onClick={() => setAsking(null)}>Cancel</button>
                <button
                  type="button" className="modal-button danger"
                  onClick={() => {
                    setAsking(null);
                    if (asking.what === 'Paste') pasteAt(asking.place);
                    else clearAt(asking.place, { kind: 'clear_pattern' });
                  }}
                >{asking.what} pattern</button>
              </div>
            </div>
          </div>
        </div>
      )}
      {isEditMode && (
        <TrigBrushPalette
          brush={trigBrush.brush}
          onBrush={chooseBrush}
          hiddenIndicators={hiddenIndicators}
          glyph={glyphOf}
        />
      )}
    </div>
  );
}
