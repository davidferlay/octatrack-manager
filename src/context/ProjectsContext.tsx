import { createContext, useContext, useState, useEffect, ReactNode } from "react";
import type {
  OctatrackLocation,
  OctatrackProject,
} from "../types/projectManagement";

// Project detail types (matching ProjectDetail.tsx)
interface CurrentState {
  bank: number;
  bank_name: string;
  pattern: number;
  part: number;
  track: number;
  midi_mode: number;
  track_othermode: number;
  audio_muted_tracks: number[];
  audio_soloed_tracks: number[];
  audio_cued_tracks: number[];
  midi_muted_tracks: number[];
  midi_soloed_tracks: number[];
}

interface MixerSettings {
  gain_ab: number;
  gain_cd: number;
  dir_ab: number;
  dir_cd: number;
  phones_mix: number;
  main_level: number;
  cue_level: number;
}

interface MemorySettings {
  load_24bit_flex: boolean;
  dynamic_recorders: boolean;
  record_24bit: boolean;
  reserved_recorder_count: number;
  reserved_recorder_length: number;
  flex_ram_free_mb: number;
  flex_ram_free_bytes?: number;
}

interface MidiSettings {
  trig_channels: number[];     // 8 MIDI track channels (0-15 or -1 for disabled)
  auto_channel: number;        // Auto channel (0-15 or -1 for disabled)
  clock_send: boolean;
  clock_receive: boolean;
  transport_send: boolean;
  transport_receive: boolean;
  prog_change_send: boolean;
  prog_change_send_channel: number;  // 0-15 or -1 for the auto channel
  prog_change_receive: boolean;
  prog_change_receive_channel: number; // 0-15 or -1 for the auto channel
}

interface MetronomeSettings {
  enabled: boolean;
  main_volume: number;
  cue_volume: number;
  pitch: number;
  tonal: boolean;
  preroll: number;
  time_signature_numerator: number;
  time_signature_denominator: number;
}

interface SampleSlot {
  slot_id: number;
  slot_type: string;
  path: string | null;
  gain: number | null;
  loop_mode: string | null;
  timestretch_mode: string | null;
  source_location: string | null;
  file_exists: boolean;
  compatibility: string | null;
  file_format: string | null;
  bit_depth: number | null;
  sample_rate: number | null;
}

export interface SampleSlots {
  static_slots: SampleSlot[];
  flex_slots: SampleSlot[];
}

export interface ProjectMetadata {
  name: string;
  tempo: number;
  time_signature: string;
  pattern_length: number;
  current_state: CurrentState;
  mixer_settings: MixerSettings;
  memory_settings: MemorySettings;
  midi_settings: MidiSettings;
  metronome_settings: MetronomeSettings;
  sample_slots: SampleSlots;
  /** Project-level CHAIN AFTER, followed by every pattern that keeps USE PRJ SET on. */
  pattern_chain_behavior: number;
  /** Project-level pattern tempo switch. */
  pattern_tempo_enabled: boolean;
  os_version: string;
}

interface TrigCounts {
  trigger: number;
  trigless: number;
  plock: number;
  oneshot: number;
  swing: number;
  slide: number;
  total: number;
}

interface PerTrackSettings {
  master_len: string;
  master_scale: string;
}

interface TrackSettings {
  start_silent: string;
  plays_free: boolean;
  trig_mode: string;
  trig_quant: string;
  oneshot_trk: boolean;
}

interface MachineParams {
  param1: number | null;
  param2: number | null;
  param3: number | null;
  param4: number | null;
  param5: number | null;
  param6: number | null;
}

interface LfoParams {
  spd1: number | null;
  spd2: number | null;
  spd3: number | null;
  dep1: number | null;
  dep2: number | null;
  dep3: number | null;
}

interface AmpParams {
  atk: number | null;
  hold: number | null;
  rel: number | null;
  vol: number | null;
  bal: number | null;
  /** XVOL - the crossfader volume, which the device exposes only under a SCENE key. */
  xvol: number | null;
}

interface AudioParameterLocks {
  machine: MachineParams;
  lfo: LfoParams;
  amp: AmpParams;
  /** FX1 and FX2 main page locks by position; absent in older mocks */
  fx1?: (number | null)[];
  fx2?: (number | null)[];
  static_slot_id: number | null;
  flex_slot_id: number | null;
}

