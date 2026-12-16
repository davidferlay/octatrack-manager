import { Fragment, useCallback, useState, useEffect, useMemo, type ReactNode, type TransitionStartFunction } from "react";
import type { Bank, ProjectMetadata, TrigStep } from "../context/ProjectsContext";
import { BankSelector, ALL_BANKS, formatBankName } from "./BankSelector";
import { TrackSelector, ALL_AUDIO_TRACKS, ALL_MIDI_TRACKS } from "./TrackSelector";
import { PatternSelector, ALL_PATTERNS } from "./PatternSelector";
import { TrackBadge } from "./TrackBadge";
import { PatternSettingsBlock } from "./PatternSettingsBlock";
import { formatChainAfter } from "../utils/chainAfter";
import { machineParamLabels } from "../utils/partFieldSpecs";
import { isPatternEmpty, type PatternEdit } from "../utils/patternSettings";
import { BRUSH_INDICATOR, brushNote, type Brush } from "../utils/trigBrushes";
import { useTrigBrush, type BrushGrid } from "../hooks/useTrigBrush";
import { TrigBrushPalette } from "./TrigBrushPalette";
import { isModalOpen } from "../hooks/useEscapeClose";

// The Patterns tab: banks, patterns and tracks as step grids, with each pattern's settings.

// Helper function to calculate the display denominator for length fraction
function getLengthDenominator(length: number): number {
  if (length <= 16) return 16;
  if (length <= 32) return 32;
  if (length <= 48) return 48;
  return 64;
}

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
  { key: 'repeats', label: 'Repeats', glyph: <span className="indicator-repeats">X</span> },
  { key: 'timing', label: 'Micro-timing', glyph: <span className="indicator-timing">µ</span> },
  { key: 'note', label: 'MIDI Note/Chord', glyph: <span className="indicator-note">C4</span> },
  { key: 'velocity', label: 'Volume', glyph: <span className="indicator-velocity">V</span> },
  { key: 'sample', label: 'Sample', glyph: <span className="indicator-sample">S</span> },
];

// All notes for a step (including the MIDI default note when it applies).
// step.notes already contains all notes (NOTE, NOT2, NOT3, NOT4) from the Rust parser.
function getStepNotes(step: TrigStep, trackData: any): number[] {
  let allNotes = [...step.notes];

  // For MIDI tracks, check if we need to add the default note
  if (trackData.track_type === "MIDI" && trackData.default_note !== null) {
    // Check if the primary NOTE is parameter-locked
    const noteIsLocked = step.midi_plocks?.midi?.note !== null && step.midi_plocks?.midi?.note !== undefined;

    // Check if additional notes are present
    const hasAdditionalNotes = step.midi_plocks?.midi?.not2 !== null ||
                                step.midi_plocks?.midi?.not3 !== null ||
                                step.midi_plocks?.midi?.not4 !== null;

    // Add default note if:
    // 1. There's a trigger but no notes at all, OR
    // 2. There are additional notes but the primary note is not locked
    if ((allNotes.length === 0 && step.trigger) || (hasAdditionalNotes && !noteIsLocked)) {
      allNotes.unshift(trackData.default_note); // Add at the beginning
    }
  }

  return allNotes;
}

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
  const [selectedStepNumber, setSelectedStepNumber] = useState<number | null>(null); // Selected step number (synchronized across all patterns)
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
  const [showTrackSettings, setShowTrackSettings] = useState<boolean>(true); // Show the pattern settings block in patterns tab
  const [showTrackSettingsVisual, setShowTrackSettingsVisual] = useState<boolean>(true); // Immediate visual state for toggle
  const [trigView, setTrigView] = useState<'track' | 'both' | 'rec'>('both'); // Which trig grids to display
  const [recLayout, setRecLayout] = useState<'rows' | 'merged'>('rows'); // Where recorder trigs go in the All view
  return {
    selectedStepNumber,
    setSelectedStepNumber,
    hiddenIndicators,
    cardHiddenIndicators,
    toggleGlobalIndicator,
    setAllIndicators,
    toggleCardIndicator,
    hideEmptyPatterns,
    setHideEmptyPatterns,
    hideEmptyPatternsVisual,
    setHideEmptyPatternsVisual,
    showTrackSettings,
    setShowTrackSettings,
    showTrackSettingsVisual,
    setShowTrackSettingsVisual,
    trigView,
    setTrigView,
    recLayout,
    setRecLayout,
  };
}

export type PatternsView = ReturnType<typeof usePatternsView>;

export interface PatternsPanelProps {
  view: PatternsView;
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
  setPatternTempoMode: (enabled: boolean) => Promise<void>;
  /** ProjectDetail's transition: also pending while banks load in the background */
  isPending: boolean;
  startTransition: TransitionStartFunction;
}

export function PatternsPanel({
  view,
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
  setPatternTempoMode,
  isPending,
  startTransition,
}: PatternsPanelProps) {
  const {
    selectedStepNumber,
    setSelectedStepNumber,
    hiddenIndicators,
    cardHiddenIndicators,
    toggleGlobalIndicator,
    setAllIndicators,
    toggleCardIndicator,
    hideEmptyPatterns,
    setHideEmptyPatterns,
    hideEmptyPatternsVisual,
    setHideEmptyPatternsVisual,
    showTrackSettings,
    setShowTrackSettings,
    showTrackSettingsVisual,
    setShowTrackSettingsVisual,
    trigView,
    setTrigView,
    recLayout,
    setRecLayout,
  } = view;

  // Steps a brush write is still landing on: their cells show the old trigs until the
  // write's bank reload, so they take no click meanwhile; other steps do
  const [writingSteps, setWritingSteps] = useState<ReadonlySet<string>>(new Set());
  const stepKey = (g: BrushGrid, step: number) => `${g.bank}:${g.pattern}:${g.track}:${step}`;
  const onBrushEdit = useCallback((grid: BrushGrid, edit: PatternEdit) => {
    const keys = edit.kind === 'trigs' ? edit.steps.map((s) => stepKey(grid, s)) : [];
    const mark = (on: boolean) => setWritingSteps((prev) => {
      const next = new Set(prev);
      keys.forEach((k) => (on ? next.add(k) : next.delete(k)));
      return next;
    });
    mark(true);
    void editPattern(grid.bank, grid.pattern, edit).finally(() => mark(false));
  }, [editPattern]);
  const trigBrush = useTrigBrush({
    isEditMode,
    onEdit: onBrushEdit,
    busy: (g, step) => writingSteps.has(stepKey(g, step)),
  });
  const brushHeld = trigBrush.brush !== 'select';
  // A brush never acts on trigs the Trigs view hides: Rec brushes need rec trigs shown,
  // the others track trigs, Erase both
  const brushGlyph = INDICATOR_DEFS.find((d) => d.key === BRUSH_INDICATOR[trigBrush.brush])?.glyph;
  const chooseBrush = (b: Brush) => {
    trigBrush.setBrush(b);
    const rec = b === 'rec' || b === 'rec_oneshot';
    const needsAll = b === 'erase' ? trigView !== 'both'
      : rec ? trigView === 'track'
      : b !== 'select' && trigView === 'rec';
    if (needsAll) setTrigView('both');
  };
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
    if (selectedStepNumber === null) return;
    const patternLength = (patternIdx: number): number => {
      const bankIdx = selectedBankIndex === ALL_BANKS
        ? Array.from(loadedBankIndices).sort((a, b) => a - b)[0] ?? -1
        : selectedBankIndex;
      return banks[bankIdx]?.parts[0]?.patterns[patternIdx]?.length ?? 64;
    };
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return;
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
      const singlePattern = selectedPatternIndex !== ALL_PATTERNS;
      const length = singlePattern ? patternLength(selectedPatternIndex) : 64;
      const next = selectedStepNumber + delta;
      if (next >= 0 && next < length) {
        setSelectedStepNumber(next);
        return;
      }
      // Only single-step horizontal moves cross pattern boundaries.
      if (!singlePattern || Math.abs(delta) !== 1) return;
      if (next >= length && selectedPatternIndex < 15) {
        setSelectedPatternIndex(selectedPatternIndex + 1);
        setSelectedStepNumber(0);
      } else if (next < 0 && selectedPatternIndex > 0) {
        const prevPattern = selectedPatternIndex - 1;
        setSelectedPatternIndex(prevPattern);
        setSelectedStepNumber(patternLength(prevPattern) - 1);
      }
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
      setSelectedStepNumber(null);
    };
    document.addEventListener('keydown', onKey);
    document.addEventListener('keydown', onEscape, true);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('keydown', onEscape, true);
    };
  }, [selectedStepNumber, selectedPatternIndex, selectedBankIndex, banks, loadedBankIndices, brushHeld]);

  return (
    <div className={`banks-tab patterns-tab${trigBrush.brush !== 'select' ? ' painting' : ''}`}>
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

        {trigView === 'both' && (
          <div className="toggle-switch trig-view-toggle rec-layout-toggle">
            <span className="toggle-label">Rec trigs</span>
            <div className="tri-toggle">
              {([
                { value: 'rows', label: 'Rows', title: 'Recorder trigs on a thin row above each row of steps' },
                { value: 'merged', label: 'Merged', title: 'Recorder trigs inside the steps, with the track trigs' },
              ] as const).map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  className={`tri-toggle-option${recLayout === opt.value ? ' active' : ''}`}
                  title={opt.title}
                  onClick={() => setRecLayout(opt.value)}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>
        )}

        <label className={`toggle-switch ${isPending ? 'pending' : ''}`}>
          <span className="toggle-label">Settings</span>
          <div className="toggle-slider-container">
            <input
              type="checkbox"
              checked={showTrackSettingsVisual}
              onChange={(e) => {
                const newValue = e.target.checked;
                setShowTrackSettingsVisual(newValue);
                startTransition(() => {
                  setShowTrackSettings(newValue);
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
                        // steps, or merged into the steps. Rec shows them on their own
                        // grid. Hide empty drops the recorder trigs of a track without
                        // any, and the card once nothing is left.
                        const stepsInRange = trackData.steps.slice(0, pattern.length);
                        const hasTrackTrigs = stepsInRange.some(
                          (step: TrigStep) => step.trigger || step.trigless || step.oneshot || step.plock
                        );
                        const hasRecTrigs = stepsInRange.some((step: TrigStep) => step.recorder);
                        // A Rec brush keeps the rec row of a shown track grid, to place the first rec trig
                        const recBrush = trigBrush.brush === 'rec' || trigBrush.brush === 'rec_oneshot';
                        const showRecGrid = trigView !== 'track' && (!hideEmptyPatterns || hasRecTrigs || (recBrush && hasTrackTrigs));
                        const showTrackGrid = trigView !== 'rec'
                          && (!hideEmptyPatterns || hasTrackTrigs || (trigView === 'both' && hasRecTrigs));
                        const recRows = trigView === 'both' && showRecGrid && recLayout === 'rows';
                        const recMerged = trigView === 'both' && showRecGrid && recLayout === 'merged';

                        // Skip the card entirely when nothing is left to display
                        if (!showTrackGrid && !showRecGrid) {
                          return null;
                        }

                        return (
                      <div key={`pattern-${patternIndex}-track-${trackIndex}`} className="pattern-card">
                  <div className="pattern-header">
                    <span className="pattern-name">{pattern.name}</span>
                    <span className="pattern-part" title={
                      (() => {
                        const partName = bank.parts[pattern.part_assignment]?.name;
                        const partNum = pattern.part_assignment + 1;
                        const label = partName ? `Part ${partNum}: ${partName}` : `Part ${partNum}`;
                        return `This pattern uses ${label}`;
                      })()
                    }>→ Part {pattern.part_assignment + 1}</span>
                    <TrackBadge trackId={trackData.track_id} />
                    {/* A pattern's own tempo only plays in PATTERN tempo mode */}
                    {metadata.pattern_tempo_enabled && pattern.tempo_info && <span className="pattern-tempo-indicator">{pattern.tempo_info}</span>}
                    <span className="pattern-tempo-indicator">Scale Mode: {pattern.scale_mode === "Normal" ? "Pattern" : pattern.scale_mode}</span>
                    {(() => {
                      // CHAIN AFTER decides how long this pattern plays before a cued
                      // one starts. A pattern either keeps USE PRJ SET on and follows
                      // the project's value, or unchecks it and carries its own.
                      const projectValue = metadata.pattern_chain_behavior;
                      const own = pattern.chain_after;
                      // The settings past the fourth do not match their stored
                      // byte, so the label comes from the device's own list
                      const asText = formatChainAfter;
                      const scale = 'PLEN plays the pattern to its end; the other settings chain after a fixed number of sixteenth steps.';
                      return (
                        <span
                          className="pattern-tempo-indicator"
                          title={own != null
                            ? `USE PRJ SET is off for this pattern: it chains on its own setting (${asText(own)}) instead of the project's (${asText(projectValue)}). ${scale}`
                            : `USE PRJ SET is on: this pattern follows the project's CHAIN AFTER (${asText(projectValue)}). ${scale}`}
                        >
                          Chain after: {own != null
                            ? `${asText(own)} (pattern)`
                            : `${asText(projectValue)} (project)`}
                        </span>
                      );
                    })()}
                    {pattern.scale_mode === "Per Track" ? (
                      <>
                        <span className="pattern-tempo-indicator">
                          Length: {trackData.per_track_len !== null
                            ? `${trackData.per_track_len}/${getLengthDenominator(trackData.per_track_len)}`
                            : `${pattern.length}/${getLengthDenominator(pattern.length)}`}
                        </span>
                        <span className="pattern-tempo-indicator">
                          Speed: {trackData.per_track_scale || pattern.master_scale}
                        </span>
                        {pattern.per_track_settings && (
                          <>
                            <span
                              className="pattern-tempo-indicator"
                              style={{
                                color: '#999999',
                                backgroundColor: 'rgba(153, 153, 153, 0.15)',
                                borderColor: 'rgba(153, 153, 153, 0.4)'
                              }}
                            >
                              Master Len: {pattern.per_track_settings.master_len}
                            </span>
                            <span
                              className="pattern-tempo-indicator"
                              style={{
                                color: '#999999',
                                backgroundColor: 'rgba(153, 153, 153, 0.15)',
                                borderColor: 'rgba(153, 153, 153, 0.4)'
                              }}
                            >
                              Master Speed: {pattern.per_track_settings.master_scale}
                            </span>
                          </>
                        )}
                      </>
                    ) : (
                      <>
                        <span className="pattern-tempo-indicator">Length: {pattern.length}/{getLengthDenominator(pattern.length)}</span>
                        <span className="pattern-tempo-indicator">Speed: {pattern.master_scale}</span>
                      </>
                    )}
                    {/* Swing amount is per track per pattern; 50 means off, not shown */}
                    {trackData.swing_amount > 0 && (
                      <span className="pattern-tempo-indicator">Swing: {trackData.swing_amount + 50}%</span>
                    )}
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

                        // Helper to detect chord type
                        const detectChord = (notes: number[]) => {
                          if (notes.length < 2) return null;

                            // Sort notes and get intervals from root
                            const sortedNotes = [...notes].sort((a, b) => a - b);
                            const intervals = sortedNotes.slice(1).map(n => n - sortedNotes[0]);

                            // Common chord patterns (intervals in semitones from root)
                            const chordPatterns: { [key: string]: number[][] } = {
                              'maj': [[4, 7], [4, 7, 11], [4, 7, 12]],           // Major, maj7, maj octave
                              'min': [[3, 7], [3, 7, 10], [3, 7, 12]],           // Minor, min7, min octave
                              'dim': [[3, 6], [3, 6, 9]],                         // Diminished, dim7
                              'aug': [[4, 8]],                                     // Augmented
                              'sus2': [[2, 7]],                                    // Suspended 2
                              'sus4': [[5, 7]],                                    // Suspended 4
                              '7': [[4, 7, 10]],                                   // Dominant 7
                              'maj7': [[4, 7, 11]],                                // Major 7
                              'min7': [[3, 7, 10]],                                // Minor 7
                              '5': [[7], [7, 12]],                                 // Power chord
                            };

                            // Check each pattern
                            for (const [chordName, patterns] of Object.entries(chordPatterns)) {
                              for (const pattern of patterns) {
                                if (intervals.length === pattern.length &&
                                    intervals.every((iv, idx) => iv === pattern[idx])) {
                                  return `${noteName(sortedNotes[0])}${chordName}`;
                                }
                              }
                            }

                            return null; // Unknown chord
                          };

                        // Track which indicators are actually used in this pattern
                        const usedIndicators = new Set<string>();
                        const steps = trackData.steps.slice(0, pattern.length);
                        collectUsedIndicators(steps, trackData, usedIndicators, swingBrush);

                        // Effective indicator visibility for this pattern card:
                        // hidden globally (filter chips) or via this card's legend.
                        const cardKey = `${bankIndex}-${patternIndex}-${trackIndex}`;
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
                        const recCell = (step: TrigStep) => (
                          <div
                            key={`rec-${step.step}`}
                            {...trigBrush.cellProps(brushGrid('rec'), step, steps)}
                            className={`pattern-step rec-step ${step.recorder ? 'has-trig' : ''} ${selectedStepNumber === step.step ? 'selected' : ''}`}
                            title={step.recorder ? `Step ${step.step + 1}\n${recTrigLabel(step)}` : `Step ${step.step + 1}`}
                            onClick={() => setSelectedStepNumber(step.step)}
                            style={{ cursor: 'pointer' }}
                          >
                            <div className="step-number">{step.step + 1}</div>
                            {step.recorder && <div className="step-indicators">{recMark(step)}</div>}
                          </div>
                        );

                        return (
                          <>
                            {showTrackGrid && (
                            <>
                            {/* Grid */}
                            <div className="pattern-grid track-grid">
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
                          const chordName = detectChord(allNotes);

                          // Build comprehensive tooltip
                          const tooltipParts = [`Step ${step.step + 1}`];
                          if (trigTypes.length > 0) tooltipParts.push(`Trigs: ${trigTypes.join(', ')}`);
                          if (step.trig_condition) tooltipParts.push(`Condition: ${step.trig_condition}`);
                          if (step.trig_repeats > 0) tooltipParts.push(`Repeats: ${step.trig_repeats + 1}x`);
                          if (step.micro_timing) tooltipParts.push(`Timing: ${step.micro_timing}`);
                          if (allNotes.length > 0) {
                            const notesStr = allNotes.map(noteName).join(', ');
                            tooltipParts.push(chordName ? `Chord: ${chordName} (${notesStr})` : `Notes: ${notesStr}`);
                          }
                          if (step.velocity !== null) tooltipParts.push(`${trackData.track_type === "MIDI" ? "Velocity" : "Volume"}: ${step.velocity}`);
                          if (step.plock_count > 0) tooltipParts.push(`P-Locks: ${step.plock_count}`);
                          if (step.sample_slot !== null) tooltipParts.push(`Sample: ${step.sample_slot}`);
                          const mergedRec = recMerged && step.recorder;
                          if (mergedRec) tooltipParts.push(recTrigLabel(step));
                          const note = brushNote(trigBrush.brush, step);
                          if (note) tooltipParts.push(note);

                          // With the Swing brush, the swing trigs a swing of 50 leaves silent show too, dimmed
                          const swingShown = trigBrush.brush === 'swing' ? (step.swing_trig ?? step.swing) : step.swing;

                          // Check if step has any data to display (p-locks, velocity, sample, notes, etc.)
                          // For MIDI tracks, only show notes if there's a trigger (otherwise it's just showing default note on empty steps)
                          const hasData = hasTrig || step.plock_count > 0 || step.velocity !== null ||
                                          step.sample_slot !== null || (allNotes.length > 0 && (hasTrig || trackData.track_type !== "MIDI")) ||
                                          step.trig_condition || step.trig_repeats > 0 || step.micro_timing ||
                                          swingShown || step.slide || step.oneshot || mergedRec;

                          const brushProps = trigBrush.cellProps(brushGrid(recMerged ? 'merged' : 'track'), step, steps);
                          const cell = (
                            <div
                              key={step.step}
                              {...brushProps}
                              className={`pattern-step ${hasTrig ? 'has-trig' : ''} ${mergedRec ? 'has-rec' : ''} ${trigTypes.join(' ')} ${selectedStepNumber === step.step ? 'selected' : ''}`}
                              title={tooltipParts.join('\n')}
                              onClick={() => setSelectedStepNumber(step.step)}
                              // A row starts at the first column even after a short rec row
                              style={{ cursor: 'pointer', gridColumnStart: i % 16 === 0 ? 1 : undefined }}
                            >
                              <div className="step-number">{step.step + 1}</div>
                              {hasData && (
                                <div className="step-indicators">
                                  {/* 0. Merged recorder trig, above the track trig as it records first */}
                                  {mergedRec && recMark(step)}

                                  {/* 1. Trig indicators first */}
                                  {show('trigger') && step.trigger && !(trackData.track_type === "MIDI" && allNotes.length > 0) && <span className="indicator-trigger"><i className="fas fa-circle"></i></span>}
                                  {show('oneshot') && step.oneshot && <span className="indicator-oneshot"><i className="fas fa-circle"></i></span>}
                                  {show('trigless') && step.trigless && <span className="indicator-trigless"><i className="fas fa-circle"></i></span>}
                                  {show('lock') && step.plock && <span className="indicator-lock"><i className="far fa-circle"></i></span>}

                                  {/* 2. MIDI Notes */}
                                  {show('note') && allNotes.length > 0 && (hasTrig || trackData.track_type !== "MIDI") && (
                                    <div className="note-indicator-wrapper">
                                      {allNotes.map((note, idx) => (
                                        <span key={idx} className={`indicator-note ${chordName ? 'indicator-chord' : ''}`}>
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
                                  {show('repeats') && step.trig_repeats > 0 && <span className="indicator-repeats">X</span>}
                                  {show('timing') && step.micro_timing && <span className="indicator-timing">µ</span>}
                                  {show('velocity') && step.velocity !== null && <span className="indicator-velocity">V</span>}
                                  {show('sample') && step.sample_slot !== null && <span className="indicator-sample">S</span>}

                                  {/* 5. Swing last */}
                                  {show('swing') && swingShown && <span className={`indicator-swing${step.swing ? '' : ' dim'}`}><svg viewBox="0 0 20 14" width="13" height="11"><path d="M1 7 C4 1 7 1 10 7 C13 13 16 13 19 7" fill="none" stroke="currentColor" strokeWidth="3.5" strokeLinecap="round"/></svg></span>}
                                </div>
                              )}
                              {/* What a click places, shown faintly on hover */}
                              {brushProps['data-brush'] === 'place' && <span className="brush-preview">{brushGlyph}</span>}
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
                      {/* Parameter Details Panel (track trigs) */}
                      {selectedStepNumber !== null && (() => {
                        // Find the step data for this specific pattern/track
                        const selectedStep = trackData.steps.find(s => s.step === selectedStepNumber);
                        if (!selectedStep) return null;

                        return (
                        <div className="parameter-details-panel">
                          <div className="parameter-panel-header">
                            <h4>Step {selectedStep.step + 1} details</h4>
                            <button onClick={() => setSelectedStepNumber(null)} className="close-button">×</button>
                          </div>
                          <div className="parameter-panel-content">
                            <div className="param-grid">
                              {/* Trig Information - only show if there's a trig */}
                              {selectedStep.trigger && <div className="param-item"><span>Trig Type:</span> Trigger</div>}
                              {selectedStep.trigless && <div className="param-item"><span>Trig Type:</span> Trigless</div>}
                              {selectedStep.plock && <div className="param-item"><span>Trig Type:</span> Trigless Lock</div>}
                              {selectedStep.oneshot && <div className="param-item"><span>One-Shot:</span> Yes</div>}
                              {showRecGrid && selectedStep.recorder && <div className="param-item"><span>Recorder Trig:</span> {selectedStep.recorder_oneshot ? 'Yes (One-Shot)' : 'Yes'}</div>}
                              {showRecGrid && selectedStep.recorder_sources?.length ? <div className="param-item"><span>Rec Sources:</span> {selectedStep.recorder_sources.join(', ')}</div> : null}
                              {selectedStep.swing && <div className="param-item"><span>Swing:</span> Yes</div>}
                              {selectedStep.slide && <div className="param-item"><span>Slide:</span> Yes</div>}
                              {selectedStep.trig_condition && <div className="param-item"><span>Condition:</span> {selectedStep.trig_condition}</div>}
                              {selectedStep.trig_repeats > 0 && <div className="param-item"><span>Repeats:</span> {selectedStep.trig_repeats + 1}x</div>}
                              {selectedStep.micro_timing && <div className="param-item"><span>Micro-timing:</span> {selectedStep.micro_timing}</div>}
                              {selectedStep.velocity !== null && <div className="param-item"><span>{trackData.track_type === "MIDI" ? "VEL (Velocity)" : "VOL (Volume)"}:</span> {selectedStep.velocity}</div>}
                              {(() => {
                                // A sample p-lock overrides the slot for this step; otherwise a
                                // normal trig plays the track's part-assigned sample slot.
                                const slot = selectedStep.sample_slot ?? (selectedStep.trigger ? trackData.assigned_sample_slot : null);
                                return trackData.track_type !== "MIDI" && slot !== null
                                  ? <div className="param-item"><span>Sample Slot:</span> {slot}</div>
                                  : null;
                              })()}

                              {/* Audio P-Locks: Machine Parameters, named for the machine the
                                  track runs - a Thru machine's first lock is an input, not a pitch */}
                              {(() => {
                                const machine = selectedStep.audio_plocks?.machine;
                                if (!machine) return null;
                                const labels = machineParamLabels(audioTrackMachineTypes[trackData.track_id]);
                                const values = [machine.param1, machine.param2, machine.param3,
                                  machine.param4, machine.param5, machine.param6];
                                return values.map((value, index) => {
                                  const label = labels[index];
                                  if (value == null || !label) return null;
                                  // In slice mode, STRT selects a slice: the 0-127 range always
                                  // addresses the max 64 slices, 2 per slice, regardless of the
                                  // sample's actual slice count (verified with 4/32/64-slice
                                  // test patterns): slice = value / 2 + 1.
                                  // ponytail: skipped when the step sample-locks another slot,
                                  // whose slice mode we don't know here.
                                  const isStrt = label.startsWith('STRT');
                                  const sliceMode = isStrt && trackData.slice_count != null
                                    && selectedStep.sample_slot === null;
                                  return (
                                    <div className="param-item" key={index}>
                                      <span>{sliceMode ? 'STRT (Slice)' : label}:</span>{' '}
                                      {sliceMode ? Math.floor(value / 2) + 1 : value}
                                    </div>
                                  );
                                });
                              })()}

                              {/* Audio P-Locks: LFO Parameters */}
                              {selectedStep.audio_plocks?.lfo?.spd1 != null && <div className="param-item"><span>LFO1 Speed:</span> {selectedStep.audio_plocks?.lfo?.spd1}</div>}
                              {selectedStep.audio_plocks?.lfo?.spd2 != null && <div className="param-item"><span>LFO2 Speed:</span> {selectedStep.audio_plocks?.lfo?.spd2}</div>}
                              {selectedStep.audio_plocks?.lfo?.spd3 != null && <div className="param-item"><span>LFO3 Speed:</span> {selectedStep.audio_plocks?.lfo?.spd3}</div>}
                              {selectedStep.audio_plocks?.lfo?.dep1 != null && <div className="param-item"><span>LFO1 Depth:</span> {selectedStep.audio_plocks?.lfo?.dep1}</div>}
                              {selectedStep.audio_plocks?.lfo?.dep2 != null && <div className="param-item"><span>LFO2 Depth:</span> {selectedStep.audio_plocks?.lfo?.dep2}</div>}
                              {selectedStep.audio_plocks?.lfo?.dep3 != null && <div className="param-item"><span>LFO3 Depth:</span> {selectedStep.audio_plocks?.lfo?.dep3}</div>}

                              {/* Audio P-Locks: Amp Parameters */}
                              {selectedStep.audio_plocks?.amp?.atk != null && <div className="param-item"><span>ATK (Attack):</span> {selectedStep.audio_plocks?.amp?.atk}</div>}
                              {selectedStep.audio_plocks?.amp?.hold != null && <div className="param-item"><span>HOLD (Hold):</span> {selectedStep.audio_plocks?.amp?.hold}</div>}
                              {selectedStep.audio_plocks?.amp?.rel != null && <div className="param-item"><span>REL (Release):</span> {selectedStep.audio_plocks?.amp?.rel}</div>}
                                                                      {selectedStep.audio_plocks?.amp?.bal != null && <div className="param-item"><span>BAL (Balance):</span> {selectedStep.audio_plocks?.amp?.bal}</div>}
                              {selectedStep.audio_plocks?.amp?.xvol != null && <div className="param-item"><span>XVOL (Crossfader volume):</span> {selectedStep.audio_plocks?.amp?.xvol}</div>}


                              {/* MIDI track parameters */}
                              {trackData.track_type === "MIDI" && (() => {
                                const allNotes = getStepNotes(selectedStep, trackData);
                                return (
                                  <>
                                    {allNotes.map((note, idx) => {
                                      const isDefaultNote = trackData.default_note === note &&
                                                            selectedStep.midi_plocks?.midi?.note !== note &&
                                                            selectedStep.midi_plocks?.midi?.not2 !== note &&
                                                            selectedStep.midi_plocks?.midi?.not3 !== note &&
                                                            selectedStep.midi_plocks?.midi?.not4 !== note;
                                      return (
                                        <div key={idx} className="param-item">
                                          <span>NOTE {idx + 1}:</span> {noteName(note)}{isDefaultNote ? ' (default)' : ''}
                                        </div>
                                      );
                                    })}
                                  </>
                                );
                              })()}
                                                                      {selectedStep.midi_plocks?.midi?.len != null && <div className="param-item"><span>LEN (Length):</span> {selectedStep.midi_plocks?.midi?.len}</div>}

                              {/* MIDI P-Locks: LFO Parameters */}
                              {selectedStep.midi_plocks?.lfo?.spd1 != null && <div className="param-item"><span>LFO1 Speed:</span> {selectedStep.midi_plocks?.lfo?.spd1}</div>}
                              {selectedStep.midi_plocks?.lfo?.spd2 != null && <div className="param-item"><span>LFO2 Speed:</span> {selectedStep.midi_plocks?.lfo?.spd2}</div>}
                              {selectedStep.midi_plocks?.lfo?.spd3 != null && <div className="param-item"><span>LFO3 Speed:</span> {selectedStep.midi_plocks?.lfo?.spd3}</div>}
                              {selectedStep.midi_plocks?.lfo?.dep1 != null && <div className="param-item"><span>LFO1 Depth:</span> {selectedStep.midi_plocks?.lfo?.dep1}</div>}
                              {selectedStep.midi_plocks?.lfo?.dep2 != null && <div className="param-item"><span>LFO2 Depth:</span> {selectedStep.midi_plocks?.lfo?.dep2}</div>}
                              {selectedStep.midi_plocks?.lfo?.dep3 != null && <div className="param-item"><span>LFO3 Depth:</span> {selectedStep.midi_plocks?.lfo?.dep3}</div>}
                            </div>
                          </div>
                        </div>
                        );
                      })()}
                      </>
                      )}

                      {/* Rec view: recorder trigs on their own grid, as on the hardware */}
                      {trigView === 'rec' && showRecGrid && (
                        <>
                          <div className="pattern-grid rec-grid">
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
                          {selectedStepNumber !== null && (() => {
                            const selectedStep = trackData.steps.find(s => s.step === selectedStepNumber);
                            if (!selectedStep) return null;
                            return (
                              <div className="parameter-details-panel rec-details">
                                <div className="parameter-panel-header">
                                  <h4>Step {selectedStep.step + 1} recorder details</h4>
                                  <button onClick={() => setSelectedStepNumber(null)} className="close-button">×</button>
                                </div>
                                <div className="parameter-panel-content">
                                  <div className="param-grid">
                                    <div className="param-item">
                                      <span>Recorder Trig:</span> {selectedStep.recorder ? (selectedStep.recorder_oneshot ? 'Yes (One-Shot)' : 'Yes') : 'No'}
                                    </div>
                                    {selectedStep.recorder_sources?.length ? (
                                      <div className="param-item"><span>Rec Sources:</span> {selectedStep.recorder_sources.join(', ')}</div>
                                    ) : null}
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
                          {showTrackSettings && (
                            <PatternSettingsBlock
                              pattern={pattern}
                              patternIndex={patternIndex}
                              trackIndices={tracksToDisplay}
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
      {isEditMode && (
        <TrigBrushPalette
          brush={trigBrush.brush}
          onBrush={chooseBrush}
          sources={trigBrush.sources}
          onSources={trigBrush.setSources}
          hiddenIndicators={hiddenIndicators}
        />
      )}
    </div>
  );
}