interface MidiParams {
  note: number | null;
  vel: number | null;
  len: number | null;
  not2: number | null;
  not3: number | null;
  not4: number | null;
}

interface MidiParameterLocks {
  midi: MidiParams;
  lfo: LfoParams;
  /** By position: TRAN, LEG, MODE, SPD, RNGE, NLEN; absent in older mocks */
  arp?: (number | null)[];
  /** By position: PB, AT, CC1-CC4 */
  ctrl1?: (number | null)[];
  /** By position: CC5-CC10 */
  ctrl2?: (number | null)[];
}

export interface TrigStep {
  step: number;
  trigger: boolean;
  trigless: boolean;
  plock: boolean;
  oneshot: boolean;
  swing: boolean;
  /** Swing trig stored on the step, also at swing 50 where `swing` hides it; absent (older mocks) means `swing` */
  swing_trig?: boolean;
  slide: boolean;
  recorder: boolean;
  recorder_oneshot: boolean;
  recorder_sources?: string[];
  trig_condition: string | null;
  trig_repeats: number;
  micro_timing: string | null;
  notes: number[];
  velocity: number | null;
  plock_count: number;
  sample_slot: number | null;
  audio_plocks: AudioParameterLocks | null;
  midi_plocks: MidiParameterLocks | null;
}

// One place a sample slot is referenced from (see compute_sample_usage in Rust).
export interface SlotUsageEntry {
  bank: number;            // 0-based (0 = Bank A)
  kind: 'machine' | 'lock';
  track: number;           // 0-based audio track
  part: number | null;     // machine usage
  pattern: number | null;  // lock usage
  step: number | null;     // lock usage
  audible: boolean;        // false = referenced but never trigged
}

export interface SampleSlotUsage {
  static_usage: SlotUsageEntry[][]; // indexed by 0-based slot id
  flex_usage: SlotUsageEntry[][];
}

/** Raw stored codes of a pattern's settings, as the device keeps them. */
export interface PatternSettingsRaw {
  part: number;
  scale_mode: number;
  master_len: number;
  master_scale: number;
  /** 2-1024, null = INF */
  master_len_per_track: number | null;
  master_scale_per_track: number;
  chain: number;
  tempo_tenths: number;
}

export interface TrackSettingsRaw {
  start_silent: number;
  plays_free: boolean;
  trig_mode: number;
  trig_quant: number;
  oneshot_trk: boolean;
  per_track_len: number;
  per_track_scale: number;
  swing: number;
}

export interface TrackInfo {
  track_id: number;
  track_type: string;
  swing_amount: number;
  per_track_len: number | null;
  per_track_scale: string | null;
  pattern_settings: TrackSettings;
  raw_settings: TrackSettingsRaw;
  trig_counts: TrigCounts;
  steps: TrigStep[];
  default_note: number | null;
  assigned_sample_slot: number | null;
  slice_count: number | null;
  /** The machine of the part the pattern plays; null on MIDI tracks, absent in older mocks */
  machine_type?: string | null;
  /** FX1 and FX2 types of the part the pattern plays; null on MIDI tracks */
  fx1_type?: number | null;
  fx2_type?: number | null;
  /** The linked part's value under each of the 30 lock positions, in lock-record order */
  part_values: number[];
  /** Which of PB, AT and CC1-CC10 the linked part has on; empty on audio tracks, absent in older mocks */
  ctrl_on?: boolean[];
}

export interface Pattern {
  id: number;
  name: string;
  length: number;
  part_assignment: number;
  scale_mode: string;
  master_scale: string;
  chain_mode: string;
  /** The pattern's own chain-after value; null when it defers to the project setting. */
  chain_after: number | null;
  tempo_info: string | null;
  active_tracks: number;
  trig_counts: TrigCounts;
  per_track_settings: PerTrackSettings | null;
  has_swing: boolean;
  raw_settings: PatternSettingsRaw;
  tracks: TrackInfo[];
}

interface Part {
  id: number;
  name: string;
  patterns: Pattern[];
}

export interface Bank {
  id: string;
  name: string;
  parts: Part[];
}

// Parts machine parameter interfaces
export interface MachineParamValues {
  // FLEX/STATIC parameters
  ptch: number | null;
  strt: number | null;
  len: number | null;
  rate: number | null;
  rtrg: number | null;
  rtim: number | null;
  // THRU parameters
  in_ab: number | null;
  vol_ab: number | null;
  in_cd: number | null;
  vol_cd: number | null;
  // PICKUP parameters (ptch and len are shared with FLEX/STATIC above)
  dir: number | null;
  gain: number | null;
  op: number | null;
}

export interface MachineSetupValues {
  // FLEX/STATIC setup parameters
  xloop: number | null;
  slic: number | null;
  len: number | null;
  rate: number | null;
  tstr: number | null;
  tsns: number | null;
}

export interface PartTrackMachine {
  track_id: number;
  machine_type: string;  // "Static", "Flex", "Thru", "Neighbor", "Pickup"
  machine_params: MachineParamValues;
  machine_setup: MachineSetupValues;
  /** Static Sample Slot this track plays, 0-based (slot 1 is stored as 0). */
  static_slot_id: number;
  /** Flex Sample Slot this track plays, 0-based. */
  flex_slot_id: number;
}

/** A Part's per-track Track and Cue levels - the mixer's, not the AMP page's VOL. */
export interface PartTrackVolume {
  track_id: number;
  main: number;
  cue: number;
}

/** An audio track's recorder buffer setup - the device's two RECORDING SETUP pages. */
export interface PartTrackRecorder {
  track_id: number;
  in_ab: number;
  in_cd: number;
  rlen: number;
  trig: number;
  src3: number;
  xloop: number;
  fin: number;
  fout: number;
  ab: number;
  qrec: number;
  qpl: number;
  cd: number;
}

export interface PartTrackAmp {
  track_id: number;
  atk: number;
  hold: number;
  rel: number;
  vol: number;
  bal: number;
  /** XVOL - the crossfader volume, set from a scene rather than the AMP page. */
  xvol: number;
  // AMP SETUP parameters
  amp_setup_amp: number;         // Envelope type
  amp_setup_sync: number;        // Sync setting
  amp_setup_atck: number;        // Attack curve
  amp_setup_fx1: number;         // FX1 routing
  amp_setup_fx2: number;         // FX2 routing
}

export interface PartTrackLfo {
  track_id: number;
  // MAIN LFO parameters
  spd1: number;                  // Speed of LFO 1
  spd2: number;                  // Speed of LFO 2
  spd3: number;                  // Speed of LFO 3
  dep1: number;                  // Depth of LFO 1
  dep2: number;                  // Depth of LFO 2
  dep3: number;                  // Depth of LFO 3
  // SETUP LFO parameters (Setup 1: Parameter Target & Wave)
  lfo1_pmtr: number;             // LFO 1 Parameter Target
  lfo2_pmtr: number;             // LFO 2 Parameter Target
  lfo3_pmtr: number;             // LFO 3 Parameter Target
  lfo1_wave: number;             // LFO 1 Waveform
  lfo2_wave: number;             // LFO 2 Waveform
  lfo3_wave: number;             // LFO 3 Waveform
  // SETUP LFO parameters (Setup 2: Multiplier & Trigger)
  lfo1_mult: number;             // LFO 1 Speed Multiplier
  lfo2_mult: number;             // LFO 2 Speed Multiplier
  lfo3_mult: number;             // LFO 3 Speed Multiplier
  lfo1_trig: number;             // LFO 1 Trigger Mode
  lfo2_trig: number;             // LFO 2 Trigger Mode
  lfo3_trig: number;             // LFO 3 Trigger Mode
  // CUSTOM LFO Design (16-step waveform)
  custom_lfo_design: number[];   // 16 values (0-255) representing custom waveform shape
  custom_lfo_interpolation: number[];  // 16 x 0|1, 1 = smooth (interpolated to the next step)
}

export interface PartTrackFx {
  track_id: number;
  fx1_type: number;              // FX1 effect type (0-24+)
  fx2_type: number;              // FX2 effect type (0-24+)
  // FX1 main parameters (6 params)
  fx1_param1: number;
  fx1_param2: number;
  fx1_param3: number;
  fx1_param4: number;
  fx1_param5: number;
  fx1_param6: number;
  // FX2 main parameters (6 params)
  fx2_param1: number;
  fx2_param2: number;
  fx2_param3: number;
  fx2_param4: number;
  fx2_param5: number;
  fx2_param6: number;
  // FX1 setup parameters (6 params)
  fx1_setup1: number;
  fx1_setup2: number;
  fx1_setup3: number;
  fx1_setup4: number;
  fx1_setup5: number;
  fx1_setup6: number;
  // FX2 setup parameters (6 params)
  fx2_setup1: number;
  fx2_setup2: number;
  fx2_setup3: number;
  fx2_setup4: number;
  fx2_setup5: number;
  fx2_setup6: number;
}

// MIDI track parameter interfaces
export interface PartTrackMidiNote {
  track_id: number;              // 0-7 for MIDI tracks M1-M8
  // NOTE MAIN parameters
  note: number;
  vel: number;
  len: number;
  not2: number;
  not3: number;
  not4: number;
  // NOTE SETUP parameters
  chan: number;                  // MIDI channel
  bank: number;                  // Bank select
  prog: number;                  // Program change
  sbnk: number;                  // Sub bank
}

export interface PartTrackMidiArp {
  track_id: number;              // 0-7 for MIDI tracks M1-M8
  // ARP MAIN parameters
  tran: number;                  // Transpose
  leg: number;                   // Legato
  mode: number;                  // Arpeggiator mode
  spd: number;                   // Speed
  rnge: number;                  // Range
  nlen: number;                  // Note length
  // ARP SETUP parameters
  len: number;                   // Arp sequence length
  key: number;                   // Scale/key setting
}

export interface PartTrackMidiCtrl1 {
  track_id: number;              // 0-7 for MIDI tracks M1-M8
  // CTRL1 MAIN parameters
  pb: number;                    // Pitch bend
  at: number;                    // Aftertouch
  cc1: number;                   // CC1 value
  cc2: number;                   // CC2 value
  cc3: number;                   // CC3 value
  cc4: number;                   // CC4 value
  // CTRL1 SETUP parameters (CC numbers, not values)
  cc1_num: number;               // CC1 number
  cc2_num: number;               // CC2 number
  cc3_num: number;               // CC3 number
  cc4_num: number;               // CC4 number
  // 1 while the track sends the control, 0 where the device shows OFF
  pb_on: number;
  at_on: number;
  cc1_on: number;
  cc2_on: number;
  cc3_on: number;
  cc4_on: number;
}

export interface PartTrackMidiCtrl2 {
  track_id: number;              // 0-7 for MIDI tracks M1-M8
  // CTRL2 MAIN parameters
  cc5: number;                   // CC5 value
  cc6: number;                   // CC6 value
  cc7: number;                   // CC7 value
  cc8: number;                   // CC8 value
  cc9: number;                   // CC9 value
  cc10: number;                  // CC10 value
  // CTRL2 SETUP parameters (CC numbers, not values)
  cc5_num: number;               // CC5 number
  cc6_num: number;               // CC6 number
  cc7_num: number;               // CC7 number
  cc8_num: number;               // CC8 number
  cc9_num: number;               // CC9 number
  cc10_num: number;              // CC10 number
  // 1 while the track sends the control, 0 where the device shows OFF
  cc5_on: number;
  cc6_on: number;
  cc7_on: number;
  cc8_on: number;
  cc9_on: number;
  cc10_on: number;
}

export interface PartData {
  part_id: number;
  machines: PartTrackMachine[];
  volumes: PartTrackVolume[];
  amps: PartTrackAmp[];
  lfos: PartTrackLfo[];
  fxs: PartTrackFx[];
  midi_notes: PartTrackMidiNote[];
  midi_arps: PartTrackMidiArp[];
  midi_lfos: PartTrackLfo[];        // Reuses audio LFO structure
  midi_ctrl1s: PartTrackMidiCtrl1[];
  midi_ctrl2s: PartTrackMidiCtrl2[];
  recorders: PartTrackRecorder[];
}

// Response from load_parts_data including bank-level state flags
export interface PartsDataResponse {
  parts: PartData[];
  parts_edited_bitmask: number;  // Bitmask: bit 0 = Part 1, etc.
  parts_saved_state: number[];   // Array of 4: 1 = has valid saved state, 0 = no
}

interface ProjectsContextType {
  locations: OctatrackLocation[];
  standaloneProjects: OctatrackProject[];
  hasScanned: boolean;
  openLocations: Set<number>;
  openSets: Set<string>;
  isIndividualProjectsOpen: boolean;
  isBookmarksOpen: boolean;
  isLocationsOpen: boolean;
  closedStandaloneGroups: Set<string>;
  searchText: string;
  setLocations: (locations: OctatrackLocation[] | ((prev: OctatrackLocation[]) => OctatrackLocation[])) => void;
  setStandaloneProjects: (projects: OctatrackProject[] | ((prev: OctatrackProject[]) => OctatrackProject[])) => void;
  setHasScanned: (scanned: boolean) => void;
  setOpenLocations: (openLocs: Set<number> | ((prev: Set<number>) => Set<number>)) => void;
  setOpenSets: (openSets: Set<string> | ((prev: Set<string>) => Set<string>)) => void;
  setIsIndividualProjectsOpen: (open: boolean) => void;
  setIsBookmarksOpen: (open: boolean) => void;
  setIsLocationsOpen: (open: boolean) => void;
  setClosedStandaloneGroups: (groups: Set<string> | ((prev: Set<string>) => Set<string>)) => void;
  setSearchText: (text: string) => void;
  clearAll: () => void;
}

const ProjectsContext = createContext<ProjectsContextType | undefined>(undefined);

const SESSION_STORAGE_KEY = "octatrack_scanned_projects";

interface ProjectsProviderProps {
  children: ReactNode;
}

export function ProjectsProvider({ children }: ProjectsProviderProps) {
  // Initialize state from sessionStorage if available
  const [locations, setLocationsState] = useState<OctatrackLocation[]>(() => {
    try {
      const stored = sessionStorage.getItem(SESSION_STORAGE_KEY);
      if (stored) {
        const parsed = JSON.parse(stored);
        return parsed.locations || [];
      }
    } catch (error) {
      console.error("Error loading from sessionStorage:", error);
    }
    return [];
  });

  const [standaloneProjects, setStandaloneProjectsState] = useState<OctatrackProject[]>(() => {
    try {
      const stored = sessionStorage.getItem(SESSION_STORAGE_KEY);
      if (stored) {
        const parsed = JSON.parse(stored);
        return parsed.standaloneProjects || [];
      }
    } catch (error) {
      console.error("Error loading from sessionStorage:", error);
    }
    return [];
  });

  const [hasScanned, setHasScannedState] = useState<boolean>(() => {
    try {
      const stored = sessionStorage.getItem(SESSION_STORAGE_KEY);
      if (stored) {
        const parsed = JSON.parse(stored);
        return parsed.hasScanned || false;
      }
    } catch (error) {
      console.error("Error loading from sessionStorage:", error);
    }
    return false;
  });

  const [openLocations, setOpenLocationsState] = useState<Set<number>>(() => {
    try {
      const stored = sessionStorage.getItem(SESSION_STORAGE_KEY);
      if (stored) {
        const parsed = JSON.parse(stored);
        return new Set(parsed.openLocations || []);
      }
    } catch (error) {
      console.error("Error loading from sessionStorage:", error);
    }
    return new Set();
  });

  const [isIndividualProjectsOpen, setIsIndividualProjectsOpenState] = useState<boolean>(() => {
    try {
      const stored = sessionStorage.getItem(SESSION_STORAGE_KEY);
      if (stored) {
        const parsed = JSON.parse(stored);
        return parsed.isIndividualProjectsOpen ?? true;
      }
    } catch (error) {
      console.error("Error loading from sessionStorage:", error);
    }
    return true;
  });

  const [isBookmarksOpen, setIsBookmarksOpen] = useState<boolean>(() => {
    try {
      const stored = sessionStorage.getItem(SESSION_STORAGE_KEY);
      if (stored) return JSON.parse(stored).isBookmarksOpen ?? true;
    } catch (error) {
      console.error("Error loading from sessionStorage:", error);
    }
    return true;
  });

  const [openSets, setOpenSetsState] = useState<Set<string>>(() => {
    try {
      const stored = sessionStorage.getItem(SESSION_STORAGE_KEY);
      if (stored) {
        const parsed = JSON.parse(stored);
        return new Set(parsed.openSets || []);
      }
    } catch (error) {
      console.error("Error loading from sessionStorage:", error);
    }
    return new Set();
  });

  const [isLocationsOpen, setIsLocationsOpenState] = useState<boolean>(() => {
    try {
      const stored = sessionStorage.getItem(SESSION_STORAGE_KEY);
      if (stored) {
        const parsed = JSON.parse(stored);
        return parsed.isLocationsOpen ?? true;
      }
    } catch (error) {
      console.error("Error loading from sessionStorage:", error);
    }
    return true;
  });

  const [closedStandaloneGroups, setClosedStandaloneGroupsState] = useState<Set<string>>(() => {
    try {
      const stored = sessionStorage.getItem(SESSION_STORAGE_KEY);
      if (stored) {
        const parsed = JSON.parse(stored);
        return new Set(parsed.closedStandaloneGroups || []);
      }
    } catch (error) {
      console.error("Error loading from sessionStorage:", error);
    }
    return new Set();
  });

  // Home page project-list filter. Session-scoped like the collapse state above: it
  // survives navigating into a project and back, but never an app restart - a filter
  // restored on launch would look exactly like projects having gone missing.
  const [searchText, setSearchTextState] = useState<string>(() => {
    try {
      const stored = sessionStorage.getItem(SESSION_STORAGE_KEY);
      if (stored) {
        const parsed = JSON.parse(stored);
        return parsed.searchText || "";
      }
    } catch (error) {
      console.error("Error loading from sessionStorage:", error);
    }
    return "";
  });

  // Save projects list to sessionStorage whenever state changes
  useEffect(() => {
    try {
      const data = {
        locations,
        standaloneProjects,
        hasScanned,
        openLocations: Array.from(openLocations),
        openSets: Array.from(openSets),
        isIndividualProjectsOpen,
        isBookmarksOpen,
        isLocationsOpen,
        closedStandaloneGroups: Array.from(closedStandaloneGroups),
        searchText,
      };
      sessionStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(data));
    } catch (error) {
      console.error("Error saving to sessionStorage:", error);
    }
  }, [locations, standaloneProjects, hasScanned, openLocations, openSets, isIndividualProjectsOpen, isBookmarksOpen, isLocationsOpen, closedStandaloneGroups, searchText]);

  const setLocations = (newLocations: OctatrackLocation[] | ((prev: OctatrackLocation[]) => OctatrackLocation[])) => {
    setLocationsState(newLocations);
  };

  const setStandaloneProjects = (projects: OctatrackProject[] | ((prev: OctatrackProject[]) => OctatrackProject[])) => {
    setStandaloneProjectsState(projects);
  };

  const setHasScanned = (scanned: boolean) => {
    setHasScannedState(scanned);
  };

  const setOpenLocations = (openLocs: Set<number> | ((prev: Set<number>) => Set<number>)) => {
    setOpenLocationsState(openLocs);
  };

  const setOpenSets = (openSetsArg: Set<string> | ((prev: Set<string>) => Set<string>)) => {
    setOpenSetsState(openSetsArg);
  };

  const setIsIndividualProjectsOpen = (open: boolean) => {
    setIsIndividualProjectsOpenState(open);
  };

  const setIsLocationsOpen = (open: boolean) => {
    setIsLocationsOpenState(open);
  };

  const setClosedStandaloneGroups = (groups: Set<string> | ((prev: Set<string>) => Set<string>)) => {
    setClosedStandaloneGroupsState(groups);
  };

  const setSearchText = (text: string) => {
    setSearchTextState(text);
  };

  const clearAll = () => {
    setLocationsState([]);
    setStandaloneProjectsState([]);
    setHasScannedState(false);
    setOpenLocationsState(new Set());
    setOpenSetsState(new Set());
    setIsIndividualProjectsOpenState(true);
    setIsBookmarksOpen(true);
    setIsLocationsOpenState(true);
    setClosedStandaloneGroupsState(new Set());
    setSearchTextState("");
    sessionStorage.removeItem(SESSION_STORAGE_KEY);
  };

  const value: ProjectsContextType = {
    locations,
    standaloneProjects,
    hasScanned,
    openLocations,
    openSets,
    isIndividualProjectsOpen,
    isBookmarksOpen,
    isLocationsOpen,
    closedStandaloneGroups,
    searchText,
    setLocations,
    setStandaloneProjects,
    setHasScanned,
    setOpenLocations,
    setOpenSets,
    setIsIndividualProjectsOpen,
    setIsBookmarksOpen,
    setIsLocationsOpen,
    setClosedStandaloneGroups,
    setSearchText,
    clearAll,
  };

  return <ProjectsContext.Provider value={value}>{children}</ProjectsContext.Provider>;
}

export function useProjects() {
  const context = useContext(ProjectsContext);
  if (context === undefined) {
    throw new Error("useProjects must be used within a ProjectsProvider");
  }
  return context;
}
