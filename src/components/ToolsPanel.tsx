import { useCallback, useEffect, useMemo, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { open } from "@tauri-apps/plugin-dialog";
import { useProjects } from "../context/ProjectsContext";
import type { Bank, SampleSlotUsage, SlotUsageEntry } from "../context/ProjectsContext";
import type { PoolUsageEntry } from "../types/audioFile";
import { usePoolUsage, invalidatePoolUsage } from "../hooks/usePoolUsage";
import { formatBankName } from "./BankSelector";
import "../App.css";
import { FixMissingSamplesModal } from "./FixMissingSamplesModal";
import { MissingSamplesListModal } from "./MissingSamplesListModal";
import { CreateProjectModal } from "./CreateProjectModal";
import { ClearProjectPanel } from "./ClearProjectPanel";
import { ExportImportPanel } from "./ExportImportPanel";
import { ALL_ATTRIBUTES } from "../utils/slotAttributes";
import { ProjectSelectorModal } from "./ProjectSelectorModal";
import { ProjectIncompatibleListModal, FixProjectFilesModal } from "./FixProjectFilesModal";
import type { IncompatibleFile, PoolFixResult } from "./FixPoolFilesModal";
import { PathContextMenu, PurgeFilesModal, purgeAudioFileCount, purgeNonAudioFileCount, PurgeUnusedListModal, type ClearableSlot, type PurgeUnit } from "./PurgeFilesModal";
import { audioKind, usageKey } from "./AudioFileTable";
import { normalizePath } from "./SampleSlotsTable";
import { isUnderBackupsDir } from "../utils/purgeBackups";
import { useEscapeClose } from "../hooks/useEscapeClose";
import {
  applyItemClick,
  destRangeFrom,
  pairSourcesWithDests,
  orderCopyPairs,
  type SelectionState,
} from "../utils/multiSelect";

const TOOLS_STORAGE_KEY_PREFIX = "octatrack-tools-settings-";

/** Appended to the tooltip of every source item that takes a multi-selection. */
const MULTI_SELECT_HINT = " - shift-click for a range, ctrl-click to add";

function sameIndices(a: number[], b: number[]): boolean {
  return a.length === b.length && a.every((v, i) => v === b[i]);
}

/** A DOM click carrying the file-explorer modifiers. */
function clickModifiers(e: { shiftKey: boolean; ctrlKey: boolean; metaKey: boolean }) {
  return { shift: e.shiftKey, ctrl: e.ctrlKey || e.metaKey };
}

// Natural sort comparator: "Project_2" < "Project_10" (not lexicographic)
function naturalCompare(a: string, b: string): number {
  return a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });
}

// Sort locations: external devices (CompactFlash, Usb) first, then local, alphabetically within each group
function compareLocations(a: { name: string; device_type: string }, b: { name: string; device_type: string }): number {
  const aIsLocal = a.device_type === "LocalCopy";
  const bIsLocal = b.device_type === "LocalCopy";
  if (aIsLocal !== bIsLocal) return aIsLocal ? 1 : -1;
  return naturalCompare(a.name, b.name);
}

// Operation types
type OperationType = "copy_bank" | "copy_parts" | "copy_scenes" | "copy_patterns" | "copy_tracks" | "copy_sample_slots" | "clear_project" | "export_import" | "fix_missing_samples" | "fix_project_samples" | "purge_project_samples";

// Part assignment modes for copy_patterns
type PartAssignmentMode = "keep_original" | "copy_source_part" | "select_specific";

// Track mode for copy_patterns
type TrackMode = "all" | "specific";

// Mode scope for copy_patterns (when trackMode is "all")
type ModeScope = "audio" | "both" | "midi";

// Copy mode for copy_tracks
type CopyTrackMode = "part_params" | "pattern_triggers" | "both";

// Slot type for copy_sample_slots
type SlotType = "static" | "flex" | "both";

// Audio mode for copy_sample_slots
type AudioMode = "mirror" | "copy" | "move_to_pool";

interface AudioPoolStatus {
  exists: boolean;
  path: string | null;
  set_path: string | null;
}

interface MissingSample {
  filename: string;
  original_path: string;
  slot_type: string; // "flex", "static", or "both"
  flex_slot_ids: number[];
  static_slot_ids: number[];
}

type PoolOption = "use_from_pool" | "copy_to_project";
type OtherProjectOption = "move_to_pool" | "copy_to_project";

/** Compatibility-relevant slot fields needed for the Fix Project Samples scan. */
interface CompatSlot {
  path: string | null;
  compatibility: string | null;
  file_exists: boolean;
}

interface ToolsPanelProps {
  projectPath: string;
  projectName: string;
  banks: Bank[];
  loadedBankIndices: Set<number>;
  onBankUpdated?: (bankIndex: number) => void;
  onProjectRefresh?: () => void;
  sampleSlots?: { flex_slots: CompatSlot[]; static_slots: CompatSlot[] };
  slotUsage?: SampleSlotUsage | null;
  initialOperation?: OperationType;
  onInitialOperationConsumed?: () => void;
}

interface ProjectOption {
  name: string;
  path: string;
}

interface ToolsSettings {
  operation: OperationType;
  partAssignmentMode: PartAssignmentMode;
  trackMode: TrackMode;
  modeScope: ModeScope;
  copyTrackMode: CopyTrackMode;
  slotType: SlotType;
  audioMode: AudioMode;
  copyAssignments: boolean;
  copyAttributes: boolean;
  selectedAttributes: string[];
  sourceProject: string;
  destProject: string;
  sourceSampleStart: number;
  sourceSampleEnd: number;
  destSampleStart: number;
  poolOption: PoolOption;
  otherProjectOption: OtherProjectOption;
  skipReview: boolean;
  skipProjectReview: boolean;
}

function loadToolsSettings(projectPath: string): Partial<ToolsSettings> {
  try {
    const key = TOOLS_STORAGE_KEY_PREFIX + projectPath;
    const stored = sessionStorage.getItem(key);
    if (stored) {
      return JSON.parse(stored);
    }
  } catch (error) {
    console.error("Error loading tools settings:", error);
  }
  return {};
}

function saveToolsSettings(projectPath: string, settings: ToolsSettings): void {
  try {
    const key = TOOLS_STORAGE_KEY_PREFIX + projectPath;
    sessionStorage.setItem(key, JSON.stringify(settings));
  } catch (error) {
    console.error("Error saving tools settings:", error);
  }
}

interface ScanResult {
  locations: OctatrackLocation[];
  standalone_projects: OctatrackProject[];
}

interface OctatrackProject {
  name: string;
  path: string;
  has_project_file: boolean;
  has_banks: boolean;
}

interface OctatrackSet {
  name: string;
  path: string;
  has_audio_pool: boolean;
  projects: OctatrackProject[];
}

interface OctatrackLocation {
  name: string;
  path: string;
  device_type: "CompactFlash" | "Usb" | "LocalCopy";
  sets: OctatrackSet[];
}

export function ToolsPanel({ projectPath, projectName, banks, loadedBankIndices, onBankUpdated, onProjectRefresh, sampleSlots = { flex_slots: [], static_slots: [] }, slotUsage = null, initialOperation, onInitialOperationConsumed }: ToolsPanelProps) {
  const { locations, standaloneProjects, setLocations, setStandaloneProjects, setHasScanned } = useProjects();

  // Load saved settings (per-project, session-only)
  const savedSettings = loadToolsSettings(projectPath);

  // Operation selection
  const [operation, setOperation] = useState<OperationType>(savedSettings.operation || "copy_bank");

  // Lets a caller (e.g. the health glyph on the Sample Slots tabs) jump straight
  // to a specific operation instead of whatever was last selected/persisted.
  useEffect(() => {
    if (initialOperation) {
      setOperation(initialOperation);
      onInitialOperationConsumed?.();
    }
    // onInitialOperationConsumed intentionally omitted: it's a one-shot callback,
    // and including it would risk re-firing if the parent passes a new function
    // reference across renders.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialOperation]);

  // Source selection
  const [sourceBankIndex, setSourceBankIndex] = useState<number>(0);
  // Copy Banks takes several source banks at once; the rest of the tools still
  // copy out of one bank. Shift/ctrl-click ranges need an anchor to range from.
  const [sourceBankSelection, setSourceBankSelection] = useState<SelectionState>({ selection: [0], anchor: 0 });
  const sourceBankIndices = sourceBankSelection.selection;
  const [sourcePartIndices, setSourcePartIndices] = useState<number[]>([0]);
  const [sourcePatternSelection, setSourcePatternSelection] = useState<SelectionState>({ selection: [0], anchor: 0 });
  const sourcePatternIndices = sourcePatternSelection.selection;
  const setSourcePatternIndices = useCallback((selection: number[]) => {
    setSourcePatternSelection({ selection, anchor: selection.length > 0 ? selection[0] : null });
  }, []);
  // Copy Scenes picks scenes out of one Part, so it keeps its own selections rather
  // than sharing Copy Parts' - the two mean different things by "part".
  const [sceneSourcePartIndex, setSceneSourcePartIndex] = useState<number>(0);
  // All four source Parts have to pair with the same four, so the destination follows
  const sceneSourceAllParts = sceneSourcePartIndex === -1;
  const [sourceSceneSelection, setSourceSceneSelection] = useState<SelectionState>({ selection: [0], anchor: 0 });
  const sourceSceneIndices = sourceSceneSelection.selection;
  const selectSourceScene = useCallback((idx: number, e: React.MouseEvent) => {
    setSourceSceneSelection((prev) => applyItemClick(prev, idx, clickModifiers(e)));
  }, []);
  const [sourceTrackIndices, setSourceTrackIndices] = useState<number[]>([]); // Copy Tracks source
  const [patternsTrackIndices, setPatternsTrackIndices] = useState<number[]>([]); // Copy Patterns specific tracks filter
  const [sourceSampleIndices, setSourceSampleIndices] = useState<number[]>(() => {
    const start = savedSettings.sourceSampleStart ?? 0;
    const end = savedSettings.sourceSampleEnd ?? 127;
    return Array.from({ length: end - start + 1 }, (_, i) => start + i);
  });

  // Source project: defaults to the project being viewed, but any project can be
  // read from - the copy commands have always taken a source path.
  const [sourceProject, setSourceProject] = useState<string>(savedSettings.sourceProject || projectPath);

  // Destination selection
  const [destProject, setDestProject] = useState<string>(savedSettings.destProject || projectPath);
  const [destBankIndices, setDestBankIndices] = useState<number[]>([0]); // For copy_bank multi-select
  const [destPartBankIndices, setDestPartBankIndices] = useState<number[]>([0]); // For copy_parts multi-select dest banks
  const [destPatternBankIndices, setDestPatternBankIndices] = useState<number[]>([0]); // For copy_patterns multi-select dest banks
  const [destTrackBankIndices, setDestTrackBankIndices] = useState<number[]>([0]); // For copy_tracks multi-select dest banks
  const [destPartIndices, setDestPartIndices] = useState<number[]>([0]);
  const [destPatternIndices, setDestPatternIndices] = useState<number[]>([0]); // For copy_patterns multi-select
  const [destTrackIndices, setDestTrackIndices] = useState<number[]>([]);
  const [sceneDestBankIndices, setSceneDestBankIndices] = useState<number[]>([0]);
  const [sceneDestPartIndices, setSceneDestPartIndices] = useState<number[]>([0]);
  const toggleSceneDestPart = useCallback((idx: number) => {
    setSceneDestPartIndices((prev) => prev.includes(idx)
      ? prev.filter(i => i !== idx)
      : [...prev, idx].sort((a, b) => a - b));
  }, []);
  const [destSceneIndices, setDestSceneIndices] = useState<number[]>([0]);
  /** Which scenes the fader sits between is Part state, not scene data, so it is asked for. */
  // Several scenes copy pairwise, so the destination holds exactly as many
  const sceneRunLocked = sourceSceneIndices.length > 1;
  const [destSampleStart, setDestSampleStart] = useState<number>(savedSettings.destSampleStart ?? 0);

  // Operation-specific options
  // Copy Patterns options
  const [partAssignmentMode, setPartAssignmentMode] = useState<PartAssignmentMode>(savedSettings.partAssignmentMode || "keep_original");
  const [destPart, setDestPart] = useState<number>(-1); // -1 = no selection
  const [trackMode, setTrackMode] = useState<TrackMode>(savedSettings.trackMode || "all");
  const [modeScope, setModeScope] = useState<ModeScope>(savedSettings.modeScope || "audio");

  // Copy Tracks options
  const [copyTrackMode, setCopyTrackMode] = useState<CopyTrackMode>(savedSettings.copyTrackMode || "part_params");
  const [copyTrackSourcePatternIndex, setCopyTrackSourcePatternIndex] = useState<number>(-1); // -1 = All, 0-15 = specific
  const [copyTrackDestPatternIndices, setCopyTrackDestPatternIndices] = useState<number[]>([]); // empty = All, [0-15] = specific
  const [sourcePartIndex, setSourcePartIndex] = useState<number>(0); // 0 = Part 1, -1 = All parts, -2 = no selection
  const [destTrackPartIndices, setDestTrackPartIndices] = useState<number[]>([0]); // Copy Tracks dest parts: array of 0-3, or [0,1,2,3] for All

  // Copy Sample Slots options
  const [slotType, setSlotType] = useState<SlotType>(savedSettings.slotType || "flex");
  const [audioMode, setAudioMode] = useState<AudioMode>(savedSettings.audioMode || "mirror");
  const [copyAssignments, setCopyAssignments] = useState<boolean>(savedSettings.copyAssignments ?? true);
  const [copyAttributes, setCopyAttributes] = useState<boolean>(savedSettings.copyAttributes ?? false);
  const [selectedAttributes, setSelectedAttributes] = useState<string[]>(savedSettings.selectedAttributes ?? [...ALL_ATTRIBUTES]);
  const [sampleSelectionMode, setSampleSelectionMode] = useState<"one" | "range">("range");

  // Copy Banks with samples options
  const [copySamples, setCopySamples] = useState<boolean>(true);
  const [sampleScope, setSampleScope] = useState<"referenced_only" | "all_configured">("referenced_only");
  const [bankAudioMode, setBankAudioMode] = useState<AudioMode>("mirror");
  const [slotPlacement, setSlotPlacement] = useState<"keep_position" | "stack_from_first">("keep_position");
  const [slotValidation, setSlotValidation] = useState<{
    static_needed: number;
    flex_needed: number;
    static_available: number;
    flex_available: number;
    static_dedup: number;
    flex_dedup: number;
    missing_files: number;
    flex_ram_free_mb: number;
    flex_ram_new_mb: number;
    flex_ram_free_after_copy_mb: number;
    flex_memory_warning: string | null;
    is_valid: boolean;
    error_message: string | null;
  } | null>(null);

  // Fix Missing Samples state
  const [missingSamples, setMissingSamples] = useState<MissingSample[]>([]);
  const [poolOption, setPoolOption] = useState<PoolOption>(
    (savedSettings.poolOption as PoolOption) || "use_from_pool"
  );
  const [otherProjectOption, setOtherProjectOption] = useState<OtherProjectOption>(
    (savedSettings.otherProjectOption as OtherProjectOption) || "copy_to_project"
  );
  const [skipReview, setSkipReview] = useState<boolean>(
    savedSettings.skipReview ?? true
  );
  const [showFixModal, setShowFixModal] = useState<boolean>(false);
  const [showMissingSamplesListModal, setShowMissingSamplesListModal] = useState<boolean>(false);
  const [loadingMissingSamples, setLoadingMissingSamples] = useState<boolean>(false);

  // Fix Project Samples state
  const [loadingProjectSamples, setLoadingProjectSamples] = useState<boolean>(false);
  const [projectScanProgress, setProjectScanProgress] = useState<number>(0);
  const [projectScanTotal, setProjectScanTotal] = useState<number>(0);
  const [skipProjectReview, setSkipProjectReview] = useState<boolean>(
    savedSettings.skipProjectReview ?? false
  );
  const [includeUnreferenced, setIncludeUnreferenced] = useState<boolean>(false);
  const [showFixProjectModal, setShowFixProjectModal] = useState<boolean>(false);
  const [showProjectIncompatibleListModal, setShowProjectIncompatibleListModal] = useState<boolean>(false);

  // Purge Project Samples state.
  // Both the "as-is" and "slots simulated cleared" scans are pre-fetched in
  // the background (always with excludeBackups: false, the maximal set) so
  // toggling either checkbox never re-hits the backend - see the effect
  // below and isUnderBackupsDir. null means "not fetched yet".
  const [purgeUnitsAsIs, setPurgeUnitsAsIs] = useState<PurgeUnit[] | null>(null);
  // Total audio files the purge scan walked - the "of N scanned" denominator.
  const [purgeScanTotal, setPurgeScanTotal] = useState<number | null>(null);
  const [purgeUnitsSimulated, setPurgeUnitsSimulated] = useState<PurgeUnit[] | null>(null);
  // Count of loaded-but-untriggered slots that would also be cleared this
  // run, computed alongside the scan whenever clearUnusedSlots is on - see
  // count_unused_slot_assignments. null when the option is off (or not yet
  // resolved), which PurgeFilesModal treats as "don't show that line".
  const [purgeSlotsToClear, setPurgeSlotsToClear] = useState<ClearableSlot[] | null>(null);
  // Fraction of the 3 background scan calls below (as-is, simulated,
  // slot count) that have resolved so far, as a whole percentage - mirrors
  // Fix Project Samples's "Scanning... N%" status label.
  const [purgeScanProgress, setPurgeScanProgress] = useState<number>(0);
  // What the purge run should actually do. Replaces the old "Clear unused
  // sample slot assignments" checkbox: the two effects are independent, and
  // a slots-only run was previously impossible to express.
  // Right-click menu on the Move destination path and on the source/destination
  // project buttons - the same Copy path / Open in file explorer pair the purge
  // tables offer on their rows.
  const [destMenu, setDestMenu] = useState<{ x: number; y: number; path: string; isDirectory?: boolean } | null>(null);
  const openPathMenu = useCallback((path: string, isDirectory = false) => (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setDestMenu({ x: e.clientX, y: e.clientY, path, isDirectory });
  }, []);
  useEffect(() => {
    if (!destMenu) return;
    // Capture phase (the panel stops propagation), but clicks landing on the
    // menu itself must reach its buttons - closing here first would unmount
    // them before their onClick ever runs.
    const close = (e: MouseEvent) => {
      if ((e.target as HTMLElement | null)?.closest?.('.context-menu')) return;
      setDestMenu(null);
    };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setDestMenu(null); };
    document.addEventListener('click', close, true);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('click', close, true);
      document.removeEventListener('keydown', onKey);
    };
  }, [destMenu]);
  const [purgeScope, setPurgeScope] = useState<'files' | 'slots' | 'both'>('files');
  const clearUnusedSlots = purgeScope !== 'files';
  const purgesFiles = purgeScope !== 'slots';
  const [excludeBackups, setExcludeBackups] = useState<boolean>(true);
  const [purgeReviewBeforeApply, setPurgeReviewBeforeApply] = useState<boolean>(true);
  const [purgeMode, setPurgeMode] = useState<'delete' | 'move'>('move');
  const [purgeDestination, setPurgeDestination] = useState<string>('');
  const [showPurgeListModal, setShowPurgeListModal] = useState<boolean>(false);
  const [showPurgeModal, setShowPurgeModal] = useState<boolean>(false);
  // Bumped after a successful purge to force the scan effect below to re-run
  // (its own dependencies don't otherwise change), so the Status panel/list
  // modal don't keep showing already-removed-or-moved files.
  const [purgeRescanKey, setPurgeRescanKey] = useState<number>(0);

  // Audio Pool status
  const [audioPoolStatus, setAudioPoolStatus] = useState<AudioPoolStatus | null>(null);
  const [sameSetStatus, setSameSetStatus] = useState<boolean>(false);
  const [missingSourceFiles, setMissingSourceFiles] = useState<number>(0);

  // UI state
  const [isExecuting, setIsExecuting] = useState<boolean>(false);
  const [showProgress, setShowProgress] = useState<boolean>(false);
  const [executingDetails, setExecutingDetails] = useState<string>("");
  const [statusMessage, setStatusMessage] = useState<string>("");
  // The success/error/info modal is dismissible - Escape closes it like the × does.
  useEscapeClose(() => setStatusMessage(""), !!statusMessage);
  const [statusType, setStatusType] = useState<"success" | "error" | "info" | "">("");
  // Which pane the project picker was opened for, or null when it is closed.
  const [showProjectSelector, setShowProjectSelector] = useState<"source" | "dest" | null>(null);
  const [createModalTarget, setCreateModalTarget] = useState<{ setPath: string; setName: string } | null>(null);
  const [isManualBrowseOpen, setIsManualBrowseOpen] = useState<boolean>(true);
  const [isScanning, setIsScanning] = useState<boolean>(false);
  const [browsedProjects, setBrowsedProjects] = useState<{ name: string; path: string }[]>([]);

  // Rescan for devices
  async function handleRescan() {
    setIsScanning(true);
    try {
      const result = await invoke<ScanResult>("scan_devices");
      const sortedLocations = [...result.locations].sort(compareLocations);
      const sortedStandaloneProjects = [...result.standalone_projects].sort((a, b) =>
        naturalCompare(a.name, b.name)
      );
      setLocations(sortedLocations);
      setStandaloneProjects(sortedStandaloneProjects);
      setHasScanned(true);
    } catch (error) {
      console.error("Error scanning devices:", error);
    } finally {
      setIsScanning(false);
    }
  }

  // Create a project outside the Sets the picker knows about: the user chooses
  // any folder and the project is made directly inside it. create_project only
  // needs an existing directory as the parent, so a Set is not required.
  async function handleCreateElsewhere() {
    const selected = await open({
      directory: true,
      multiple: false,
      title: "Select the Folder to Create the Project In",
    });
    if (selected && typeof selected === 'string') {
      const name = selected.replace(/[\\/]+$/, '').split(/[\\/]/).pop() || selected;
      setCreateModalTarget({ setPath: selected, setName: name });
    }
  }

  // Browse for a folder: like the homepage, the selected folder is scanned
  // recursively and every project found under it is offered for selection
  async function handleBrowse() {
    try {
      const selected = await open({
        directory: true,
        multiple: false,
        title: "Select a Folder to Scan for Octatrack Projects",
      });
      if (selected && typeof selected === 'string') {
        try {
          const result = await invoke<ScanResult>("scan_custom_directory", { path: selected });

          const found: { name: string; path: string }[] = [];
          for (const p of result.standalone_projects) {
            if (p.has_project_file) found.push({ name: p.name, path: p.path });
          }
          for (const location of result.locations) {
            for (const set of location.sets) {
              for (const p of set.projects) {
                if (p.has_project_file) found.push({ name: p.name, path: p.path });
              }
            }
          }

          const exact = found.find(p => p.path === selected);
          if (exact) {
            // The folder itself is a project: select it directly
            setBrowsedProjects([exact]);
            setDestProject(exact.path);
            setShowProjectSelector(null);
          } else if (found.length > 0) {
            // Offer everything found in the Manual Browse section
            found.sort((a, b) => naturalCompare(a.name, b.name));
            setBrowsedProjects(found);
            setIsManualBrowseOpen(true);
          } else {
            setShowProjectSelector(null);
            setStatusMessage("No Octatrack project found in the selected folder (searched recursively).");
            setStatusType("error");
          }
        } catch (err) {
          setShowProjectSelector(null);
          setStatusMessage("Failed to scan the selected folder: " + String(err));
          setStatusType("error");
        }
      }
    } catch (error) {
      console.error("Error browsing for project:", error);
    }
  }

  // Save settings to sessionStorage when they change (per-project, session-only)
  useEffect(() => {
    saveToolsSettings(projectPath, {
      operation,
      partAssignmentMode,
      trackMode,
      modeScope,
      copyTrackMode,
      slotType,
      audioMode,
      copyAssignments,
      copyAttributes,
      selectedAttributes,
      sourceProject,
      destProject,
      sourceSampleStart: sourceSampleIndices[0],
      sourceSampleEnd: sourceSampleIndices[sourceSampleIndices.length - 1],
      destSampleStart,
      poolOption,
      otherProjectOption,
      skipReview,
      skipProjectReview,
    });
  }, [projectPath, operation, partAssignmentMode, trackMode, modeScope, copyTrackMode, slotType, audioMode, copyAssignments, copyAttributes, selectedAttributes, sourceProject, destProject, sourceSampleIndices, destSampleStart, poolOption, otherProjectOption, skipReview, skipProjectReview]);

  // Load missing samples when Fix Missing Samples operation is selected
  useEffect(() => {
    if (operation === "fix_missing_samples") {
      setLoadingMissingSamples(true);
      invoke<MissingSample[]>("list_missing_samples", { projectPath })
        .then((samples) => {
          setMissingSamples(samples);
        })
        .catch((err) => {
          console.error("Error loading missing samples:", err);
          setMissingSamples([]);
        })
        .finally(() => {
          setLoadingMissingSamples(false);
        });
    }
  }, [operation, projectPath]);

  // Slot-referenced paths with a non-compatible rating, keyed for O(1) dedup
  // against the recursive directory scan below. Cheap/synchronous - depends
  // only on the slots and project path, not on audioPoolStatus, so it never
  // forces the (IPC-based) unreferenced scan below to re-run just because the
  // pool-status check resolves from null to a real value shortly after mount.
  const referencedSlotEntries = useMemo(() => {
    const labeled: { path: string; compatibility: string; slotLabel: string }[] = [];
    const collect = (slots: CompatSlot[], prefix: string) => {
      slots.forEach((slot, i) => {
        // A missing file can't be judged incompatible - it was never inspected
        // (the backend reports "unknown" for it) and there's nothing to convert;
        // that case belongs to Fix Missing Samples, not this tool.
        if (!slot.path || !slot.file_exists || !slot.compatibility || slot.compatibility === 'compatible') return;
        const isAbsolute = slot.path.startsWith('/') || /^[A-Za-z]:/.test(slot.path);
        const resolved = normalizePath(isAbsolute ? slot.path : `${projectPath}/${slot.path}`);
        labeled.push({ path: resolved, compatibility: slot.compatibility, slotLabel: `${prefix}${i + 1}` });
      });
    };
    collect(sampleSlots.flex_slots, 'F');
    collect(sampleSlots.static_slots, 'S');

    // Dedup by resolved path, collecting every slot label that points at it -
    // a file may be referenced by more than one slot after the earlier dedup fix.
    const byPath = new Map<string, { compatibility: string; slots: string[] }>();
    for (const { path, compatibility, slotLabel } of labeled) {
      const existing = byPath.get(path);
      if (existing) existing.slots.push(slotLabel);
      else byPath.set(path, { compatibility, slots: [slotLabel] });
    }
    return Array.from(byPath.entries()).map(([path, { compatibility, slots }]) => ({ path, compatibility, slots }));
  }, [projectPath, sampleSlots]);

  // Adds the 'pool' | 'project' source tag - a pure in-memory relabeling of the
  // list above (no IPC), so recomputing it when audioPoolStatus resolves is free.
  const referencedIncompatible = useMemo<IncompatibleFile[]>(() => {
    const poolPath = audioPoolStatus?.path ? normalizePath(audioPoolStatus.path) : null;
    return referencedSlotEntries.map(({ path, compatibility, slots }) => ({
      path,
      compatibility,
      source: poolPath && path.toLowerCase().startsWith(poolPath.toLowerCase()) ? 'pool' as const : 'project' as const,
      slots,
    }));
  }, [referencedSlotEntries, audioPoolStatus]);

  // Unreferenced half: recursive directory scan + compat inspection, both real
  // IPC round trips - only re-run when the operation is (re)selected, the
  // project changes, or the set of referenced paths actually changes (not when
  // audioPoolStatus resolves, since referencedIncompatible above already reacts
  // to that on its own with no IPC cost).
  const [unreferencedIncompatible, setUnreferencedIncompatible] = useState<IncompatibleFile[]>([]);
  useEffect(() => {
    if (operation !== "fix_project_samples") return;
    let cancelled = false;
    setLoadingProjectSamples(true);
    setProjectScanProgress(0);
    (async () => {
      try {
        const allProjectPaths = (await invoke<string[]>('list_audio_files_recursive', { path: projectPath })) ?? [];
        if (cancelled) return;
        setProjectScanTotal(allProjectPaths.length);
        setProjectScanProgress(20); // directory listing is fast; inspect below owns the rest
        const referencedPaths = new Set(referencedSlotEntries.map(e => usageKey(e.path)));
        const unreferencedPaths = allProjectPaths
          .map(p => normalizePath(p))
          .filter(p => !referencedPaths.has(usageKey(p)));
        const otherAudio = unreferencedPaths
          .filter(p => audioKind(p) === 'other-audio')
          .map(p => ({ path: p, compatibility: 'unsupported_format', source: 'project' as const, slots: [] as string[] }));
        const nativePaths = unreferencedPaths.filter(p => audioKind(p) === 'native');
        // Chunked (not one giant call) so progress can advance smoothly across the
        // slowest phase of the scan.
        const INSPECT_CHUNK_SIZE = 200;
        const checks: { path: string; compatibility: string }[] = [];
        for (let i = 0; i < nativePaths.length; i += INSPECT_CHUNK_SIZE) {
          const chunk = nativePaths.slice(i, i + INSPECT_CHUNK_SIZE);
          const result = await invoke<{ path: string; compatibility: string }[]>('inspect_audio_files', { paths: chunk });
          if (cancelled) return;
          checks.push(...(result ?? []));
          setProjectScanProgress(20 + Math.round((checks.length / nativePaths.length) * 80));
        }
        if (cancelled) return;
        setProjectScanProgress(100);
        const unreferenced = (checks ?? [])
          .filter(c => c.compatibility !== 'compatible')
          .map(c => ({ path: c.path, compatibility: c.compatibility, source: 'project' as const, slots: [] as string[] }));
        setUnreferencedIncompatible([...unreferenced, ...otherAudio]);
      } catch (err) {
        console.error("Error scanning project samples:", err);
        setUnreferencedIncompatible([]);
      } finally {
        if (!cancelled) setLoadingProjectSamples(false);
      }
    })();
    return () => { cancelled = true; };
  }, [operation, projectPath, referencedSlotEntries]);

  // Purge Project Samples: pre-fetch both the "as-is" and "slots simulated
  // cleared" scans in the background whenever the operation is (re)selected
  // - always with excludeBackups: false (the maximal set), since that option
  // is applied as a client-side filter below instead of a re-scan. This
  // means toggling either "Exclude backups/ directory" or "Clear unused
  // sample slot assignments" is instant once both have resolved, instead of
  // re-hitting the backend and showing a loading spinner on every toggle.
  useEffect(() => {
    if (operation !== "purge_project_samples") return;
    let cancelled = false;
    setPurgeUnitsAsIs(null);
    setPurgeUnitsSimulated(null);
    setPurgeSlotsToClear(null);
    setPurgeScanProgress(0);
    setPurgeScanTotal(null);
    let callsDone = 0;
    const CALL_COUNT = 4;
    const markCallDone = () => {
      callsDone += 1;
      if (!cancelled) setPurgeScanProgress(Math.round((callsDone / CALL_COUNT) * 100));
    };

    // How many audio files the scan actually looked at - the "of N scanned"
    // denominator. Derived from the same recursive listing the backend scan
    // walks, not from the unused results (which only ever counts findings).
    invoke<string[]>('list_audio_files_recursive', { path: projectPath }).then((paths) => {
      if (!cancelled) setPurgeScanTotal(paths?.length ?? 0);
    }).catch((err) => {
      console.error('Error counting project audio files:', err);
      if (!cancelled) setPurgeScanTotal(0);
    }).finally(markCallDone);

    invoke<PurgeUnit[]>('scan_project_unused_files', {
      projectPath,
      excludeBackups: false,
      simulateClearedSlots: false,
    }).then((units) => {
      if (!cancelled) setPurgeUnitsAsIs(units);
    }).catch((err) => {
      console.error("Error scanning project unused files:", err);
      if (!cancelled) setPurgeUnitsAsIs([]);
    }).finally(markCallDone);

    invoke<PurgeUnit[]>('scan_project_unused_files', {
      projectPath,
      excludeBackups: false,
      simulateClearedSlots: true,
    }).then((units) => {
      if (!cancelled) setPurgeUnitsSimulated(units);
    }).catch((err) => {
      console.error("Error scanning project unused files (slots simulated cleared):", err);
      if (!cancelled) setPurgeUnitsSimulated([]);
    }).finally(markCallDone);

    invoke<ClearableSlot[]>('list_unused_slot_assignments', { projectPath }).then((slots) => {
      if (!cancelled) setPurgeSlotsToClear(slots ?? []);
    }).catch((err) => {
      console.error("Error listing unused slot assignments:", err);
      if (!cancelled) setPurgeSlotsToClear([]);
    }).finally(markCallDone);

    return () => { cancelled = true; };
  }, [operation, projectPath, purgeRescanKey]);

  const purgeUnitsRaw = clearUnusedSlots ? purgeUnitsSimulated : purgeUnitsAsIs;
  const purgeScanLoading = operation === "purge_project_samples" && purgeUnitsRaw === null;
  const applyBackupsFilter = useCallback((units: PurgeUnit[] | null) => {
    if (!units) return [];
    if (!excludeBackups) return units;
    return units.filter((u) => !isUnderBackupsDir(u.path, [projectPath]));
  }, [excludeBackups, projectPath]);
  const purgeUnits = useMemo(() => applyBackupsFilter(purgeUnitsRaw), [applyBackupsFilter, purgeUnitsRaw]);
  // Same scan with slot clearing switched off, so the status line can say how
  // many of the findings only became purgeable BECAUSE slots get cleared -
  // otherwise the count jumping when the scope changes looks arbitrary.
  const purgeUnitsWithoutSlotClearing = useMemo(
    () => applyBackupsFilter(purgeUnitsAsIs),
    [applyBackupsFilter, purgeUnitsAsIs],
  );
  // Audio-file counts, not row counts - a collapsed directory is one row but
  // may represent many unused files (see purgeAudioFileCount).
  const purgeUnusedFileCount = purgeAudioFileCount(purgeUnits);
  // Non-audio files only ever ride along inside a collapsed directory unit.
  const purgeNonAudioCount = purgeNonAudioFileCount(purgeUnits);
  // Slots holding a sample nothing triggers. These are independent of the
  // unused-FILE count: a slot can point at an Audio Pool file, which a
  // project purge never touches, so a project can have zero purgeable files
  // and still have slots to clear. Gating the status text and Execute on the
  // file count alone made that case unreachable.
  const purgeFreedBySlotClearing = clearUnusedSlots
    ? Math.max(0, purgeUnusedFileCount - purgeAudioFileCount(purgeUnitsWithoutSlotClearing))
    : 0;
  const purgeSlotList = clearUnusedSlots ? (purgeSlotsToClear ?? []) : [];
  const purgeSlotClearCount = purgeSlotList.length;
  // A files-only run must not send a plan that a slots-only run would, and
  // vice versa - the scope selector is the single source for both effects.
  const purgePlan = purgesFiles ? purgeUnits : [];
  const purgeHasWork = purgePlan.length > 0 || purgeSlotClearCount > 0;

  // Purge Project Samples: resolve the default Move-mode destination once,
  // the first time the operation is selected (never overwrites a user edit).
  useEffect(() => {
    if (operation !== "purge_project_samples" || purgeDestination) return;
    const inSet = audioPoolStatus?.exists ?? false;
    const guaranteedFallback = inSet && audioPoolStatus?.set_path ? audioPoolStatus.set_path : projectPath;
    invoke<string>('resolve_default_purge_destination', { guaranteedFallback })
      .then(setPurgeDestination)
      .catch((err) => console.error("Error resolving default purge destination:", err));
  }, [operation, audioPoolStatus, projectPath, purgeDestination]);

  const projectIncompatibleFiles = useMemo(
    () => includeUnreferenced ? [...referencedIncompatible, ...unreferencedIncompatible] : referencedIncompatible,
    [referencedIncompatible, unreferencedIncompatible, includeUnreferenced]
  );

  // Cross-project pool usage, for rows whose file lives in the Audio Pool -
  // only fetched when a pool actually exists for this project's set. Shares
  // the same per-pool-path cache as the Audio Pool page and the Sample Slots
  // sidebar (see usePoolUsage).
  const poolPathForUsage = audioPoolStatus?.exists ? audioPoolStatus.path : undefined;
  const { usageMap: poolUsageMap, usageLoading: poolUsageLoading } = usePoolUsage(poolPathForUsage);

  // This project's own per-slot usage (already computed by ProjectDetail for its
  // Sample Slot tables via compute_sample_usage), reformatted to the same
  // PoolUsageEntry shape the pool-wide map uses - both feed the same Usage
  // column/popover code in usePoolTable, tagged with this project's own name.
  const projectUsageMap = useMemo(() => {
    const out: Record<string, PoolUsageEntry[]> = {};
    if (!slotUsage) return out;
    const record = (slots: CompatSlot[], usageBySlot: SlotUsageEntry[][]) => {
      slots.forEach((slot, i) => {
        if (!slot.path) return;
        const entries = usageBySlot[i] ?? [];
        if (entries.length === 0) return;
        const isAbsolute = slot.path.startsWith('/') || /^[A-Za-z]:/.test(slot.path);
        const resolved = normalizePath(isAbsolute ? slot.path : `${projectPath}/${slot.path}`);
        const key = usageKey(resolved);
        const tagged = entries.map(e => ({ ...e, project: projectName, project_path: projectPath, slot: null }));
        out[key] = [...(out[key] ?? []), ...tagged];
      });
    };
    record(sampleSlots.flex_slots, slotUsage.flex_usage);
    record(sampleSlots.static_slots, slotUsage.static_usage);
    return out;
  }, [slotUsage, sampleSlots, projectPath, projectName]);

  const usageLoading = poolUsageLoading || !slotUsage;

  const projectFilesUsageMap = useMemo(() => {
    const merged: Record<string, PoolUsageEntry[]> = { ...projectUsageMap };
    for (const [key, entries] of Object.entries(poolUsageMap)) {
      // projectUsageMap already reports every machine/lock usage this project's
      // own slots produce (compute_sample_usage scans this project directly) -
      // drop pool-usage entries of that same kind tagged with this project to
      // avoid double-counting. "assigned" entries are pool-only (compute_sample_usage
      // never emits them - see projectUsageMap above), so this project's own
      // "assigned" entries are the only place they come from and must be kept.
      const otherProjectsEntries = entries.filter(e => e.project !== projectName || e.kind === 'assigned');
      merged[key] = [...(merged[key] ?? []), ...otherProjectsEntries];
    }
    return merged;
  }, [projectUsageMap, poolUsageMap, projectName]);

  // Collect all available projects from context
  const availableProjects: ProjectOption[] = [];

  // Add current project first
  availableProjects.push({ name: projectName + " (Current)", path: projectPath });

  // Add projects from locations (Sets)
  locations.forEach((location) => {
    location.sets.forEach((set) => {
      set.projects.forEach((project) => {
        if (project.path !== projectPath && project.has_project_file) {
          availableProjects.push({ name: `${project.name} (${set.name})`, path: project.path });
        }
      });
    });
  });

  // Add standalone projects
  standaloneProjects.forEach((project) => {
    if (project.path !== projectPath && project.has_project_file) {
      availableProjects.push({ name: project.name, path: project.path });
    }
  });

  // Helper to get display info for selected destination project
  function getProjectInfo(path: string): { name: string; setName?: string; isCurrentProject: boolean } {
    if (path === projectPath) {
      return { name: projectName, isCurrentProject: true };
    }
    // Check in locations
    for (const location of locations) {
      for (const set of location.sets) {
        const project = set.projects.find(p => p.path === path);
        if (project) {
          return { name: project.name, setName: set.name, isCurrentProject: false };
        }
      }
    }
    // Check in standalone projects
    const standalone = standaloneProjects.find(p => p.path === path);
    if (standalone) {
      return { name: standalone.name, isCurrentProject: false };
    }
    // Check in manually browsed projects
    const browsed = browsedProjects.find(p => p.path === path);
    if (browsed) {
      return { name: browsed.name, isCurrentProject: false };
    }
    // Nothing scanned knows this path - e.g. a project just created in a folder
    // outside every known Set. Its own directory name still names it.
    const leaf = path.replace(/[\\/]+$/, '').split(/[\\/]/).pop();
    return { name: leaf || "Unknown", isCurrentProject: false };
  }

  const destProjectInfo = getProjectInfo(destProject);
  const sourceProjectInfo = getProjectInfo(sourceProject);

  // Bank names and which banks exist come from the parent for the project being
  // viewed; any other source project has to be read on demand.
  const isForeignSource = sourceProject !== projectPath;
  const [foreignSource, setForeignSource] = useState<{ banks: Bank[]; loaded: Set<number> } | null>(null);
  const [foreignSourceError, setForeignSourceError] = useState<string | null>(null);
  const [foreignSourceLoading, setForeignSourceLoading] = useState<boolean>(false);

  useEffect(() => {
    if (!isForeignSource) {
      setForeignSource(null);
      setForeignSourceError(null);
      setForeignSourceLoading(false);
      return;
    }
    let cancelled = false;
    setForeignSourceLoading(true);
    setForeignSourceError(null);
    Promise.all([
      invoke<Bank[]>("load_project_banks", { path: sourceProject }),
      invoke<number[]>("get_existing_banks", { path: sourceProject }),
    ]).then(([loadedBanks, existing]) => {
      if (cancelled) return;
      setForeignSource({ banks: loadedBanks, loaded: new Set(existing) });
    }).catch((err) => {
      if (cancelled) return;
      setForeignSource(null);
      setForeignSourceError(String(err));
    }).finally(() => {
      if (!cancelled) setForeignSourceLoading(false);
    });
    return () => { cancelled = true; };
  }, [sourceProject, isForeignSource]);

  const sourceBanks = isForeignSource ? (foreignSource?.banks ?? []) : banks;
  const sourceLoadedBankIndices = isForeignSource ? (foreignSource?.loaded ?? new Set<number>()) : loadedBankIndices;

  // A bank selected in one project may not exist in the next one. Only applied
  // once a foreign project has been read: the parent fills loadedBankIndices in
  // stages, so clamping against a partial local set would clear the default.
  useEffect(() => {
    if (!foreignSource) return;
    const loaded = foreignSource.loaded;
    setSourceBankSelection((prev) => {
      const selection = prev.selection.filter((i) => loaded.has(i));
      return sameIndices(selection, prev.selection)
        ? prev
        : { selection, anchor: selection.length > 0 ? selection[0] : null };
    });
    setSourceBankIndex((prev) => (prev >= 0 && !loaded.has(prev) ? -1 : prev));
  }, [foreignSource]);

  // "All" means every bank the source project actually has, never a blind 0-15.
  const selectableSourceBanks = useMemo(
    () => Array.from({ length: 16 }, (_, i) => i).filter((i) => sourceLoadedBankIndices.has(i)),
    [sourceLoadedBankIndices]
  );
  const sourceAllBanksSelected =
    selectableSourceBanks.length > 0 && sourceBankIndices.length === selectableSourceBanks.length;

  const selectSourceBank = useCallback((idx: number, e: React.MouseEvent) => {
    setSourceBankSelection((prev) => applyItemClick(prev, idx, clickModifiers(e), (i) => sourceLoadedBankIndices.has(i)));
  }, [sourceLoadedBankIndices]);
  const selectSourcePattern = useCallback((idx: number, e: React.MouseEvent) => {
    setSourcePatternSelection((prev) => applyItemClick(prev, idx, clickModifiers(e)));
  }, []);

  // With several source items selected the copy is pairwise, so the destination
  // has to hold exactly as many items: clicking one starts a run of that length.
  const destPairLocked = operation === "copy_bank" && sourceBankIndices.length > 1;
  const destPatternsSynced = sourcePatternIndices.length === 16;
  const destPatternPairLocked = sourcePatternIndices.length > 1 && !destPatternsSynced;

  const selectDestBank = useCallback((idx: number) => {
    if (sourceBankIndices.length > 1) {
      setDestBankIndices(destRangeFrom(idx, sourceBankIndices.length, 16));
    } else {
      setDestBankIndices((prev) => prev.includes(idx)
        ? prev.filter(i => i !== idx)
        : [...prev, idx].sort((a, b) => a - b));
    }
  }, [sourceBankIndices.length]);

  const selectDestPattern = useCallback((idx: number) => {
    if (sourcePatternIndices.length === 16) return; // synced with the source
    if (sourcePatternIndices.length > 1) {
      setDestPatternIndices(destRangeFrom(idx, sourcePatternIndices.length, 16));
    } else {
      setDestPatternIndices((prev) => prev.includes(idx)
        ? prev.filter(i => i !== idx)
        : [...prev, idx].sort((a, b) => a - b));
    }
  }, [sourcePatternIndices.length]);

  // Keep the destination the right length as the source selection grows or
  // shrinks, anchored where the user last put it.
  const sourceBankCount = sourceBankIndices.length;
  useEffect(() => {
    if (sourceBankCount <= 1) return;
    setDestBankIndices((prev) => {
      const next = destRangeFrom(prev.length > 0 ? prev[0] : 0, sourceBankCount, 16);
      return sameIndices(prev, next) ? prev : next;
    });
  }, [sourceBankCount]);

  const sourcePatternCount = sourcePatternIndices.length;
  useEffect(() => {
    if (sourcePatternCount <= 1) return;
    setDestPatternIndices((prev) => {
      const next = destRangeFrom(prev.length > 0 ? prev[0] : 0, sourcePatternCount, 16);
      return sameIndices(prev, next) ? prev : next;
    });
  }, [sourcePatternCount]);

  // Check audio pool status when destination project changes
  useEffect(() => {
    async function checkAudioPool() {
      if (destProject && (operation === "copy_sample_slots" || operation === "fix_missing_samples" || operation === "copy_bank" || operation === "purge_project_samples")) {
        try {
          // Mirror / Move to Pool are about the Set the copy runs between, which is
          // the source's, not necessarily the project being viewed. Fix and Purge
          // still work on the current project's own pool.
          const poolProject = (operation === "copy_sample_slots" || operation === "copy_bank") ? sourceProject : projectPath;
          const status = await invoke<AudioPoolStatus>("get_audio_pool_status", { projectPath: poolProject });
          setAudioPoolStatus(status);

          let sameSet: boolean;
          if (destProject !== sourceProject) {
            sameSet = await invoke<boolean>("check_projects_in_same_set", {
              project1: sourceProject,
              project2: destProject,
            });
          } else {
            sameSet = true;
          }
          setSameSetStatus(sameSet);

          // Fall back to "copy" if mirror or move_to_pool are no longer valid (not same Set)
          if (!sameSet && (audioMode === "move_to_pool" || audioMode === "mirror")) {
            setAudioMode("copy");
          }
          if (!sameSet && (bankAudioMode === "move_to_pool" || bankAudioMode === "mirror")) {
            setBankAudioMode("copy");
          }
        } catch (err) {
          console.error("Error checking audio pool:", err);
          setAudioPoolStatus(null);
          setSameSetStatus(false);
          if (audioMode === "move_to_pool" || audioMode === "mirror") {
            setAudioMode("copy");
          }
          if (bankAudioMode === "move_to_pool" || bankAudioMode === "mirror") {
            setBankAudioMode("copy");
          }
        }
      }
    }
    checkAudioPool();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [destProject, sourceProject, projectPath, operation]);

  // Check for missing source audio files when audio mode requires files
  useEffect(() => {
    if (operation !== "copy_sample_slots" || !copyAssignments) {
      setMissingSourceFiles(0);
      return;
    }
    let cancelled = false;
    invoke<number>("check_missing_source_files", {
      projectPath: sourceProject,
      slotType,
      sourceIndices: sourceSampleIndices.map(i => i + 1),
    }).then(count => {
      if (!cancelled) setMissingSourceFiles(count);
    }).catch(() => {
      if (!cancelled) setMissingSourceFiles(0);
    });
    return () => { cancelled = true; };
  }, [operation, audioMode, copyAssignments, slotType, sourceSampleIndices, sourceProject]);

  // Derive destination sample indices from destSampleStart and source count
  const destSampleIndices = useMemo(() => {
    const count = sourceSampleIndices.length;
    return Array.from({ length: count }, (_, i) => Math.min(127, destSampleStart + i));
  }, [destSampleStart, sourceSampleIndices.length]);

  // Auto-sync destination tracks when source "All Audio" or "All MIDI" is selected
  useEffect(() => {
    const isAllAudio = sourceTrackIndices.length === 8 && sourceTrackIndices.every(i => i < 8);
    const isAllMidi = sourceTrackIndices.length === 8 && sourceTrackIndices.every(i => i >= 8);
    if (isAllAudio) {
      setDestTrackIndices([0, 1, 2, 3, 4, 5, 6, 7]);
    } else if (isAllMidi) {
      setDestTrackIndices([8, 9, 10, 11, 12, 13, 14, 15]);
    }
  }, [sourceTrackIndices]);

  // Validate bank sample slots when Copy Samples is enabled
  useEffect(() => {
    if (operation === "copy_bank" && copySamples && destProject && sourceBankIndices.length > 0) {
      invoke<{
        static_needed: number;
        flex_needed: number;
        static_available: number;
        flex_available: number;
        static_dedup: number;
        flex_dedup: number;
        missing_files: number;
        flex_ram_free_mb: number;
        flex_ram_new_mb: number;
        flex_ram_free_after_copy_mb: number;
        flex_memory_warning: string | null;
        is_valid: boolean;
        error_message: string | null;
      }>("validate_bank_sample_slots", {
        sourceProject,
        sourceBankIndices,
        destProject,
        sampleScope,
        slotPlacement,
      }).then(setSlotValidation).catch(() => setSlotValidation(null));
    } else {
      setSlotValidation(null);
    }
    // sourceBankIndices is derived from the selection state; keying the effect on
    // its join keeps a new array of the same banks from re-running the check.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [operation, copySamples, sampleScope, slotPlacement, sourceBankIndices.join(","), destProject, projectPath]);

  // Helper to get operation details for display
  function getExecutingDetails(): string {
    switch (operation) {
      case "copy_bank":
        return sourceBankIndices.length > 1
          ? `Copying ${sourceBankIndices.length} banks to ${destBankIndices.length} bank${destBankIndices.length > 1 ? 's' : ''}...`
          : `Copying Bank ${String.fromCharCode(65 + (sourceBankIndices[0] ?? 0))} to ${destBankIndices.length} bank${destBankIndices.length > 1 ? 's' : ''}...`;
      case "copy_parts":
        return sourcePartIndices.length === 4
          ? "Copying all parts..."
          : `Copying part to ${destPartIndices.length} destination${destPartIndices.length > 1 ? 's' : ''}...`;
      case "copy_scenes":
        return `Copying ${sourceSceneIndices.length} scene${sourceSceneIndices.length > 1 ? 's' : ''} to ${sceneDestPartIndices.length} part${sceneDestPartIndices.length > 1 ? 's' : ''}...`;
      case "copy_patterns":
        return `Copying ${sourcePatternIndices.length} pattern${sourcePatternIndices.length > 1 ? 's' : ''} to ${destPatternBankIndices.length} bank${destPatternBankIndices.length > 1 ? 's' : ''}...`;
      case "copy_tracks":
        return `Copying ${sourceTrackIndices.length} track${sourceTrackIndices.length > 1 ? 's' : ''} to ${destTrackBankIndices.length} bank${destTrackBankIndices.length > 1 ? 's' : ''}...`;
      case "copy_sample_slots": {
        const slotCount = sourceSampleIndices.length;
        const parts = [];
        if (copyAssignments) parts.push("assignments");
        if (copyAttributes) parts.push("attributes");
        const audioInfo = copyAssignments && audioMode === "copy" ? " + audio files" : copyAssignments && audioMode === "move_to_pool" ? " + moving to pool" : "";
        return `Copying ${slotCount} sample slot${slotCount > 1 ? 's' : ''} (${parts.join(" + ")})${audioInfo}...`;
      }
      default:
        return "Processing...";
    }
  }

  // Determine which files need backing up before an operation
  async function getBackupFiles(): Promise<{ project: string; files: string[]; label: string }[]> {
    const bankFile = (idx: number) => `bank${String(idx + 1).padStart(2, '0')}.work`;
    switch (operation) {
      case "copy_bank": {
        const files = destBankIndices.map(bankFile);
        if (copySamples) {
          files.push("project.work", "markers.work");
        }
        const backups = [{
          project: destProject,
          files,
          label: "copy_bank",
        }];
        // Back up source project files when Move to Pool (source gets modified)
        if (copySamples && bankAudioMode === "move_to_pool") {
          backups.push({
            project: sourceProject,
            files: ["project.work"],
            label: "copy_bank_source",
          });
        }
        return backups;
      }
      case "copy_parts":
        return [{
          project: destProject,
          files: destPartBankIndices.map(bankFile),
          label: "copy_parts",
        }];
      case "copy_scenes":
        return [{
          project: destProject,
          files: sceneDestBankIndices.map(bankFile),
          label: "copy_scenes",
        }];
      case "copy_patterns":
        return [{
          project: destProject,
          files: destPatternBankIndices.map(bankFile),
          label: "copy_patterns",
        }];
      case "copy_tracks":
        return [{
          project: destProject,
          files: destTrackBankIndices.map(bankFile),
          label: "copy_tracks",
        }];
      case "copy_sample_slots": {
        const backups: { project: string; files: string[]; label: string }[] = [];
        const sourceIndices1 = sourceSampleIndices.map(i => i + 1);

        // Back up destination project files
        const destFiles = ["project.work", "markers.work"];
        if (copyAssignments && audioMode === "copy") {
          try {
            const audioPaths = await invoke<string[]>("get_slot_audio_paths", {
              projectPath: sourceProject, slotType, sourceIndices: sourceIndices1, flatten: true,
            });
            destFiles.push(...audioPaths);
          } catch { /* ignore */ }
        }
        backups.push({ project: destProject, files: destFiles, label: "copy_sample_slots" });

        // Back up source project files when Move to Pool (audio files get deleted, project.work gets updated)
        if (copyAssignments && audioMode === "move_to_pool") {
          try {
            const sourceAudioPaths = await invoke<string[]>("get_slot_audio_paths", {
              projectPath: sourceProject, slotType, sourceIndices: sourceIndices1, flatten: false,
            });
            const sourceFiles = ["project.work", ...sourceAudioPaths];
            backups.push({ project: sourceProject, files: sourceFiles, label: "move_to_pool_source" });
          } catch { /* ignore */ }
        }

        return backups;
      }
      default:
        return [];
    }
  }

  // Execute operation
  async function executeOperation() {
    setIsExecuting(true);
    setShowProgress(true);
    setExecutingDetails(getExecutingDetails());
    setStatusMessage("");
    setStatusType("");

    try {
      // Back up files before modifying them
      const backups = await getBackupFiles();
      for (const backup of backups) {
        if (backup.files.length > 0) {
          await invoke("backup_project_files", {
            projectPath: backup.project,
            files: backup.files,
            label: backup.label,
          });
        }
      }

      switch (operation) {
        case "copy_bank": {
          type CopyBankResult = {
            slots_copied_static: number;
            slots_copied_flex: number;
            slots_deduplicated: number;
            shared_files_kept: number;
            remap_log: string[];
          };
          const bankOptions = {
            copySamples: copySamples || undefined,
            sampleScope: copySamples ? sampleScope : undefined,
            audioMode: copySamples ? bankAudioMode : undefined,
            slotPlacement: copySamples ? slotPlacement : undefined,
            copyAttributes: copySamples ? true : undefined,
            attributeSelection: copySamples ? [...ALL_ATTRIBUTES] : undefined,
          };

          // One source bank fans out to every destination in a single call; several
          // source banks pair up with the destination run one for one. Inside a
          // single project an overlapping run has to be ordered so no bank is
          // overwritten before the pair that reads it has run.
          const results: CopyBankResult[] = [];
          if (sourceBankIndices.length > 1) {
            const pairs = pairSourcesWithDests(sourceBankIndices, destBankIndices);
            const ordered = destProject === sourceProject ? orderCopyPairs(pairs) : pairs;
            for (const pair of ordered) {
              results.push(await invoke<CopyBankResult>("copy_bank", {
                sourceProject,
                sourceBankIndex: pair.src,
                destProject,
                destBankIndices: [pair.dst],
                ...bankOptions,
              }));
            }
          } else {
            results.push(await invoke<CopyBankResult>("copy_bank", {
              sourceProject,
              sourceBankIndex: sourceBankIndices[0],
              destProject,
              destBankIndices,
              ...bankOptions,
            }));
          }

          const copiedStatic = results.reduce((n, r) => n + r.slots_copied_static, 0);
          const copiedFlex = results.reduce((n, r) => n + r.slots_copied_flex, 0);
          const deduplicated = results.reduce((n, r) => n + r.slots_deduplicated, 0);
          const what = sourceBankIndices.length > 1
            ? `${sourceBankIndices.length} banks`
            : `Bank ${String.fromCharCode(65 + sourceBankIndices[0])}`;
          const target = `${destBankIndices.length} bank${destBankIndices.length > 1 ? 's' : ''}`;
          if (copySamples && (copiedStatic > 0 || copiedFlex > 0)) {
            const parts = [];
            if (copiedStatic > 0) parts.push(`${copiedStatic} Static`);
            if (copiedFlex > 0) parts.push(`${copiedFlex} Flex`);
            const dedup = deduplicated > 0 ? ` (${deduplicated} already in destination and reused)` : '';
            setStatusMessage(`${what} copied to ${target} with ${parts.join(' + ')} sample slots${dedup}`);
          } else {
            setStatusMessage(`${what} copied to ${target} successfully`);
          }
          if (destProject === projectPath) {
            if (onBankUpdated) destBankIndices.forEach(idx => onBankUpdated(idx));
            if (onProjectRefresh) onProjectRefresh();
          }
          break;
        }

        case "copy_parts":
          for (const bankIdx of destPartBankIndices) {
            await invoke("copy_parts", {
              sourceProject,
              sourceBankIndex,
              sourcePartIndices,
              destProject,
              destBankIndex: bankIdx,
              destPartIndices,
            });
          }
          setStatusMessage(sourcePartIndices.length === 4
            ? `All parts copied to ${destPartBankIndices.length} bank${destPartBankIndices.length > 1 ? 's' : ''} successfully`
            : `Part copied to ${destPartIndices.length} part${destPartIndices.length > 1 ? 's' : ''} in ${destPartBankIndices.length} bank${destPartBankIndices.length > 1 ? 's' : ''} successfully`);
          if (destProject === projectPath) {
            if (onBankUpdated) destPartBankIndices.forEach(idx => onBankUpdated(idx));
            if (onProjectRefresh) onProjectRefresh();
          }
          break;

        case "copy_scenes": {
          /*
           * A bank that is both read and written goes last, so the scenes being
           * copied are still the originals when the other banks read them.
           */
          const sceneBanksOrdered = destProject === sourceProject
            && sceneDestBankIndices.includes(sourceBankIndex)
            ? [...sceneDestBankIndices.filter(i => i !== sourceBankIndex), sourceBankIndex]
            : sceneDestBankIndices;
          /*
           * All four source Parts pair with the four they came from; one source Part
           * goes into every destination Part that was picked.
           */
          const scenePartPairs: [number, number[]][] = sceneSourceAllParts
            ? [[0, [0]], [1, [1]], [2, [2]], [3, [3]]]
            : [[sceneSourcePartIndex, sceneDestPartIndices]];
          for (const bankIdx of sceneBanksOrdered) {
            for (const [fromPart, intoParts] of scenePartPairs) {
              await invoke("copy_scenes", {
                sourceProject,
                sourceBankIndex,
                sourcePartIndex: fromPart,
                sourceSceneIndices,
                destProject,
                destBankIndex: bankIdx,
                destPartIndices: intoParts,
                destSceneIndices,
              });
            }
          }
          const scenes = sourceSceneIndices.length;
          setStatusMessage(
            `${scenes} scene${scenes > 1 ? 's' : ''} copied to `
            + `${sceneDestPartIndices.length} part${sceneDestPartIndices.length > 1 ? 's' : ''} `
            + `in ${sceneBanksOrdered.length} bank${sceneBanksOrdered.length > 1 ? 's' : ''}`,
          );
          break;
        }
        case "copy_patterns": {
          // Process self-copy (source bank == dest bank, same project) last to avoid
          // source data being overwritten before other banks read it.
          const patternBanksOrdered = destProject === sourceProject && destPatternBankIndices.includes(sourceBankIndex)
            ? [...destPatternBankIndices.filter(i => i !== sourceBankIndex), sourceBankIndex]
            : destPatternBankIndices;
          for (const bankIdx of patternBanksOrdered) {
            await invoke("copy_patterns", {
              sourceProject,
              sourceBankIndex,
              sourcePatternIndices,
              destProject,
              destBankIndex: bankIdx,
              destPatternIndices,
              partAssignmentMode,
              destPart: partAssignmentMode === "select_specific" ? destPart : null,
              trackMode,
              trackIndices: trackMode === "specific" ? patternsTrackIndices : null,
              modeScope: trackMode === "all" ? modeScope : null,
            });
          }
          if (sourcePatternIndices.length === 1) {
            if (destPatternBankIndices.length > 1) {
              setStatusMessage(`Pattern copied to ${destPatternBankIndices.length} banks successfully`);
            } else if (destPatternIndices.length > 1) {
              setStatusMessage(`Pattern copied to ${destPatternIndices.length} destination patterns successfully`);
            } else {
              setStatusMessage("Pattern copied successfully");
            }
          } else {
            setStatusMessage(`${sourcePatternIndices.length} patterns copied to ${destPatternBankIndices.length} bank${destPatternBankIndices.length > 1 ? 's' : ''} successfully`);
          }
          if (destProject === projectPath) {
            if (onBankUpdated) destPatternBankIndices.forEach(idx => onBankUpdated(idx));
            if (onProjectRefresh) onProjectRefresh();
          }
          break;
        }

        case "copy_tracks": {
          // Process self-copy last to avoid source data being overwritten mid-loop.
          const trackBanksOrdered = destProject === sourceProject && destTrackBankIndices.includes(sourceBankIndex)
            ? [...destTrackBankIndices.filter(i => i !== sourceBankIndex), sourceBankIndex]
            : destTrackBankIndices;
          for (const bankIdx of trackBanksOrdered) {
            await invoke("copy_tracks", {
              sourceProject,
              sourceBankIndex,
              sourcePartIndex: sourcePartIndex === -1 ? null : sourcePartIndex, // null = all parts
              sourceTrackIndices,
              destProject,
              destBankIndex: bankIdx,
              destPartIndices: sourcePartIndex === -1 ? null : destTrackPartIndices, // null = all parts (synced with source)
              destTrackIndices,
              mode: copyTrackMode,
              sourcePatternIndex: (copyTrackMode !== "part_params" && copyTrackSourcePatternIndex !== -1) ? copyTrackSourcePatternIndex : null,
              destPatternIndices: (copyTrackMode !== "part_params" && copyTrackDestPatternIndices.length > 0) ? copyTrackDestPatternIndices : null,
            });
          }
          setStatusMessage(sourceTrackIndices.length === 1
            ? `Track copied to ${destTrackBankIndices.length} bank${destTrackBankIndices.length > 1 ? 's' : ''} successfully`
            : `${sourceTrackIndices.length} tracks copied to ${destTrackBankIndices.length} bank${destTrackBankIndices.length > 1 ? 's' : ''} successfully`);
          if (destProject === projectPath) {
            if (onBankUpdated) destTrackBankIndices.forEach(idx => onBankUpdated(idx));
            if (onProjectRefresh) onProjectRefresh();
          }
          break;
        }

        case "copy_sample_slots":
          // Convert 0-based indices to 1-based for backend
          const slotsResult = await invoke<{ shared_files_kept: number }>("copy_sample_slots", {
            sourceProject,
            destProject,
            slotType,
            sourceIndices: sourceSampleIndices.map(i => i + 1),
            destIndices: destSampleIndices.map(i => i + 1),
            copyAssignments,
            audioMode: copyAssignments ? audioMode : "copy",
            copyAttributes,
            attributeSelection: copyAttributes ? selectedAttributes : [],
          });
          {
            const count = sourceSampleIndices.length;
            const slotWord = count === 1 ? "slot" : "slots";
            const what = copyAssignments && copyAttributes
              ? "assignments and attributes"
              : copyAssignments
                ? "assignments"
                : "attributes";
            let msg = `${count} sample ${slotWord} ${what} copied successfully`;
            if (slotsResult.shared_files_kept > 0) {
              msg += ` (${slotsResult.shared_files_kept} source file${slotsResult.shared_files_kept > 1 ? 's' : ''} kept: also referenced by ${slotType === 'static' ? 'Flex' : 'Static'} slots)`;
            }
            setStatusMessage(msg);
          }
          if (onProjectRefresh && (destProject === projectPath || audioMode === "move_to_pool")) {
            onProjectRefresh();
          }
          break;
      }
      setStatusType("success");
    } catch (err) {
      setStatusMessage(String(err));
      setStatusType("error");
    } finally {
      setIsExecuting(false);
      setTimeout(() => {
        setShowProgress(false);
        setExecutingDetails("");
      }, 300);
    }
  }

  function selectAllIndices(max: number, setIndices: (arr: number[]) => void) {
    setIndices(Array.from({ length: max }, (_, i) => i));
  }

  return (
    <div className="tools-panel">
      {/* Operation Selector */}
      <div className="tools-section">
        <label className="tools-label" htmlFor="tools-operation-select">Operation</label>
        <select
          id="tools-operation-select"
          className="tools-select"
          value={operation}
          onChange={(e) => setOperation(e.target.value as OperationType)}
        >
          <option value="copy_bank">Copy Banks</option>
          <option value="copy_parts">Copy Parts</option>
          <option value="copy_scenes">Copy Scenes</option>
          <option value="copy_patterns">Copy Patterns</option>
          <option value="copy_tracks">Copy Tracks</option>
          <option value="copy_sample_slots">Copy Sample Slots</option>
          <option value="clear_project">Clear Project</option>
          <option value="export_import">Export / Import</option>
          <option value="fix_missing_samples">Fix Missing Samples</option>
          <option value="fix_project_samples">Fix Incompatible Samples</option>
          <option value="purge_project_samples">Purge Project Samples</option>
        </select>
      </div>

      {operation === "clear_project" && (
        <ClearProjectPanel
          projectPath={projectPath}
          banks={banks}
          loadedBankIndices={loadedBankIndices}
          onBankUpdated={onBankUpdated}
          onProjectRefresh={onProjectRefresh}
        />
      )}

      {operation === "export_import" && (
        <ExportImportPanel
          projectPath={projectPath}
          banks={banks}
          loadedBankIndices={loadedBankIndices}
          onBankUpdated={onBankUpdated}
          onProjectRefresh={onProjectRefresh}
          onPathContextMenu={openPathMenu}
        />
      )}

      {operation !== "fix_missing_samples" && operation !== "fix_project_samples" && operation !== "purge_project_samples" && operation !== "clear_project" && operation !== "export_import" && (
      <div className="tools-panels">
        {/* Source Panel */}
        <div className="tools-source-panel">
          <h3>Source</h3>

          {/* Project selector - reads from any project, defaults to this one */}
          <div className="tools-field">
            <label>Project</label>
            <button
              type="button"
              className="tools-project-selector-btn"
              onClick={() => setShowProjectSelector("source")}
              onContextMenu={openPathMenu(sourceProject, true)}
              title={sourceProject}
            >
              <span className="tools-project-selector-name">
                {sourceProjectInfo.name}
                {sourceProjectInfo.isCurrentProject && <span className="tools-project-selector-current">Current</span>}
              </span>
              {sourceProjectInfo.setName && (
                <span className="tools-project-selector-set">{sourceProjectInfo.setName}</span>
              )}
              <i className="fas fa-folder-open"></i>
            </button>
            {isForeignSource && foreignSourceLoading && (
              <div className="tools-hint">Loading banks from {sourceProjectInfo.name}...</div>
            )}
            {isForeignSource && foreignSourceError && (
              <div className="tools-hint tools-hint-error">Could not read {sourceProjectInfo.name}: {foreignSourceError}</div>
            )}
          </div>

          {/* Bank selector for copy_bank - multi-select (shift = range, ctrl = pick) */}
          {operation === "copy_bank" && (
            <div className="tools-field">
              <label>Bank</label>
              <div className="tools-multi-select banks-stacked">
                {[[0, 1, 2, 3, 4, 5, 6, 7], [8, 9, 10, 11, 12, 13, 14, 15]].map((row, rowIdx) => (
                  <div className="tools-track-row-buttons" key={rowIdx}>
                    {row.map((idx) => (
                      <button
                        key={idx}
                        type="button"
                        className={`tools-multi-btn bank-btn ${sourceBankIndices.includes(idx) ? "selected" : ""} ${!sourceLoadedBankIndices.has(idx) ? "disabled" : ""}`}
                        onClick={(e) => selectSourceBank(idx, e)}
                        disabled={!sourceLoadedBankIndices.has(idx)}
                        title={sourceLoadedBankIndices.has(idx) ? `${sourceBanks[idx] ? formatBankName(sourceBanks[idx].name, idx) : `Bank ${String.fromCharCode(65 + idx)}`}${MULTI_SELECT_HINT}` : "Bank not loaded"}
                      >
                        {String.fromCharCode(65 + idx)}
                      </button>
                    ))}
                  </div>
                ))}
                <div className="tools-select-actions">
                  <button
                    type="button"
                    className="tools-multi-btn bank-btn tools-select-all"
                    onClick={() => setSourceBankSelection({ selection: [], anchor: null })}
                    title="Deselect all banks"
                  >
                    None
                  </button>
                  <button
                    type="button"
                    className={`tools-multi-btn bank-btn tools-select-all ${sourceAllBanksSelected ? "selected" : ""}`}
                    onClick={() => setSourceBankSelection(sourceAllBanksSelected
                      ? { selection: [], anchor: null }
                      : { selection: selectableSourceBanks, anchor: selectableSourceBanks[0] ?? null })}
                    title="Select all banks"
                  >
                    All
                  </button>
                </div>
              </div>
              {sourceBankIndices.length > 1 && (
                <div className="tools-hint">
                  {sourceBankIndices.length} banks - destination locked to {sourceBankIndices.length} consecutive banks
                </div>
              )}
            </div>
          )}

          {/* Copy Scenes reads out of one Part of one bank */}
          {operation === "copy_scenes" && (
            <>
            <div className="tools-field">
              <label>Bank</label>
              <div className="tools-multi-select banks-stacked">
                {[[0, 1, 2, 3, 4, 5, 6, 7], [8, 9, 10, 11, 12, 13, 14, 15]].map((row, rowIdx) => (
                  <div className="tools-track-row-buttons" key={rowIdx}>
                    {row.map((idx) => (
                      <button
                        key={idx}
                        type="button"
                        className={`tools-multi-btn bank-btn ${sourceBankIndex === idx ? "selected" : ""} ${!sourceLoadedBankIndices.has(idx) ? "disabled" : ""}`}
                        onClick={() => sourceLoadedBankIndices.has(idx) && setSourceBankIndex(sourceBankIndex === idx ? -1 : idx)}
                        disabled={!sourceLoadedBankIndices.has(idx)}
                        title={sourceLoadedBankIndices.has(idx)
                          ? (sourceBanks[idx] ? formatBankName(sourceBanks[idx].name, idx) : `Bank ${String.fromCharCode(65 + idx)}`)
                          : "Bank not loaded"}
                      >
                        {String.fromCharCode(65 + idx)}
                      </button>
                    ))}
                  </div>
                ))}
              </div>
            </div>

            <div className="tools-field">
              <label>Part</label>
              {/* The cross the device draws, as everywhere else a Part is picked */}
              <div className="tools-part-cross">
                <div className="tools-part-cross-row">
                  <button
                    type="button"
                    className={`tools-toggle-btn part-btn ${sceneSourcePartIndex === 0 || sceneSourceAllParts ? "selected" : ""}`}
                    onClick={() => setSceneSourcePartIndex(0)}
                    title="Read the scenes of Part 1"
                  >
                    1
                  </button>
                </div>
                <div className="tools-part-cross-row">
                  <button
                    type="button"
                    className={`tools-toggle-btn part-btn ${sceneSourcePartIndex === 3 || sceneSourceAllParts ? "selected" : ""}`}
                    onClick={() => setSceneSourcePartIndex(3)}
                    title="Read the scenes of Part 4"
                  >
                    4
                  </button>
                  <button
                    type="button"
                    className={`tools-toggle-btn part-btn part-all ${sceneSourceAllParts ? "selected" : ""}`}
                    onClick={() => {
                      setSceneSourcePartIndex(sceneSourceAllParts ? 0 : -1);
                      if (!sceneSourceAllParts) setSceneDestPartIndices([0, 1, 2, 3]);
                    }}
                    title="Read the scenes of all four Parts, each into the Part it came from"
                  >
                    All
                  </button>
                  <button
                    type="button"
                    className={`tools-toggle-btn part-btn ${sceneSourcePartIndex === 1 || sceneSourceAllParts ? "selected" : ""}`}
                    onClick={() => setSceneSourcePartIndex(1)}
                    title="Read the scenes of Part 2"
                  >
                    2
                  </button>
                </div>
                <div className="tools-part-cross-row">
                  <button
                    type="button"
                    className={`tools-toggle-btn part-btn ${sceneSourcePartIndex === 2 || sceneSourceAllParts ? "selected" : ""}`}
                    onClick={() => setSceneSourcePartIndex(2)}
                    title="Read the scenes of Part 3"
                  >
                    3
                  </button>
                </div>
              </div>
            </div>

            <div className="tools-field">
              <label>Scenes</label>
              <div className="tools-multi-select banks-stacked">
                {[[0, 1, 2, 3, 4, 5, 6, 7], [8, 9, 10, 11, 12, 13, 14, 15]].map((row, rowIdx) => (
                  <div className="tools-track-row-buttons" key={rowIdx}>
                    {row.map((idx) => (
                      <button
                        key={idx}
                        type="button"
                        className={`tools-multi-btn pattern-btn ${sourceSceneIndices.includes(idx) ? "selected" : ""}`}
                        onClick={(e) => selectSourceScene(idx, e)}
                        title={`Scene ${idx + 1}${MULTI_SELECT_HINT}`}
                      >
                        {idx + 1}
                      </button>
                    ))}
                  </div>
                ))}
                <div className="tools-select-actions">
                  <button
                    type="button"
                    className="tools-multi-btn pattern-btn tools-select-all"
                    onClick={() => setSourceSceneSelection({ selection: [], anchor: null })}
                    title="Deselect all scenes"
                  >
                    None
                  </button>
                  <button
                    type="button"
                    className={`tools-multi-btn pattern-btn tools-select-all ${sourceSceneIndices.length === 16 ? "selected" : ""}`}
                    onClick={() => setSourceSceneSelection(sourceSceneIndices.length === 16
                      ? { selection: [], anchor: null }
                      : { selection: Array.from({ length: 16 }, (_, i) => i), anchor: 0 })}
                    title="Select all scenes"
                  >
                    All
                  </button>
                </div>
              </div>
            </div>
            </>
          )}

          {/* Bank selector for copy_parts */}
          {operation === "copy_parts" && (
            <div className="tools-field">
              <label>Bank</label>
              <div className="tools-multi-select banks-stacked">
                <div className="tools-track-row-buttons">
                  {[0, 1, 2, 3, 4, 5, 6, 7].map((idx) => (
                    <button
                      key={idx}
                      type="button"
                      className={`tools-multi-btn bank-btn ${sourceBankIndex === idx ? "selected" : ""} ${!sourceLoadedBankIndices.has(idx) ? "disabled" : ""}`}
                      onClick={() => sourceLoadedBankIndices.has(idx) && setSourceBankIndex(sourceBankIndex === idx ? -1 : idx)}
                      disabled={!sourceLoadedBankIndices.has(idx)}
                      title={sourceLoadedBankIndices.has(idx) ? (sourceBanks[idx] ? formatBankName(sourceBanks[idx].name, idx) : `Bank ${String.fromCharCode(65 + idx)}`) : "Bank not loaded"}
                    >
                      {String.fromCharCode(65 + idx)}
                    </button>
                  ))}
                </div>
                <div className="tools-track-row-buttons">
                  {[8, 9, 10, 11, 12, 13, 14, 15].map((idx) => (
                    <button
                      key={idx}
                      type="button"
                      className={`tools-multi-btn bank-btn ${sourceBankIndex === idx ? "selected" : ""} ${!sourceLoadedBankIndices.has(idx) ? "disabled" : ""}`}
                      onClick={() => sourceLoadedBankIndices.has(idx) && setSourceBankIndex(sourceBankIndex === idx ? -1 : idx)}
                      disabled={!sourceLoadedBankIndices.has(idx)}
                      title={sourceLoadedBankIndices.has(idx) ? (sourceBanks[idx] ? formatBankName(sourceBanks[idx].name, idx) : `Bank ${String.fromCharCode(65 + idx)}`) : "Bank not loaded"}
                    >
                      {String.fromCharCode(65 + idx)}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* Bank selector for copy_patterns - stacked layout with click-to-deselect */}
          {operation === "copy_patterns" && (
            <div className="tools-field">
              <label>Bank</label>
              <div className="tools-multi-select banks-stacked">
                <div className="tools-track-row-buttons">
                  {[0, 1, 2, 3, 4, 5, 6, 7].map((idx) => (
                    <button
                      key={idx}
                      type="button"
                      className={`tools-multi-btn bank-btn ${sourceBankIndex === idx ? "selected" : ""} ${!sourceLoadedBankIndices.has(idx) ? "disabled" : ""}`}
                      onClick={() => sourceLoadedBankIndices.has(idx) && setSourceBankIndex(sourceBankIndex === idx ? -1 : idx)}
                      disabled={!sourceLoadedBankIndices.has(idx)}
                      title={sourceLoadedBankIndices.has(idx) ? (sourceBanks[idx] ? formatBankName(sourceBanks[idx].name, idx) : `Bank ${String.fromCharCode(65 + idx)}`) : "Bank not loaded"}
                    >
                      {String.fromCharCode(65 + idx)}
                    </button>
                  ))}
                </div>
                <div className="tools-track-row-buttons">
                  {[8, 9, 10, 11, 12, 13, 14, 15].map((idx) => (
                    <button
                      key={idx}
                      type="button"
                      className={`tools-multi-btn bank-btn ${sourceBankIndex === idx ? "selected" : ""} ${!sourceLoadedBankIndices.has(idx) ? "disabled" : ""}`}
                      onClick={() => sourceLoadedBankIndices.has(idx) && setSourceBankIndex(sourceBankIndex === idx ? -1 : idx)}
                      disabled={!sourceLoadedBankIndices.has(idx)}
                      title={sourceLoadedBankIndices.has(idx) ? (sourceBanks[idx] ? formatBankName(sourceBanks[idx].name, idx) : `Bank ${String.fromCharCode(65 + idx)}`) : "Bank not loaded"}
                    >
                      {String.fromCharCode(65 + idx)}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* Part selector for copy_parts - single select or All */}
          {operation === "copy_parts" && (
            <div className="tools-field">
              <label>Part</label>
              <div className="tools-part-cross">
                <div className="tools-part-cross-row">
                  <button
                    type="button"
                    className={`tools-toggle-btn part-btn ${(sourcePartIndices.length === 1 && sourcePartIndices.includes(0)) || sourcePartIndices.length === 4 ? "selected" : ""}`}
                    onClick={() => {
                      if (sourcePartIndices.length === 1 && sourcePartIndices.includes(0)) {
                        setSourcePartIndices([]);
                      } else {
                        setSourcePartIndices([0]);
                      }
                    }}
                    title="Part 1"
                  >
                    1
                  </button>
                </div>
                <div className="tools-part-cross-row">
                  <button
                    type="button"
                    className={`tools-toggle-btn part-btn ${(sourcePartIndices.length === 1 && sourcePartIndices.includes(3)) || sourcePartIndices.length === 4 ? "selected" : ""}`}
                    onClick={() => {
                      if (sourcePartIndices.length === 1 && sourcePartIndices.includes(3)) {
                        setSourcePartIndices([]);
                      } else {
                        setSourcePartIndices([3]);
                      }
                    }}
                    title="Part 4"
                  >
                    4
                  </button>
                  <button
                    type="button"
                    className={`tools-toggle-btn part-btn part-all ${sourcePartIndices.length === 4 ? "selected" : ""}`}
                    onClick={() => {
                      if (sourcePartIndices.length === 4) {
                        setSourcePartIndices([]);
                        setDestPartIndices([]);
                      } else {
                        setSourcePartIndices([0, 1, 2, 3]);
                        setDestPartIndices([0, 1, 2, 3]);
                      }
                    }}
                    title="Select all Parts"
                  >
                    All
                  </button>
                  <button
                    type="button"
                    className={`tools-toggle-btn part-btn ${(sourcePartIndices.length === 1 && sourcePartIndices.includes(1)) || sourcePartIndices.length === 4 ? "selected" : ""}`}
                    onClick={() => {
                      if (sourcePartIndices.length === 1 && sourcePartIndices.includes(1)) {
                        setSourcePartIndices([]);
                      } else {
                        setSourcePartIndices([1]);
                      }
                    }}
                    title="Part 2"
                  >
                    2
                  </button>
                </div>
                <div className="tools-part-cross-row">
                  <button
                    type="button"
                    className={`tools-toggle-btn part-btn ${(sourcePartIndices.length === 1 && sourcePartIndices.includes(2)) || sourcePartIndices.length === 4 ? "selected" : ""}`}
                    onClick={() => {
                      if (sourcePartIndices.length === 1 && sourcePartIndices.includes(2)) {
                        setSourcePartIndices([]);
                      } else {
                        setSourcePartIndices([2]);
                      }
                    }}
                    title="Part 3"
                  >
                    3
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* Pattern selector for copy_patterns - multi-select (shift = range, ctrl = pick) */}
          {operation === "copy_patterns" && (
            <div className="tools-field">
              <label>Pattern</label>
              <div className="tools-multi-select banks-stacked">
                {[[0, 1, 2, 3, 4, 5, 6, 7], [8, 9, 10, 11, 12, 13, 14, 15]].map((row, rowIdx) => (
                  <div className="tools-track-row-buttons" key={rowIdx}>
                    {row.map((idx) => (
                      <button
                        key={idx}
                        className={`tools-multi-btn pattern-btn ${sourcePatternIndices.includes(idx) ? "selected" : ""}`}
                        onClick={(e) => selectSourcePattern(idx, e)}
                        title={`Pattern ${idx + 1}${MULTI_SELECT_HINT}`}
                      >
                        {idx + 1}
                      </button>
                    ))}
                  </div>
                ))}
                <div className="tools-select-actions">
                  <button
                    className={`tools-multi-btn pattern-btn tools-select-all ${sourcePatternIndices.length === 16 ? "selected" : ""}`}
                    onClick={() => {
                      if (sourcePatternIndices.length === 16) {
                        setSourcePatternIndices([]);
                        setDestPatternIndices([]);
                      } else {
                        setSourcePatternIndices(Array.from({ length: 16 }, (_, i) => i));
                        setDestPatternIndices(Array.from({ length: 16 }, (_, i) => i));
                      }
                    }}
                    title="Select all patterns"
                  >
                    All
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* Bank, Track and Part selector for copy_tracks */}
          {operation === "copy_tracks" && (
            <>
              <div className="tools-field">
                <label>Bank</label>
                <div className="tools-multi-select banks-stacked">
                  <div className="tools-track-row-buttons">
                    {[0, 1, 2, 3, 4, 5, 6, 7].map((idx) => (
                      <button
                        key={idx}
                        type="button"
                        className={`tools-multi-btn bank-btn ${sourceBankIndex === idx ? "selected" : ""} ${!sourceLoadedBankIndices.has(idx) ? "disabled" : ""}`}
                        onClick={() => sourceLoadedBankIndices.has(idx) && setSourceBankIndex(sourceBankIndex === idx ? -1 : idx)}
                        disabled={!sourceLoadedBankIndices.has(idx)}
                        title={sourceLoadedBankIndices.has(idx) ? (sourceBanks[idx] ? formatBankName(sourceBanks[idx].name, idx) : `Bank ${String.fromCharCode(65 + idx)}`) : "Bank not loaded"}
                      >
                        {String.fromCharCode(65 + idx)}
                      </button>
                    ))}
                  </div>
                  <div className="tools-track-row-buttons">
                    {[8, 9, 10, 11, 12, 13, 14, 15].map((idx) => (
                      <button
                        key={idx}
                        type="button"
                        className={`tools-multi-btn bank-btn ${sourceBankIndex === idx ? "selected" : ""} ${!sourceLoadedBankIndices.has(idx) ? "disabled" : ""}`}
                        onClick={() => sourceLoadedBankIndices.has(idx) && setSourceBankIndex(sourceBankIndex === idx ? -1 : idx)}
                        disabled={!sourceLoadedBankIndices.has(idx)}
                        title={sourceLoadedBankIndices.has(idx) ? (sourceBanks[idx] ? formatBankName(sourceBanks[idx].name, idx) : `Bank ${String.fromCharCode(65 + idx)}`) : "Bank not loaded"}
                      >
                        {String.fromCharCode(65 + idx)}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
              <div className="tools-field">
                <label>Tracks</label>
                <div className={`tools-multi-select tracks-stacked ${(sourceTrackIndices.length === 8 && sourceTrackIndices.every(i => i < 8)) || (sourceTrackIndices.length === 8 && sourceTrackIndices.every(i => i >= 8)) ? "disabled" : ""}`}>
                  <div className="tools-track-row-buttons">
                    {[0, 1, 2, 3, 4, 5, 6, 7].map((idx) => {
                      const isAllAudioMode = sourceTrackIndices.length === 8 && sourceTrackIndices.every(i => i < 8);
                      const isAllMidiMode = sourceTrackIndices.length === 8 && sourceTrackIndices.every(i => i >= 8);
                      const destHasMidi = destTrackIndices.some(i => i >= 8);
                      const isDisabled = isAllAudioMode || isAllMidiMode || destHasMidi;
                      return (
                        <button
                          key={idx}
                          className={`tools-multi-btn track-btn ${sourceTrackIndices.includes(idx) ? "selected" : ""} ${isDisabled && !isAllAudioMode ? "disabled" : ""}`}
                          onClick={() => {
                            if (isDisabled) return;
                            if (sourceTrackIndices.includes(idx)) {
                              setSourceTrackIndices([]);
                            } else {
                              // Single selection only - replace any existing selection
                              setSourceTrackIndices([idx]);
                            }
                          }}
                          title={destHasMidi ? "Destination has MIDI tracks selected" : `Audio Track ${idx + 1}`}
                        >
                          T{idx + 1}
                        </button>
                      );
                    })}
                  </div>
                  <div className="tools-track-row-buttons">
                    {[8, 9, 10, 11, 12, 13, 14, 15].map((idx) => {
                      const isAllAudioMode = sourceTrackIndices.length === 8 && sourceTrackIndices.every(i => i < 8);
                      const isAllMidiMode = sourceTrackIndices.length === 8 && sourceTrackIndices.every(i => i >= 8);
                      const destHasAudio = destTrackIndices.some(i => i < 8);
                      const isDisabled = isAllAudioMode || isAllMidiMode || destHasAudio;
                      return (
                        <button
                          key={idx}
                          className={`tools-multi-btn track-btn ${sourceTrackIndices.includes(idx) ? "selected" : ""} ${isDisabled && !isAllMidiMode ? "disabled" : ""}`}
                          onClick={() => {
                            if (isDisabled) return;
                            if (sourceTrackIndices.includes(idx)) {
                              setSourceTrackIndices([]);
                            } else {
                              // Single selection only - replace any existing selection
                              setSourceTrackIndices([idx]);
                            }
                          }}
                          title={destHasAudio ? "Destination has Audio tracks selected" : `MIDI Track ${idx - 7}`}
                        >
                          M{idx - 7}
                        </button>
                      );
                    })}
                  </div>
                  <div className="tools-select-actions">
                    <button
                      type="button"
                      className={`tools-multi-btn track-btn tools-select-all ${sourceTrackIndices.length === 8 && sourceTrackIndices.every(i => i < 8) ? "selected" : ""} ${destTrackIndices.some(i => i >= 8) ? "disabled" : ""}`}
                      onClick={() => {
                        if (destTrackIndices.some(i => i >= 8)) return;
                        const isAllAudio = sourceTrackIndices.length === 8 && sourceTrackIndices.every(i => i < 8);
                        if (isAllAudio) {
                          setSourceTrackIndices([]);
                          setDestTrackIndices([]);
                        } else {
                          setSourceTrackIndices([0, 1, 2, 3, 4, 5, 6, 7]);
                        }
                      }}
                      disabled={destTrackIndices.some(i => i >= 8)}
                      title={destTrackIndices.some(i => i >= 8) ? "Destination has MIDI tracks selected" : "Select all Audio tracks"}
                    >
                      All Audio
                    </button>
                    <button
                      type="button"
                      className={`tools-multi-btn track-btn tools-select-all ${sourceTrackIndices.length === 8 && sourceTrackIndices.every(i => i >= 8) ? "selected" : ""} ${destTrackIndices.some(i => i < 8) ? "disabled" : ""}`}
                      onClick={() => {
                        if (destTrackIndices.some(i => i < 8)) return;
                        const isAllMidi = sourceTrackIndices.length === 8 && sourceTrackIndices.every(i => i >= 8);
                        if (isAllMidi) {
                          setSourceTrackIndices([]);
                          setDestTrackIndices([]);
                        } else {
                          setSourceTrackIndices([8, 9, 10, 11, 12, 13, 14, 15]);
                        }
                      }}
                      disabled={destTrackIndices.some(i => i < 8)}
                      title={destTrackIndices.some(i => i < 8) ? "Destination has Audio tracks selected" : "Select all MIDI tracks"}
                    >
                      All MIDI
                    </button>
                  </div>
                </div>
              </div>
              <div className="tools-field">
                <label>Part</label>
                <div className="tools-part-cross">
                  <div className="tools-part-cross-row">
                    <button
                      type="button"
                      className={`tools-toggle-btn part-btn ${sourcePartIndex === 0 || sourcePartIndex === -1 ? "selected" : ""}`}
                      onClick={() => {
                        if (sourcePartIndex === 0) {
                          setSourcePartIndex(-2);
                        } else {
                          setSourcePartIndex(0);
                        }
                      }}
                      title="Part 1"
                    >
                      1
                    </button>
                  </div>
                  <div className="tools-part-cross-row">
                    <button
                      type="button"
                      className={`tools-toggle-btn part-btn ${sourcePartIndex === 3 || sourcePartIndex === -1 ? "selected" : ""}`}
                      onClick={() => {
                        if (sourcePartIndex === 3) {
                          setSourcePartIndex(-2);
                        } else {
                          setSourcePartIndex(3);
                        }
                      }}
                      title="Part 4"
                    >
                      4
                    </button>
                    <button
                      type="button"
                      className={`tools-toggle-btn part-btn part-all ${sourcePartIndex === -1 ? "selected" : ""}`}
                      onClick={() => {
                        if (sourcePartIndex === -1) {
                          setSourcePartIndex(-2);
                          setDestTrackPartIndices([]);
                        } else {
                          setSourcePartIndex(-1);
                          setDestTrackPartIndices([0, 1, 2, 3]);
                        }
                      }}
                      title="Select all Parts"
                    >
                      All
                    </button>
                    <button
                      type="button"
                      className={`tools-toggle-btn part-btn ${sourcePartIndex === 1 || sourcePartIndex === -1 ? "selected" : ""}`}
                      onClick={() => {
                        if (sourcePartIndex === 1) {
                          setSourcePartIndex(-2);
                        } else {
                          setSourcePartIndex(1);
                        }
                      }}
                      title="Part 2"
                    >
                      2
                    </button>
                  </div>
                  <div className="tools-part-cross-row">
                    <button
                      type="button"
                      className={`tools-toggle-btn part-btn ${sourcePartIndex === 2 || sourcePartIndex === -1 ? "selected" : ""}`}
                      onClick={() => {
                        if (sourcePartIndex === 2) {
                          setSourcePartIndex(-2);
                        } else {
                          setSourcePartIndex(2);
                        }
                      }}
                      title="Part 3"
                    >
                      3
                    </button>
                  </div>
                </div>
              </div>
              {/* Pattern selector for copy_tracks (only when mode includes pattern triggers) */}
              {copyTrackMode !== "part_params" && (
                <div className="tools-field">
                  <label>Pattern</label>
                  <div className="tools-multi-select banks-stacked">
                    <div className="tools-track-row-buttons">
                      {[0, 1, 2, 3, 4, 5, 6, 7].map((idx) => (
                        <button
                          key={idx}
                          className={`tools-multi-btn pattern-btn ${copyTrackSourcePatternIndex === idx || copyTrackSourcePatternIndex === -1 ? "selected" : ""}`}
                          onClick={() => {
                            if (copyTrackSourcePatternIndex === idx) {
                              setCopyTrackSourcePatternIndex(-1);
                            } else {
                              setCopyTrackSourcePatternIndex(idx);
                            }
                          }}
                          title={`Pattern ${idx + 1}`}
                        >
                          {idx + 1}
                        </button>
                      ))}
                    </div>
                    <div className="tools-track-row-buttons">
                      {[8, 9, 10, 11, 12, 13, 14, 15].map((idx) => (
                        <button
                          key={idx}
                          className={`tools-multi-btn pattern-btn ${copyTrackSourcePatternIndex === idx || copyTrackSourcePatternIndex === -1 ? "selected" : ""}`}
                          onClick={() => {
                            if (copyTrackSourcePatternIndex === idx) {
                              setCopyTrackSourcePatternIndex(-1);
                            } else {
                              setCopyTrackSourcePatternIndex(idx);
                            }
                          }}
                          title={`Pattern ${idx + 1}`}
                        >
                          {idx + 1}
                        </button>
                      ))}
                    </div>
                    <div className="tools-select-actions">
                      <button
                        className={`tools-multi-btn pattern-btn tools-select-all ${copyTrackSourcePatternIndex === -1 ? "selected" : ""}`}
                        onClick={() => {
                          if (copyTrackSourcePatternIndex === -1) {
                            setCopyTrackSourcePatternIndex(0);
                            setCopyTrackDestPatternIndices([0]);
                          } else {
                            setCopyTrackSourcePatternIndex(-1);
                            setCopyTrackDestPatternIndices([]);
                          }
                        }}
                        title="All patterns"
                      >
                        All
                      </button>
                    </div>
                  </div>
                </div>
              )}
            </>
          )}

          {/* Sample slot selector for copy_sample_slots */}
          {operation === "copy_sample_slots" && (
            <div className="tools-field">
              <label>Slots</label>
              <div className="tools-slot-selector">
                <div className="tools-slot-header">
                  {sampleSelectionMode === "one" ? (
                    <div className="tools-slot-range-display">
                      <input
                        type="text"
                        inputMode="numeric"
                        pattern="[0-9]*"
                        className="tools-slot-value-input"
                        defaultValue={sourceSampleIndices[0] + 1}
                        key={`one-${sourceSampleIndices[0]}`}
                        title="Slot number to copy"
                        onBlur={(e) => {
                          let val = parseInt(e.target.value, 10);
                          if (isNaN(val) || val < 1) val = 1;
                          if (val > 128) val = 128;
                          e.target.value = String(val);
                          setSourceSampleIndices([val - 1]);
                        }}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") {
                            e.currentTarget.blur();
                          }
                        }}
                      />
                    </div>
                  ) : (
                    <div className="tools-slot-range-display">
                      <input
                        type="text"
                        inputMode="numeric"
                        pattern="[0-9]*"
                        className="tools-slot-value-input"
                        defaultValue={sourceSampleIndices[0] + 1}
                        key={`from-${sourceSampleIndices[0]}`}
                        title="First slot to copy"
                        onBlur={(e) => {
                          let val = parseInt(e.target.value, 10);
                          if (isNaN(val) || val < 1) val = 1;
                          if (val > 128) val = 128;
                          e.target.value = String(val);
                          const start = val - 1;
                          const end = sourceSampleIndices[sourceSampleIndices.length - 1];
                          if (start <= end) {
                            setSourceSampleIndices(Array.from({ length: end - start + 1 }, (_, i) => start + i));
                          } else {
                            setSourceSampleIndices([start]);
                          }
                        }}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") {
                            e.currentTarget.blur();
                          }
                        }}
                      />
                      <span className="tools-slot-separator">–</span>
                      <input
                        type="text"
                        inputMode="numeric"
                        pattern="[0-9]*"
                        className="tools-slot-value-input"
                        defaultValue={sourceSampleIndices[sourceSampleIndices.length - 1] + 1}
                        key={`to-${sourceSampleIndices[sourceSampleIndices.length - 1]}`}
                        title="Last slot to copy"
                        onBlur={(e) => {
                          let val = parseInt(e.target.value, 10);
                          if (isNaN(val) || val < 1) val = 1;
                          if (val > 128) val = 128;
                          e.target.value = String(val);
                          const end = val - 1;
                          const start = sourceSampleIndices[0];
                          if (end >= start) {
                            setSourceSampleIndices(Array.from({ length: end - start + 1 }, (_, i) => start + i));
                          } else {
                            setSourceSampleIndices([end]);
                          }
                        }}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") {
                            e.currentTarget.blur();
                          }
                        }}
                      />
                    </div>
                  )}
                  <div className="tools-slot-count" title="Number of slots selected">
                    <span className="tools-slot-count-number">{sourceSampleIndices.length}</span>
                    <span className="tools-slot-count-label">slot{sourceSampleIndices.length !== 1 ? 's' : ''}</span>
                  </div>
                  <button
                    type="button"
                    className={`tools-slot-all-btn ${sampleSelectionMode === "one" ? "selected" : ""}`}
                    onClick={() => {
                      setSampleSelectionMode("one");
                      setSourceSampleIndices([sourceSampleIndices[0]]);
                    }}
                    title="Select a single slot"
                  >
                    One
                  </button>
                  <button
                    type="button"
                    className={`tools-slot-all-btn ${sampleSelectionMode === "range" ? "selected" : ""}`}
                    onClick={() => {
                      setSampleSelectionMode("range");
                    }}
                    title="Select a range of slots"
                  >
                    Range
                  </button>
                </div>
                {sampleSelectionMode === "one" ? (
                <div className="tools-dual-range-slider tools-single-range">
                  <input
                    type="range"
                    className="tools-dual-range-input"
                    min="1"
                    max="128"
                    value={sourceSampleIndices[0] + 1}
                    onChange={(e) => {
                      const val = Math.max(0, Math.min(127, Number(e.target.value) - 1));
                      setSourceSampleIndices([val]);
                    }}
                  />
                </div>
                ) : (
                <div className="tools-dual-range-slider">
                  <div
                    className="tools-dual-range-track-fill"
                    style={{
                      left: `${((sourceSampleIndices[0]) / 127) * 100}%`,
                      width: `${((sourceSampleIndices[sourceSampleIndices.length - 1] - sourceSampleIndices[0]) / 127) * 100}%`
                    }}
                  />
                  <input
                    type="range"
                    className="tools-dual-range-input tools-dual-range-min"
                    min="1"
                    max="128"
                    value={sourceSampleIndices[0] + 1}
                    onChange={(e) => {
                      const start = Math.max(0, Math.min(127, Number(e.target.value) - 1));
                      const end = sourceSampleIndices[sourceSampleIndices.length - 1];
                      if (start <= end) {
                        setSourceSampleIndices(Array.from({ length: end - start + 1 }, (_, i) => start + i));
                      }
                    }}
                  />
                  <input
                    type="range"
                    className="tools-dual-range-input tools-dual-range-max"
                    min="1"
                    max="128"
                    value={sourceSampleIndices[sourceSampleIndices.length - 1] + 1}
                    onChange={(e) => {
                      const end = Math.max(0, Math.min(127, Number(e.target.value) - 1));
                      const start = sourceSampleIndices[0];
                      if (end >= start) {
                        setSourceSampleIndices(Array.from({ length: end - start + 1 }, (_, i) => start + i));
                      }
                    }}
                  />
                </div>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Options Panel */}
        <div className="tools-options-column">
          {/* Operation Description */}
          <div className="tools-description-pane">
            {operation === "copy_bank" && (
              <p>Copies entire bank including all 4 Parts and 16 Patterns. Optionally copies referenced sample slots with automatic remapping.</p>
            )}
            {operation === "copy_parts" && (
              <p>Copies Part sound design (machines, amps, LFOs, FX).</p>
            )}
            {operation === "copy_scenes" && (
              <p>Copies individual scenes (the parameter locks a scene holds, plus its track levels) between Parts and banks.</p>
            )}
            {operation === "copy_patterns" && (
              <p>Copies pattern step data (trigs, parameter locks) with configurable Part assignment and track scope.</p>
            )}
            {operation === "copy_tracks" && (
              <p>Copies individual track data: Part parameters (sound design per track) and/or pattern triggers (step sequence).</p>
            )}
            {operation === "copy_sample_slots" && (
              <p>Copies sample slot assignments and/or Audio Editor settings between projects.</p>
            )}
          </div>

        {(operation === "copy_bank" || operation === "copy_patterns" || operation === "copy_tracks" || operation === "copy_sample_slots") && (
        <div className="tools-options-panel">
          <h3>Options</h3>

          {/* Copy Banks options */}
          {operation === "copy_bank" && (
            <>
              <div className="tools-field">
                <label>Copy Sample Slots</label>
                <div className="tools-toggle-group">
                  <button
                    type="button"
                    className={`tools-toggle-btn ${copySamples ? "selected" : ""}`}
                    onClick={() => setCopySamples(true)}
                    title="Also copy sample slots referenced by this bank's tracks and patterns"
                  >
                    Yes
                  </button>
                  <button
                    type="button"
                    className={`tools-toggle-btn ${!copySamples ? "selected" : ""}`}
                    onClick={() => setCopySamples(false)}
                    title="Copy only bank data (Parts and Patterns) without samples"
                  >
                    No
                  </button>
                </div>
              </div>
              {copySamples && (
                <>
                  <div className="tools-field">
                    <label className="tools-sub-label">Sample Scope</label>
                    <div className="tools-toggle-group">
                      <button
                        type="button"
                        className={`tools-toggle-btn ${sampleScope === "referenced_only" ? "selected" : ""}`}
                        onClick={() => setSampleScope("referenced_only")}
                        title="Only copy sample slots actively used by tracks in Parts and by sample locks in Patterns of source bank"
                      >
                        Used by bank
                      </button>
                      <button
                        type="button"
                        className={`tools-toggle-btn ${sampleScope === "all_configured" ? "selected" : ""}`}
                        onClick={() => setSampleScope("all_configured")}
                        title="Copy all slots from source project with an audio file assigned"
                      >
                        All assigned
                      </button>
                    </div>
                  </div>

                  {/* Slot validation status */}
                  {slotValidation && slotValidation.flex_memory_warning && (
                    <div className="tools-validation-status error">
                      <span>
                        <i className="fas fa-exclamation-circle"></i>
                        {' '}<strong>Not enough Flex RAM: {slotValidation.flex_ram_new_mb.toFixed(2)} MB to load, {slotValidation.flex_ram_free_mb.toFixed(2)} MB free</strong>
                      </span>
                    </div>
                  )}
                  {slotValidation && !slotValidation.flex_memory_warning && (
                    <div
                      className={`tools-validation-status ${slotValidation.is_valid ? 'valid' : 'invalid'}`}
                      title={slotValidation.is_valid
                        ? `${slotValidation.static_needed} Static slot${slotValidation.static_needed !== 1 ? 's' : ''} and ${slotValidation.flex_needed} Flex slot${slotValidation.flex_needed !== 1 ? 's' : ''} referenced in source bank.\n${slotValidation.static_available} Static and ${slotValidation.flex_available} Flex slots available in destination.\n${slotValidation.static_dedup + slotValidation.flex_dedup > 0 ? `${slotValidation.static_dedup + slotValidation.flex_dedup} slot${slotValidation.static_dedup + slotValidation.flex_dedup !== 1 ? 's' : ''} already present in destination (same filename) - will be reused.` : 'No duplicates found in destination.'}\nFlex RAM: ${slotValidation.flex_ram_free_mb.toFixed(2)} MB free${slotValidation.flex_ram_new_mb > 0 ? `, ${slotValidation.flex_ram_free_after_copy_mb.toFixed(2)} MB free after copy` : ''}`
                        : slotValidation.error_message || ''
                      }
                    >
                      {slotValidation.is_valid ? (
                        <span>
                          <i className="fas fa-check-circle"></i>
                          {' '}{slotValidation.static_needed + slotValidation.flex_needed} slot{slotValidation.static_needed + slotValidation.flex_needed !== 1 ? 's' : ''} to copy
                          {slotValidation.static_needed > 0 && ` (${slotValidation.static_needed} Static`}
                          {slotValidation.static_needed > 0 && slotValidation.flex_needed > 0 && `, ${slotValidation.flex_needed} Flex)`}
                          {slotValidation.static_needed > 0 && slotValidation.flex_needed === 0 && ')'}
                          {slotValidation.static_needed === 0 && slotValidation.flex_needed > 0 && ` (${slotValidation.flex_needed} Flex)`}
                          {(slotValidation.static_dedup + slotValidation.flex_dedup) > 0 && ` - ${slotValidation.static_dedup + slotValidation.flex_dedup} already in destination and reused`}
                        </span>
                      ) : (
                        <span>
                          <i className="fas fa-exclamation-circle"></i>
                          <span style={{ display: 'inline-block' }}>
                            {slotValidation.error_message?.split('\n').map((line, i) => (
                              <span key={i} style={{ display: 'block' }}>{line}</span>
                            ))}
                          </span>
                        </span>
                      )}
                    </div>
                  )}
                  {slotValidation && !slotValidation.flex_memory_warning && slotValidation.missing_files > 0 && (
                    <div className="tools-validation-status warning">
                      <span>
                        <i className="fas fa-exclamation-triangle"></i>
                        {' '}{slotValidation.missing_files} audio file{slotValidation.missing_files !== 1 ? 's' : ''} missing in source project - consider using{' '}
                        <a href="#" onClick={(e) => { e.preventDefault(); setOperation("fix_missing_samples"); }}>Fix Missing Samples</a>
                        {' '}first
                      </span>
                    </div>
                  )}

                  <div className="tools-field">
                    <label className="tools-sub-label">Audio Files</label>
                    <div className="tools-toggle-group tools-audio-files-grid">
                      <button
                        type="button"
                        className={`tools-toggle-btn ${bankAudioMode === "mirror" ? "selected" : ""}`}
                        onClick={() => { if (sameSetStatus) { setBankAudioMode("mirror"); } }}
                        disabled={!sameSetStatus}
                        title={sameSetStatus
                          ? "Mirror source references: Pool files stay in Pool, project-local files are copied to destination"
                          : "Source and destination projects must be in the same Set (pool references would be invalid otherwise)"
                        }
                      >
                        Mirror
                      </button>
                      <button
                        type="button"
                        className={`tools-toggle-btn ${bankAudioMode === "copy" ? "selected" : ""}`}
                        onClick={() => setBankAudioMode("copy")}
                        title="Copy all referenced audio files to the destination project's root directory"
                      >
                        Copy to project
                      </button>
                      <button
                        type="button"
                        className={`tools-toggle-btn ${bankAudioMode === "move_to_pool" ? "selected" : ""}`}
                        onClick={() => { if (sameSetStatus) { setBankAudioMode("move_to_pool"); } }}
                        disabled={!sameSetStatus}
                        title={sameSetStatus
                          ? "Move project-local audio files to the Set's Audio Pool and update paths in both projects"
                          : "Source and destination projects must be in the same Set to use Audio Pool"
                        }
                      >
                        Move to Pool
                      </button>
                    </div>
                  </div>

                  <div className="tools-field">
                    <label className="tools-sub-label">Slot Placement</label>
                    <div className="tools-toggle-group">
                      <button
                        type="button"
                        className={`tools-toggle-btn ${slotPlacement === "keep_position" ? "selected" : ""}`}
                        onClick={() => setSlotPlacement("keep_position")}
                        title="Place samples at the same slot ID as in source when available, otherwise use first free slot"
                      >
                        Keep position
                      </button>
                      <button
                        type="button"
                        className={`tools-toggle-btn ${slotPlacement === "stack_from_first" ? "selected" : ""}`}
                        onClick={() => setSlotPlacement("stack_from_first")}
                        title="Place samples in first available slots starting from slot 1, filling gaps in destination"
                      >
                        Stack from first
                      </button>
                    </div>
                  </div>
                </>
              )}
            </>
          )}

          {/* Copy Patterns options */}
          {operation === "copy_patterns" && (
            <>
              <div className="tools-field">
                <label>Part Assignment</label>
                <div className="tools-toggle-group">
                  <button
                    type="button"
                    className={`tools-toggle-btn ${partAssignmentMode === "keep_original" ? "selected" : ""}`}
                    onClick={() => setPartAssignmentMode("keep_original")}
                    title="Keep the destination pattern's current Part assignment"
                  >
                    Keep Original
                  </button>
                  <button
                    type="button"
                    className={`tools-toggle-btn ${partAssignmentMode === "copy_source_part" ? "selected" : ""}`}
                    onClick={() => setPartAssignmentMode("copy_source_part")}
                    title="Use the same Part assignment as the source pattern"
                  >
                    Copy Source
                  </button>
                  <button
                    type="button"
                    className={`tools-toggle-btn ${partAssignmentMode === "select_specific" ? "selected" : ""}`}
                    onClick={() => setPartAssignmentMode("select_specific")}
                    title="Assign copied pattern to a Part you select"
                  >
                    User Selection
                  </button>
                </div>
              </div>
              {partAssignmentMode === "select_specific" && (
                <div className="tools-field">
                  <label>Destination Part</label>
                  <div className="tools-part-cross">
                    <div className="tools-part-cross-row">
                      <button
                        type="button"
                        className={`tools-toggle-btn part-btn ${destPart === 0 ? "selected" : ""}`}
                        onClick={() => setDestPart(destPart === 0 ? -1 : 0)}
                        title="Part 1"
                      >
                        1
                      </button>
                    </div>
                    <div className="tools-part-cross-row">
                      <button
                        type="button"
                        className={`tools-toggle-btn part-btn ${destPart === 3 ? "selected" : ""}`}
                        onClick={() => setDestPart(destPart === 3 ? -1 : 3)}
                        title="Part 4"
                      >
                        4
                      </button>
                      <span className="tools-part-cross-spacer"></span>
                      <button
                        type="button"
                        className={`tools-toggle-btn part-btn ${destPart === 1 ? "selected" : ""}`}
                        onClick={() => setDestPart(destPart === 1 ? -1 : 1)}
                        title="Part 2"
                      >
                        2
                      </button>
                    </div>
                    <div className="tools-part-cross-row">
                      <button
                        type="button"
                        className={`tools-toggle-btn part-btn ${destPart === 2 ? "selected" : ""}`}
                        onClick={() => setDestPart(destPart === 2 ? -1 : 2)}
                        title="Part 3"
                      >
                        3
                      </button>
                    </div>
                  </div>
                </div>
              )}
              <div className="tools-field">
                <label>Track Scope</label>
                <div className="tools-toggle-group">
                  <button
                    type="button"
                    className={`tools-toggle-btn ${trackMode === "all" ? "selected" : ""}`}
                    onClick={() => setTrackMode("all")}
                    title="Copy all track data from the source patterns"
                  >
                    All Tracks
                  </button>
                  <button
                    type="button"
                    className={`tools-toggle-btn ${trackMode === "specific" ? "selected" : ""}`}
                    onClick={() => setTrackMode("specific")}
                    title="Copy only specific tracks from the source patterns"
                  >
                    Specific Tracks
                  </button>
                </div>
              </div>
              {trackMode === "all" && (
                <div className="tools-field">
                  <label>Mode Scope</label>
                  <div className="tools-toggle-group">
                    <button
                      type="button"
                      className={`tools-toggle-btn ${modeScope === "audio" ? "selected" : ""}`}
                      onClick={() => setModeScope("audio")}
                      title="Copy only Audio tracks (T1-T8)"
                    >
                      Audio
                    </button>
                    <button
                      type="button"
                      className={`tools-toggle-btn ${modeScope === "both" ? "selected" : ""}`}
                      onClick={() => setModeScope("both")}
                      title="Copy both Audio and MIDI tracks"
                    >
                      Both
                    </button>
                    <button
                      type="button"
                      className={`tools-toggle-btn ${modeScope === "midi" ? "selected" : ""}`}
                      onClick={() => setModeScope("midi")}
                      title="Copy only MIDI tracks (M1-M8)"
                    >
                      MIDI
                    </button>
                  </div>
                </div>
              )}
              {trackMode === "specific" && (
                <div className="tools-field">
                  <label>Tracks</label>
                  <div className="tools-multi-select tracks-stacked">
                    <div className="tools-track-row-buttons">
                      {[0, 1, 2, 3, 4, 5, 6, 7].map((idx) => (
                        <button
                          key={idx}
                          className={`tools-multi-btn track-btn ${patternsTrackIndices.includes(idx) ? "selected" : ""}`}
                          onClick={() => patternsTrackIndices.includes(idx)
                            ? setPatternsTrackIndices(patternsTrackIndices.filter(i => i !== idx))
                            : setPatternsTrackIndices([...patternsTrackIndices, idx].sort((a, b) => a - b))
                          }
                          title={`Audio Track ${idx + 1}`}
                        >
                          T{idx + 1}
                        </button>
                      ))}
                    </div>
                    <div className="tools-track-row-buttons">
                      {[8, 9, 10, 11, 12, 13, 14, 15].map((idx) => (
                        <button
                          key={idx}
                          className={`tools-multi-btn track-btn ${patternsTrackIndices.includes(idx) ? "selected" : ""}`}
                          onClick={() => patternsTrackIndices.includes(idx)
                            ? setPatternsTrackIndices(patternsTrackIndices.filter(i => i !== idx))
                            : setPatternsTrackIndices([...patternsTrackIndices, idx].sort((a, b) => a - b))
                          }
                          title={`MIDI Track ${idx - 7}`}
                        >
                          M{idx - 7}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              )}
            </>
          )}

          {/* Copy Tracks options */}
          {operation === "copy_tracks" && (
            <div className="tools-field">
              <label>Copy Mode</label>
              <div className="tools-toggle-group">
                <button
                  type="button"
                  className={`tools-toggle-btn ${copyTrackMode === "part_params" ? "selected" : ""}`}
                  onClick={() => setCopyTrackMode("part_params")}
                  title="Copy only Part parameters: machines, amplifier, LFOs, effects settings"
                >
                  Part Parameters
                </button>
                <button
                  type="button"
                  className={`tools-toggle-btn ${copyTrackMode === "both" ? "selected" : ""}`}
                  onClick={() => {
                    setCopyTrackMode("both");
                    setCopyTrackSourcePatternIndex(0);
                    setCopyTrackDestPatternIndices([0]);
                  }}
                  title="Copy both Part parameters (machines, amps, LFOs, FX) and Pattern triggers (trigs, plocks)"
                >
                  Both
                </button>
                <button
                  type="button"
                  className={`tools-toggle-btn ${copyTrackMode === "pattern_triggers" ? "selected" : ""}`}
                  onClick={() => {
                    setCopyTrackMode("pattern_triggers");
                    setCopyTrackSourcePatternIndex(0);
                    setCopyTrackDestPatternIndices([0]);
                  }}
                  title="Copy only Pattern triggers: trigs, trigless, parameter locks, swing"
                >
                  Pattern Triggers
                </button>
              </div>
            </div>
          )}

          {/* Copy Sample Slots options */}
          {operation === "copy_sample_slots" && (
            <>
              <div className="tools-field">
                <label>Slot Type</label>
                <div className="tools-toggle-group">
                  <button
                    type="button"
                    className={`tools-toggle-btn ${slotType === "flex" ? "selected" : ""}`}
                    onClick={() => setSlotType("flex")}
                    title="Copy only Flex machine sample slots"
                  >
                    Flex
                  </button>
                  <button
                    type="button"
                    className={`tools-toggle-btn ${slotType === "both" ? "selected" : ""}`}
                    onClick={() => setSlotType("both")}
                    title="Copy both Static and Flex machine sample slots"
                  >
                    Static + Flex
                  </button>
                  <button
                    type="button"
                    className={`tools-toggle-btn ${slotType === "static" ? "selected" : ""}`}
                    onClick={() => setSlotType("static")}
                    title="Copy only Static machine sample slots"
                  >
                    Static
                  </button>
                </div>
              </div>

              {/* Sample Assignments */}
              <div className="tools-field">
                <label>Sample Assignments</label>
                <div className="tools-toggle-group">
                  <button
                    type="button"
                    className={`tools-toggle-btn ${copyAssignments ? "selected" : ""}`}
                    onClick={() => setCopyAssignments(true)}
                    title="Copy sample path references to destination slots"
                  >
                    Copy
                  </button>
                  <button
                    type="button"
                    className={`tools-toggle-btn ${!copyAssignments ? "selected" : ""}`}
                    onClick={() => setCopyAssignments(false)}
                    title="Leave destination slot paths untouched"
                  >
                    Don't Copy
                  </button>
                </div>
              </div>
              {copyAssignments && (
                <div className="tools-field">
                  <label className="tools-label-with-hint tools-sub-label">
                    Audio Files
                    {missingSourceFiles > 0 && (
                      <span
                        className="tools-warning-badge"
                        title={`${missingSourceFiles} source audio file${missingSourceFiles > 1 ? 's' : ''} not found on disk. These slots will be copied without their audio.`}
                      >
                        {missingSourceFiles} missing file{missingSourceFiles > 1 ? 's' : ''}
                      </span>
                    )}
                    {audioMode === "move_to_pool" && sameSetStatus && !audioPoolStatus?.exists && destProject !== projectPath && (
                      <span className="tools-hint-inline" title="Both Source and Destination projects seem to be in the same Set but the Audio Pool folder doesn't exist yet: It will be created automatically when the operation runs.">Pool will be created</span>
                    )}
                  </label>
                  <div className="tools-toggle-group tools-audio-files-grid">
                    <button
                      type="button"
                      className={`tools-toggle-btn ${audioMode === "mirror" ? "selected" : ""}`}
                      onClick={() => { if (sameSetStatus) { setAudioMode("mirror"); } }}
                      disabled={!sameSetStatus}
                      title={sameSetStatus
                        ? "Mirror source references: Pool files stay in Pool, project-local files are copied to destination"
                        : "Source and destination projects must be in the same Set (pool references would be invalid otherwise)"
                      }
                    >
                      Mirror
                    </button>
                    <button
                      type="button"
                      className={`tools-toggle-btn ${audioMode === "copy" ? "selected" : ""}`}
                      onClick={() => setAudioMode("copy")}
                      title="Copy all referenced audio files to the destination project's root directory"
                    >
                      Copy to project
                    </button>
                    <button
                      type="button"
                      className={`tools-toggle-btn ${audioMode === "move_to_pool" ? "selected" : ""}`}
                      onClick={() => { if (sameSetStatus) { setAudioMode("move_to_pool"); } }}
                      disabled={!sameSetStatus}
                      title={sameSetStatus
                        ? "Move project-local audio files to the Set's Audio Pool and update paths in both projects"
                        : "Source and destination projects must be in the same Set to use Audio Pool"
                      }
                    >
                      Move to Pool
                    </button>
                  </div>
                </div>
              )}

              {/* Sample Attributes */}
              <div className="tools-field">
                <label>Sample Attributes</label>
                <div className="tools-toggle-group">
                  <button
                    type="button"
                    className={`tools-toggle-btn ${copyAttributes ? "selected" : ""}`}
                    onClick={() => setCopyAttributes(true)}
                    title="Copy the source slots' own Audio Editor settings (project.work/markers.work, what the Octatrack plays) to the destination slots"
                  >
                    Copy
                  </button>
                  <button
                    type="button"
                    className={`tools-toggle-btn ${!copyAttributes ? "selected" : ""}`}
                    onClick={() => setCopyAttributes(false)}
                    title="Leave destination slot attributes untouched (only the trim follows the new sample; an empty slot gets what the Octatrack writes on assign)"
                  >
                    Don't Copy
                  </button>
                </div>
              </div>
              {copyAttributes && (
                <div className="tools-field">
                  <div className="tools-attribute-list">
                    {[
                      { key: "gain", label: "Gain", tip: "Sample gain level (-24 to +24 dB)" },
                      { key: "bpm", label: "BPM / Tempo", tip: "Sample tempo used for timestretch" },
                      { key: "timestretch", label: "Timestretch", tip: "Timestretch mode (off, normal, beat)" },
                      { key: "loop", label: "Loop mode", tip: "Loop playback mode (off, loop, ping-pong)" },
                      { key: "trig_quant", label: "Trig quantization", tip: "Trig quantization setting for sample playback" },
                      { key: "loop_point", label: "Loop point", tip: "Loop start position within the sample" },
                      { key: "trim", label: "Trim points", tip: "Sample start and end trim positions" },
                      { key: "slices", label: "Slices", tip: "Slice grid positions and slice count" },
                    ].map(({ key, label, tip }) => {
                      const isSelected = selectedAttributes.includes(key);
                      return (
                        <button
                          key={key}
                          type="button"
                          className={`tools-attr-row ${isSelected ? "selected" : ""}`}
                          title={isSelected ? `${tip} - will be copied to destination` : `${tip} - will NOT be copied (click to include)`}
                          onClick={() => {
                            setSelectedAttributes(prev =>
                              prev.includes(key) ? prev.filter(a => a !== key) : [...prev, key]
                            );
                          }}
                        >
                          <span className="tools-attr-check">{isSelected ? "✓" : ""}</span>
                          <span>{label}</span>
                        </button>
                      );
                    })}
                  </div>
                  <div className="tools-attribute-actions">
                    <a href="#" onClick={(e) => { e.preventDefault(); setSelectedAttributes([...ALL_ATTRIBUTES]); }}>Select all</a>
                    <span className="tools-action-separator">|</span>
                    <a href="#" onClick={(e) => { e.preventDefault(); setSelectedAttributes([]); }}>None</a>
                  </div>
                </div>
              )}
            </>
          )}

        </div>
        )}
        </div>

        {/* Destination Panel */}
        <div className="tools-dest-panel">
          <h3>Destination</h3>

          {/* Project selector */}
          <div className="tools-field">
            <label>Project</label>
            <button
              type="button"
              className="tools-project-selector-btn"
              onClick={() => setShowProjectSelector("dest")}
              onContextMenu={openPathMenu(destProject, true)}
              title={destProject}
            >
              <span className="tools-project-selector-name">
                {destProjectInfo.name}
                {destProjectInfo.isCurrentProject && <span className="tools-project-selector-current">Current</span>}
              </span>
              {destProjectInfo.setName && (
                <span className="tools-project-selector-set">{destProjectInfo.setName}</span>
              )}
              <i className="fas fa-folder-open"></i>
            </button>
          </div>

          {/* Bank selector for copy_bank - free multi-select for one source bank,
              locked to a run of N when several source banks are selected */}
          {operation === "copy_bank" && (
            <div className="tools-field">
              <label>Banks</label>
              <div className="tools-multi-select banks-stacked">
                {[[0, 1, 2, 3, 4, 5, 6, 7], [8, 9, 10, 11, 12, 13, 14, 15]].map((row, rowIdx) => (
                  <div className="tools-track-row-buttons" key={rowIdx}>
                    {row.map((idx) => (
                      <button
                        key={idx}
                        type="button"
                        className={`tools-multi-btn bank-btn ${destBankIndices.includes(idx) ? "selected" : ""}`}
                        onClick={() => selectDestBank(idx)}
                        title={destPairLocked ? `Start the ${sourceBankIndices.length}-bank run at Bank ${String.fromCharCode(65 + idx)} (${idx + 1})` : `Bank ${String.fromCharCode(65 + idx)} (${idx + 1})`}
                      >
                        {String.fromCharCode(65 + idx)}
                      </button>
                    ))}
                  </div>
                ))}
                <div className="tools-select-actions">
                  <button
                    className="tools-multi-btn bank-btn tools-select-all"
                    onClick={() => setDestBankIndices([])}
                    title="Deselect all banks"
                  >
                    None
                  </button>
                  <button
                    className={`tools-multi-btn bank-btn tools-select-all ${destBankIndices.length === 16 ? "selected" : ""} ${destPairLocked ? "disabled" : ""}`}
                    onClick={() => { if (destPairLocked) return; destBankIndices.length === 16 ? setDestBankIndices([]) : selectAllIndices(16, setDestBankIndices); }}
                    disabled={destPairLocked}
                    title={destPairLocked ? `Locked to ${sourceBankIndices.length} banks by the source selection` : "Select all banks"}
                  >
                    All
                  </button>
                </div>
              </div>
              {destPairLocked && (
                <div className="tools-hint">
                  {sourceBankIndices.map(i => String.fromCharCode(65 + i)).join(", ")} to {destBankIndices.map(i => String.fromCharCode(65 + i)).join(", ")}
                </div>
              )}
            </div>
          )}

          {/* Bank selector for copy_parts - multi-select */}
          {operation === "copy_scenes" && (
            <>
            <div className="tools-field">
              <label>Banks</label>
              <div className="tools-multi-select banks-stacked">
                {[[0, 1, 2, 3, 4, 5, 6, 7], [8, 9, 10, 11, 12, 13, 14, 15]].map((row, rowIdx) => (
                  <div className="tools-track-row-buttons" key={rowIdx}>
                    {row.map((idx) => (
                      <button
                        key={idx}
                        type="button"
                        className={`tools-multi-btn bank-btn ${sceneDestBankIndices.includes(idx) ? "selected" : ""}`}
                        onClick={() => sceneDestBankIndices.includes(idx)
                          ? setSceneDestBankIndices(sceneDestBankIndices.filter(i => i !== idx))
                          : setSceneDestBankIndices([...sceneDestBankIndices, idx].sort((a, b) => a - b))}
                        title={`Bank ${String.fromCharCode(65 + idx)} (${idx + 1})`}
                      >
                        {String.fromCharCode(65 + idx)}
                      </button>
                    ))}
                  </div>
                ))}
              </div>
            </div>

            <div className="tools-field">
              <label>Parts</label>
              {/* The same cross as the source, several at a time */}
              <div className={`tools-part-cross ${sceneSourceAllParts ? "disabled" : ""}`}>
                <div className="tools-part-cross-row">
                  <button
                    type="button"
                    className={`tools-toggle-btn part-btn ${sceneDestPartIndices.includes(0) ? "selected" : ""}`}
                    onClick={() => !sceneSourceAllParts && toggleSceneDestPart(0)}
                    disabled={sceneSourceAllParts}
                    title={sceneSourceAllParts ? "Synced with source All selection" : "Put the scenes into Part 1"}
                  >
                    1
                  </button>
                </div>
                <div className="tools-part-cross-row">
                  <button
                    type="button"
                    className={`tools-toggle-btn part-btn ${sceneDestPartIndices.includes(3) ? "selected" : ""}`}
                    onClick={() => !sceneSourceAllParts && toggleSceneDestPart(3)}
                    disabled={sceneSourceAllParts}
                    title={sceneSourceAllParts ? "Synced with source All selection" : "Put the scenes into Part 4"}
                  >
                    4
                  </button>
                  <button
                    type="button"
                    className={`tools-toggle-btn part-btn part-all ${sceneDestPartIndices.length === 4 ? "selected" : ""}`}
                    onClick={() => !sceneSourceAllParts
                      && setSceneDestPartIndices(sceneDestPartIndices.length === 4 ? [] : [0, 1, 2, 3])}
                    disabled={sceneSourceAllParts}
                    title={sceneSourceAllParts ? "Synced with source All selection" : "Select all Parts"}
                  >
                    All
                  </button>
                  <button
                    type="button"
                    className={`tools-toggle-btn part-btn ${sceneDestPartIndices.includes(1) ? "selected" : ""}`}
                    onClick={() => !sceneSourceAllParts && toggleSceneDestPart(1)}
                    disabled={sceneSourceAllParts}
                    title={sceneSourceAllParts ? "Synced with source All selection" : "Put the scenes into Part 2"}
                  >
                    2
                  </button>
                </div>
                <div className="tools-part-cross-row">
                  <button
                    type="button"
                    className={`tools-toggle-btn part-btn ${sceneDestPartIndices.includes(2) ? "selected" : ""}`}
                    onClick={() => !sceneSourceAllParts && toggleSceneDestPart(2)}
                    disabled={sceneSourceAllParts}
                    title={sceneSourceAllParts ? "Synced with source All selection" : "Put the scenes into Part 3"}
                  >
                    3
                  </button>
                </div>
              </div>
            </div>

            <div className="tools-field">
              <label>Scenes</label>
              <div className="tools-multi-select banks-stacked">
                {[[0, 1, 2, 3, 4, 5, 6, 7], [8, 9, 10, 11, 12, 13, 14, 15]].map((row, rowIdx) => (
                  <div className="tools-track-row-buttons" key={rowIdx}>
                    {row.map((idx) => (
                      <button
                        key={idx}
                        type="button"
                        className={`tools-multi-btn pattern-btn ${destSceneIndices.includes(idx) ? "selected" : ""}`}
                        onClick={() => {
                          // Several source scenes copy pairwise, so the destination
                          // holds exactly as many: clicking one starts a run
                          if (sourceSceneIndices.length > 1) {
                            setDestSceneIndices(destRangeFrom(idx, sourceSceneIndices.length, 16));
                          } else {
                            setDestSceneIndices((prev) => prev.includes(idx)
                              ? prev.filter(i => i !== idx)
                              : [...prev, idx].sort((a, b) => a - b));
                          }
                        }}
                        title={sourceSceneIndices.length > 1
                          ? `Start a run of ${sourceSceneIndices.length} scenes at scene ${idx + 1}`
                          : `Scene ${idx + 1}`}
                      >
                        {idx + 1}
                      </button>
                    ))}
                  </div>
                ))}
                <div className="tools-select-actions">
                  <button
                    type="button"
                    className="tools-multi-btn pattern-btn tools-select-all"
                    onClick={() => setDestSceneIndices([])}
                    title="Deselect all scenes"
                  >
                    None
                  </button>
                  <button
                    type="button"
                    className={`tools-multi-btn pattern-btn tools-select-all ${destSceneIndices.length === 16 ? "selected" : ""} ${sceneRunLocked ? "disabled" : ""}`}
                    onClick={() => {
                      if (sceneRunLocked) return;
                      setDestSceneIndices(destSceneIndices.length === 16
                        ? []
                        : Array.from({ length: 16 }, (_, i) => i));
                    }}
                    disabled={sceneRunLocked}
                    title={sceneRunLocked
                      ? `Locked to ${sourceSceneIndices.length} scenes by the source selection`
                      : "Select all scenes"}
                  >
                    All
                  </button>
                </div>
              </div>
              {sourceSceneIndices.length > 1 && (
                <div className="tools-hint">
                  {sourceSceneIndices.map(i => i + 1).join(", ")} to {destSceneIndices.map(i => i + 1).join(", ")}
                </div>
              )}
            </div>
            </>
          )}

          {operation === "copy_parts" && (
            <div className="tools-field">
              <label>Banks</label>
              <div className="tools-multi-select banks-stacked">
                <div className="tools-track-row-buttons">
                  {[0, 1, 2, 3, 4, 5, 6, 7].map((idx) => (
                    <button
                      key={idx}
                      type="button"
                      className={`tools-multi-btn bank-btn ${destPartBankIndices.includes(idx) ? "selected" : ""}`}
                      onClick={() => destPartBankIndices.includes(idx)
                        ? setDestPartBankIndices(destPartBankIndices.filter(i => i !== idx))
                        : setDestPartBankIndices([...destPartBankIndices, idx].sort((a, b) => a - b))
                      }
                      title={`Bank ${String.fromCharCode(65 + idx)} (${idx + 1})`}
                    >
                      {String.fromCharCode(65 + idx)}
                    </button>
                  ))}
                </div>
                <div className="tools-track-row-buttons">
                  {[8, 9, 10, 11, 12, 13, 14, 15].map((idx) => (
                    <button
                      key={idx}
                      type="button"
                      className={`tools-multi-btn bank-btn ${destPartBankIndices.includes(idx) ? "selected" : ""}`}
                      onClick={() => destPartBankIndices.includes(idx)
                        ? setDestPartBankIndices(destPartBankIndices.filter(i => i !== idx))
                        : setDestPartBankIndices([...destPartBankIndices, idx].sort((a, b) => a - b))
                      }
                      title={`Bank ${String.fromCharCode(65 + idx)} (${idx + 1})`}
                    >
                      {String.fromCharCode(65 + idx)}
                    </button>
                  ))}
                </div>
                <div className="tools-select-actions">
                  <button
                    className="tools-multi-btn bank-btn tools-select-all"
                    onClick={() => setDestPartBankIndices([])}
                    title="Deselect all banks"
                  >
                    None
                  </button>
                  <button
                    className={`tools-multi-btn bank-btn tools-select-all ${destPartBankIndices.length === 16 ? "selected" : ""}`}
                    onClick={() => destPartBankIndices.length === 16 ? setDestPartBankIndices([]) : selectAllIndices(16, setDestPartBankIndices)}
                    title="Select all banks"
                  >
                    All
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* Bank selector for copy_patterns - multi-select */}
          {operation === "copy_patterns" && (
            <div className="tools-field">
              <label>Banks</label>
              <div className="tools-multi-select banks-stacked">
                <div className="tools-track-row-buttons">
                  {[0, 1, 2, 3, 4, 5, 6, 7].map((idx) => (
                    <button
                      key={idx}
                      type="button"
                      className={`tools-multi-btn bank-btn ${destPatternBankIndices.includes(idx) ? "selected" : ""}`}
                      onClick={() => destPatternBankIndices.includes(idx)
                        ? setDestPatternBankIndices(destPatternBankIndices.filter(i => i !== idx))
                        : setDestPatternBankIndices([...destPatternBankIndices, idx].sort((a, b) => a - b))
                      }
                      title={`Bank ${String.fromCharCode(65 + idx)} (${idx + 1})`}
                    >
                      {String.fromCharCode(65 + idx)}
                    </button>
                  ))}
                </div>
                <div className="tools-track-row-buttons">
                  {[8, 9, 10, 11, 12, 13, 14, 15].map((idx) => (
                    <button
                      key={idx}
                      type="button"
                      className={`tools-multi-btn bank-btn ${destPatternBankIndices.includes(idx) ? "selected" : ""}`}
                      onClick={() => destPatternBankIndices.includes(idx)
                        ? setDestPatternBankIndices(destPatternBankIndices.filter(i => i !== idx))
                        : setDestPatternBankIndices([...destPatternBankIndices, idx].sort((a, b) => a - b))
                      }
                      title={`Bank ${String.fromCharCode(65 + idx)} (${idx + 1})`}
                    >
                      {String.fromCharCode(65 + idx)}
                    </button>
                  ))}
                </div>
                <div className="tools-select-actions">
                  <button
                    className="tools-multi-btn bank-btn tools-select-all"
                    onClick={() => setDestPatternBankIndices([])}
                    title="Deselect all banks"
                  >
                    None
                  </button>
                  <button
                    className={`tools-multi-btn bank-btn tools-select-all ${destPatternBankIndices.length === 16 ? "selected" : ""}`}
                    onClick={() => destPatternBankIndices.length === 16 ? setDestPatternBankIndices([]) : selectAllIndices(16, setDestPatternBankIndices)}
                    title="Select all banks"
                  >
                    All
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* Part selector for copy_parts - multi-select, disabled when source All is selected */}
          {operation === "copy_parts" && (
            <div className="tools-field">
              <label>Parts</label>
              <div className={`tools-part-cross ${sourcePartIndices.length === 4 ? "disabled" : ""}`}>
                <div className="tools-part-cross-row">
                  <button
                    type="button"
                    className={`tools-toggle-btn part-btn ${destPartIndices.includes(0) ? "selected" : ""}`}
                    onClick={() => sourcePartIndices.length !== 4 && (destPartIndices.includes(0)
                      ? setDestPartIndices(destPartIndices.filter(i => i !== 0))
                      : setDestPartIndices([...destPartIndices, 0].sort((a, b) => a - b))
                    )}
                    disabled={sourcePartIndices.length === 4}
                    title={sourcePartIndices.length === 4 ? "Synced with source All selection" : "Part 1"}
                  >
                    1
                  </button>
                </div>
                <div className="tools-part-cross-row">
                  <button
                    type="button"
                    className={`tools-toggle-btn part-btn ${destPartIndices.includes(3) ? "selected" : ""}`}
                    onClick={() => sourcePartIndices.length !== 4 && (destPartIndices.includes(3)
                      ? setDestPartIndices(destPartIndices.filter(i => i !== 3))
                      : setDestPartIndices([...destPartIndices, 3].sort((a, b) => a - b))
                    )}
                    disabled={sourcePartIndices.length === 4}
                    title={sourcePartIndices.length === 4 ? "Synced with source All selection" : "Part 4"}
                  >
                    4
                  </button>
                  <button
                    type="button"
                    className={`tools-toggle-btn part-btn part-all ${destPartIndices.length === 4 ? "selected" : ""}`}
                    onClick={() => sourcePartIndices.length !== 4 && (destPartIndices.length === 4
                      ? setDestPartIndices([])
                      : setDestPartIndices([0, 1, 2, 3])
                    )}
                    disabled={sourcePartIndices.length === 4}
                    title={sourcePartIndices.length === 4 ? "Synced with source All selection" : "Select all Parts"}
                  >
                    All
                  </button>
                  <button
                    type="button"
                    className={`tools-toggle-btn part-btn ${destPartIndices.includes(1) ? "selected" : ""}`}
                    onClick={() => sourcePartIndices.length !== 4 && (destPartIndices.includes(1)
                      ? setDestPartIndices(destPartIndices.filter(i => i !== 1))
                      : setDestPartIndices([...destPartIndices, 1].sort((a, b) => a - b))
                    )}
                    disabled={sourcePartIndices.length === 4}
                    title={sourcePartIndices.length === 4 ? "Synced with source All selection" : "Part 2"}
                  >
                    2
                  </button>
                </div>
                <div className="tools-part-cross-row">
                  <button
                    type="button"
                    className={`tools-toggle-btn part-btn ${destPartIndices.includes(2) ? "selected" : ""}`}
                    onClick={() => sourcePartIndices.length !== 4 && (destPartIndices.includes(2)
                      ? setDestPartIndices(destPartIndices.filter(i => i !== 2))
                      : setDestPartIndices([...destPartIndices, 2].sort((a, b) => a - b))
                    )}
                    disabled={sourcePartIndices.length === 4}
                    title={sourcePartIndices.length === 4 ? "Synced with source All selection" : "Part 3"}
                  >
                    3
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* Pattern selector for copy_patterns - free multi-select for one source
              pattern, locked to a run of N when several are selected, fully synced
              (and disabled) when the source is All 16 */}
          {operation === "copy_patterns" && (
            <div className="tools-field">
              <label>Patterns</label>
              <div className={`tools-multi-select banks-stacked ${destPatternsSynced ? "disabled" : ""}`}>
                {[[0, 1, 2, 3, 4, 5, 6, 7], [8, 9, 10, 11, 12, 13, 14, 15]].map((row, rowIdx) => (
                  <div className="tools-track-row-buttons" key={rowIdx}>
                    {row.map((idx) => (
                      <button
                        key={idx}
                        type="button"
                        className={`tools-multi-btn pattern-btn ${destPatternIndices.includes(idx) ? "selected" : ""}`}
                        onClick={() => selectDestPattern(idx)}
                        disabled={destPatternsSynced}
                        title={destPatternsSynced
                          ? "Synced with source All selection"
                          : destPatternPairLocked
                            ? `Start the ${sourcePatternIndices.length}-pattern run at Pattern ${idx + 1}`
                            : `Pattern ${idx + 1}`}
                      >
                        {idx + 1}
                      </button>
                    ))}
                  </div>
                ))}
                <div className="tools-select-actions">
                  <button
                    className="tools-multi-btn pattern-btn tools-select-all"
                    onClick={() => !destPatternsSynced && setDestPatternIndices([])}
                    disabled={destPatternsSynced}
                    title={destPatternsSynced ? "Synced with source All selection" : "Deselect all patterns"}
                  >
                    None
                  </button>
                  <button
                    className={`tools-multi-btn pattern-btn tools-select-all ${destPatternIndices.length === 16 ? "selected" : ""} ${destPatternPairLocked ? "disabled" : ""}`}
                    onClick={() => {
                      if (destPatternsSynced || destPatternPairLocked) return;
                      destPatternIndices.length === 16
                        ? setDestPatternIndices([])
                        : setDestPatternIndices(Array.from({ length: 16 }, (_, i) => i));
                    }}
                    disabled={destPatternsSynced || destPatternPairLocked}
                    title={destPatternsSynced
                      ? "Synced with source All selection"
                      : destPatternPairLocked
                        ? `Locked to ${sourcePatternIndices.length} patterns by the source selection`
                        : "Select all patterns"}
                  >
                    All
                  </button>
                </div>
              </div>
              {destPatternPairLocked && (
                <div className="tools-hint">
                  {sourcePatternIndices.map(i => i + 1).join(", ")} to {destPatternIndices.map(i => i + 1).join(", ")}
                </div>
              )}
            </div>
          )}

          {/* Bank, Track and Part selector for copy_tracks */}
          {operation === "copy_tracks" && (
            <>
              <div className="tools-field">
                <label>Banks</label>
                <div className="tools-multi-select banks-stacked">
                  <div className="tools-track-row-buttons">
                    {[0, 1, 2, 3, 4, 5, 6, 7].map((idx) => (
                      <button
                        key={idx}
                        type="button"
                        className={`tools-multi-btn bank-btn ${destTrackBankIndices.includes(idx) ? "selected" : ""}`}
                        onClick={() => destTrackBankIndices.includes(idx)
                          ? setDestTrackBankIndices(destTrackBankIndices.filter(i => i !== idx))
                          : setDestTrackBankIndices([...destTrackBankIndices, idx].sort((a, b) => a - b))
                        }
                        title={`Bank ${String.fromCharCode(65 + idx)} (${idx + 1})`}
                      >
                        {String.fromCharCode(65 + idx)}
                      </button>
                    ))}
                  </div>
                  <div className="tools-track-row-buttons">
                    {[8, 9, 10, 11, 12, 13, 14, 15].map((idx) => (
                      <button
                        key={idx}
                        type="button"
                        className={`tools-multi-btn bank-btn ${destTrackBankIndices.includes(idx) ? "selected" : ""}`}
                        onClick={() => destTrackBankIndices.includes(idx)
                          ? setDestTrackBankIndices(destTrackBankIndices.filter(i => i !== idx))
                          : setDestTrackBankIndices([...destTrackBankIndices, idx].sort((a, b) => a - b))
                        }
                        title={`Bank ${String.fromCharCode(65 + idx)} (${idx + 1})`}
                      >
                        {String.fromCharCode(65 + idx)}
                      </button>
                    ))}
                  </div>
                  <div className="tools-select-actions">
                    <button
                      className="tools-multi-btn bank-btn tools-select-all"
                      onClick={() => setDestTrackBankIndices([])}
                      title="Deselect all banks"
                    >
                      None
                    </button>
                    <button
                      className={`tools-multi-btn bank-btn tools-select-all ${destTrackBankIndices.length === 16 ? "selected" : ""}`}
                      onClick={() => destTrackBankIndices.length === 16 ? setDestTrackBankIndices([]) : selectAllIndices(16, setDestTrackBankIndices)}
                      title="Select all banks"
                    >
                      All
                    </button>
                  </div>
                </div>
              </div>
              <div className="tools-field">
                <label>Tracks</label>
                <div className={`tools-multi-select tracks-stacked ${(sourceTrackIndices.length === 8 && sourceTrackIndices.every(i => i < 8)) || (sourceTrackIndices.length === 8 && sourceTrackIndices.every(i => i >= 8)) ? "disabled" : ""}`}>
                  <div className="tools-track-row-buttons">
                    {[0, 1, 2, 3, 4, 5, 6, 7].map((idx) => {
                      const isSourceAllAudio = sourceTrackIndices.length === 8 && sourceTrackIndices.every(i => i < 8);
                      const isSourceAllMidi = sourceTrackIndices.length === 8 && sourceTrackIndices.every(i => i >= 8);
                      const sourceIsMidi = sourceTrackIndices.length === 1 && sourceTrackIndices[0] >= 8;
                      const isDisabled = isSourceAllAudio || isSourceAllMidi || sourceIsMidi;
                      return (
                        <button
                          key={idx}
                          className={`tools-multi-btn track-btn ${destTrackIndices.includes(idx) ? "selected" : ""} ${isDisabled ? "disabled" : ""}`}
                          onClick={() => {
                            if (isDisabled) return;
                            if (destTrackIndices.includes(idx)) {
                              setDestTrackIndices(destTrackIndices.filter(i => i !== idx));
                            } else {
                              // Only allow audio tracks when source is audio
                              setDestTrackIndices([...destTrackIndices.filter(i => i < 8), idx].sort((a, b) => a - b));
                            }
                          }}
                          title={isSourceAllAudio || isSourceAllMidi ? "Synced with source All selection" : sourceIsMidi ? "Source is a MIDI track" : `Audio Track ${idx + 1}`}
                        >
                          T{idx + 1}
                        </button>
                      );
                    })}
                  </div>
                  <div className="tools-track-row-buttons">
                    {[8, 9, 10, 11, 12, 13, 14, 15].map((idx) => {
                      const isSourceAllAudio = sourceTrackIndices.length === 8 && sourceTrackIndices.every(i => i < 8);
                      const isSourceAllMidi = sourceTrackIndices.length === 8 && sourceTrackIndices.every(i => i >= 8);
                      const sourceIsAudio = sourceTrackIndices.length === 1 && sourceTrackIndices[0] < 8;
                      const isDisabled = isSourceAllAudio || isSourceAllMidi || sourceIsAudio;
                      return (
                        <button
                          key={idx}
                          className={`tools-multi-btn track-btn ${destTrackIndices.includes(idx) ? "selected" : ""} ${isDisabled ? "disabled" : ""}`}
                          onClick={() => {
                            if (isDisabled) return;
                            if (destTrackIndices.includes(idx)) {
                              setDestTrackIndices(destTrackIndices.filter(i => i !== idx));
                            } else {
                              // Only allow MIDI tracks when source is MIDI
                              setDestTrackIndices([...destTrackIndices.filter(i => i >= 8), idx].sort((a, b) => a - b));
                            }
                          }}
                          title={isSourceAllAudio || isSourceAllMidi ? "Synced with source All selection" : sourceIsAudio ? "Source is an Audio track" : `MIDI Track ${idx - 7}`}
                        >
                          M{idx - 7}
                        </button>
                      );
                    })}
                  </div>
                  <div className="tools-select-actions">
                    <button
                      type="button"
                      className={`tools-multi-btn track-btn tools-select-all ${destTrackIndices.length === 8 && destTrackIndices.every(i => i < 8) ? "selected" : ""} ${(sourceTrackIndices.length === 8 && sourceTrackIndices.every(i => i < 8)) || (sourceTrackIndices.length === 8 && sourceTrackIndices.every(i => i >= 8)) || (sourceTrackIndices.length === 1 && sourceTrackIndices[0] >= 8) ? "disabled" : ""}`}
                      onClick={() => {
                        const isSourceAllAudio = sourceTrackIndices.length === 8 && sourceTrackIndices.every(i => i < 8);
                        const isSourceAllMidi = sourceTrackIndices.length === 8 && sourceTrackIndices.every(i => i >= 8);
                        const sourceIsMidi = sourceTrackIndices.length === 1 && sourceTrackIndices[0] >= 8;
                        if (isSourceAllAudio || isSourceAllMidi || sourceIsMidi) return;
                        const isAllAudio = destTrackIndices.length === 8 && destTrackIndices.every(i => i < 8);
                        if (isAllAudio) {
                          setDestTrackIndices([]);
                        } else {
                          setDestTrackIndices([0, 1, 2, 3, 4, 5, 6, 7]);
                        }
                      }}
                      disabled={(sourceTrackIndices.length === 8 && sourceTrackIndices.every(i => i < 8)) || (sourceTrackIndices.length === 8 && sourceTrackIndices.every(i => i >= 8)) || (sourceTrackIndices.length === 1 && sourceTrackIndices[0] >= 8)}
                      title={(sourceTrackIndices.length === 8 && sourceTrackIndices.every(i => i < 8)) || (sourceTrackIndices.length === 8 && sourceTrackIndices.every(i => i >= 8)) ? "Synced with source All selection" : (sourceTrackIndices.length === 1 && sourceTrackIndices[0] >= 8) ? "Source is a MIDI track" : "Select all Audio tracks"}
                    >
                      All Audio
                    </button>
                    <button
                      className={`tools-multi-btn track-btn tools-select-all ${(sourceTrackIndices.length === 8 && sourceTrackIndices.every(i => i < 8)) || (sourceTrackIndices.length === 8 && sourceTrackIndices.every(i => i >= 8)) ? "disabled" : ""}`}
                      onClick={() => {
                        const isSourceAllAudio = sourceTrackIndices.length === 8 && sourceTrackIndices.every(i => i < 8);
                        const isSourceAllMidi = sourceTrackIndices.length === 8 && sourceTrackIndices.every(i => i >= 8);
                        if (isSourceAllAudio || isSourceAllMidi) return;
                        setDestTrackIndices([]);
                      }}
                      disabled={(sourceTrackIndices.length === 8 && sourceTrackIndices.every(i => i < 8)) || (sourceTrackIndices.length === 8 && sourceTrackIndices.every(i => i >= 8))}
                      title={(sourceTrackIndices.length === 8 && sourceTrackIndices.every(i => i < 8)) || (sourceTrackIndices.length === 8 && sourceTrackIndices.every(i => i >= 8)) ? "Synced with source All selection" : "Deselect all tracks"}
                    >
                      None
                    </button>
                    <button
                      type="button"
                      className={`tools-multi-btn track-btn tools-select-all ${destTrackIndices.length === 8 && destTrackIndices.every(i => i >= 8) ? "selected" : ""} ${(sourceTrackIndices.length === 8 && sourceTrackIndices.every(i => i < 8)) || (sourceTrackIndices.length === 8 && sourceTrackIndices.every(i => i >= 8)) || (sourceTrackIndices.length === 1 && sourceTrackIndices[0] < 8) ? "disabled" : ""}`}
                      onClick={() => {
                        const isSourceAllAudio = sourceTrackIndices.length === 8 && sourceTrackIndices.every(i => i < 8);
                        const isSourceAllMidi = sourceTrackIndices.length === 8 && sourceTrackIndices.every(i => i >= 8);
                        const sourceIsAudio = sourceTrackIndices.length === 1 && sourceTrackIndices[0] < 8;
                        if (isSourceAllAudio || isSourceAllMidi || sourceIsAudio) return;
                        const isAllMidi = destTrackIndices.length === 8 && destTrackIndices.every(i => i >= 8);
                        if (isAllMidi) {
                          setDestTrackIndices([]);
                        } else {
                          setDestTrackIndices([8, 9, 10, 11, 12, 13, 14, 15]);
                        }
                      }}
                      disabled={(sourceTrackIndices.length === 8 && sourceTrackIndices.every(i => i < 8)) || (sourceTrackIndices.length === 8 && sourceTrackIndices.every(i => i >= 8)) || (sourceTrackIndices.length === 1 && sourceTrackIndices[0] < 8)}
                      title={(sourceTrackIndices.length === 8 && sourceTrackIndices.every(i => i < 8)) || (sourceTrackIndices.length === 8 && sourceTrackIndices.every(i => i >= 8)) ? "Synced with source All selection" : (sourceTrackIndices.length === 1 && sourceTrackIndices[0] < 8) ? "Source is an Audio track" : "Select all MIDI tracks"}
                    >
                      All MIDI
                    </button>
                  </div>
                </div>
              </div>
              <div className="tools-field">
                <label>Parts</label>
                <div className={`tools-part-cross ${sourcePartIndex === -1 ? "disabled" : ""}`}>
                  <div className="tools-part-cross-row">
                    <button
                      type="button"
                      className={`tools-toggle-btn part-btn ${destTrackPartIndices.includes(0) ? "selected" : ""}`}
                      onClick={() => sourcePartIndex !== -1 && (destTrackPartIndices.includes(0)
                        ? setDestTrackPartIndices(destTrackPartIndices.filter(i => i !== 0))
                        : setDestTrackPartIndices([...destTrackPartIndices, 0].sort((a, b) => a - b))
                      )}
                      disabled={sourcePartIndex === -1}
                      title={sourcePartIndex === -1 ? "Synced with source All selection" : "Part 1"}
                    >
                      1
                    </button>
                  </div>
                  <div className="tools-part-cross-row">
                    <button
                      type="button"
                      className={`tools-toggle-btn part-btn ${destTrackPartIndices.includes(3) ? "selected" : ""}`}
                      onClick={() => sourcePartIndex !== -1 && (destTrackPartIndices.includes(3)
                        ? setDestTrackPartIndices(destTrackPartIndices.filter(i => i !== 3))
                        : setDestTrackPartIndices([...destTrackPartIndices, 3].sort((a, b) => a - b))
                      )}
                      disabled={sourcePartIndex === -1}
                      title={sourcePartIndex === -1 ? "Synced with source All selection" : "Part 4"}
                    >
                      4
                    </button>
                    <button
                      type="button"
                      className={`tools-toggle-btn part-btn part-all ${destTrackPartIndices.length === 4 ? "selected" : ""}`}
                      onClick={() => sourcePartIndex !== -1 && (destTrackPartIndices.length === 4
                        ? setDestTrackPartIndices([])
                        : setDestTrackPartIndices([0, 1, 2, 3])
                      )}
                      disabled={sourcePartIndex === -1}
                      title={sourcePartIndex === -1 ? "Synced with source All selection" : "Select all Parts"}
                    >
                      All
                    </button>
                    <button
                      type="button"
                      className={`tools-toggle-btn part-btn ${destTrackPartIndices.includes(1) ? "selected" : ""}`}
                      onClick={() => sourcePartIndex !== -1 && (destTrackPartIndices.includes(1)
                        ? setDestTrackPartIndices(destTrackPartIndices.filter(i => i !== 1))
                        : setDestTrackPartIndices([...destTrackPartIndices, 1].sort((a, b) => a - b))
                      )}
                      disabled={sourcePartIndex === -1}
                      title={sourcePartIndex === -1 ? "Synced with source All selection" : "Part 2"}
                    >
                      2
                    </button>
                  </div>
                  <div className="tools-part-cross-row">
                    <button
                      type="button"
                      className={`tools-toggle-btn part-btn ${destTrackPartIndices.includes(2) ? "selected" : ""}`}
                      onClick={() => sourcePartIndex !== -1 && (destTrackPartIndices.includes(2)
                        ? setDestTrackPartIndices(destTrackPartIndices.filter(i => i !== 2))
                        : setDestTrackPartIndices([...destTrackPartIndices, 2].sort((a, b) => a - b))
                      )}
                      disabled={sourcePartIndex === -1}
                      title={sourcePartIndex === -1 ? "Synced with source All selection" : "Part 3"}
                    >
                      3
                    </button>
                  </div>
                </div>
              </div>
              {/* Pattern selector for copy_tracks destination (only when mode includes pattern triggers) */}
              {copyTrackMode !== "part_params" && (
                <div className="tools-field">
                  <label>Pattern</label>
                  <div className={`tools-multi-select banks-stacked ${copyTrackSourcePatternIndex === -1 ? "disabled" : ""}`}>
                    <div className="tools-track-row-buttons">
                      {[0, 1, 2, 3, 4, 5, 6, 7].map((idx) => (
                        <button
                          key={idx}
                          className={`tools-multi-btn pattern-btn ${copyTrackDestPatternIndices.includes(idx) || copyTrackDestPatternIndices.length === 0 ? "selected" : ""}`}
                          onClick={() => {
                            if (copyTrackSourcePatternIndex === -1) return;
                            if (copyTrackDestPatternIndices.length === 0) {
                              // Was "All" → select only this one
                              setCopyTrackDestPatternIndices([idx]);
                            } else if (copyTrackDestPatternIndices.includes(idx)) {
                              const remaining = copyTrackDestPatternIndices.filter(i => i !== idx);
                              setCopyTrackDestPatternIndices(remaining.length === 0 ? [] : remaining);
                            } else {
                              setCopyTrackDestPatternIndices([...copyTrackDestPatternIndices, idx].sort((a, b) => a - b));
                            }
                          }}
                          disabled={copyTrackSourcePatternIndex === -1}
                          title={copyTrackSourcePatternIndex === -1 ? "Synced with source All selection" : `Pattern ${idx + 1}`}
                        >
                          {idx + 1}
                        </button>
                      ))}
                    </div>
                    <div className="tools-track-row-buttons">
                      {[8, 9, 10, 11, 12, 13, 14, 15].map((idx) => (
                        <button
                          key={idx}
                          className={`tools-multi-btn pattern-btn ${copyTrackDestPatternIndices.includes(idx) || copyTrackDestPatternIndices.length === 0 ? "selected" : ""}`}
                          onClick={() => {
                            if (copyTrackSourcePatternIndex === -1) return;
                            if (copyTrackDestPatternIndices.length === 0) {
                              setCopyTrackDestPatternIndices([idx]);
                            } else if (copyTrackDestPatternIndices.includes(idx)) {
                              const remaining = copyTrackDestPatternIndices.filter(i => i !== idx);
                              setCopyTrackDestPatternIndices(remaining.length === 0 ? [] : remaining);
                            } else {
                              setCopyTrackDestPatternIndices([...copyTrackDestPatternIndices, idx].sort((a, b) => a - b));
                            }
                          }}
                          disabled={copyTrackSourcePatternIndex === -1}
                          title={copyTrackSourcePatternIndex === -1 ? "Synced with source All selection" : `Pattern ${idx + 1}`}
                        >
                          {idx + 1}
                        </button>
                      ))}
                    </div>
                    <div className="tools-select-actions">
                      <button
                        className={`tools-multi-btn pattern-btn tools-select-all ${copyTrackDestPatternIndices.length === 0 ? "selected" : ""}`}
                        onClick={() => {
                          if (copyTrackSourcePatternIndex === -1) return;
                          setCopyTrackDestPatternIndices([]);
                        }}
                        disabled={copyTrackSourcePatternIndex === -1}
                        title={copyTrackSourcePatternIndex === -1 ? "Synced with source All selection" : "All patterns"}
                      >
                        All
                      </button>
                    </div>
                  </div>
                </div>
              )}
            </>
          )}

          {/* Sample slot destination for copy_sample_slots */}
          {operation === "copy_sample_slots" && (
            <div className="tools-field">
              <label className="tools-label-with-warning">
                Slots
                {sourceSampleIndices.length + destSampleStart > 128 && (
                  <span
                    className="tools-warning-badge"
                    title="The selected slot range exceeds the maximum of 128 slots. Some slots will not be copied."
                  >
                    Some slots will overflow
                  </span>
                )}
              </label>
              <div className="tools-slot-selector">
                <div className="tools-slot-header">
                  <div className="tools-slot-range-display">
                    <input
                      type="text"
                      inputMode="numeric"
                      pattern="[0-9]*"
                      className="tools-slot-value-input"
                      defaultValue={destSampleStart + 1}
                      key={`dest-from-${destSampleStart}`}
                      title="Starting destination slot"
                      onBlur={(e) => {
                        let val = parseInt(e.target.value, 10);
                        if (isNaN(val) || val < 1) val = 1;
                        if (val > 128) val = 128;
                        e.target.value = String(val);
                        setDestSampleStart(val - 1);
                      }}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.currentTarget.blur();
                        }
                      }}
                    />
                    <span className="tools-slot-separator">–</span>
                    <span className="tools-slot-value-display" title="Ending destination slot (based on source count)">{Math.min(128, destSampleStart + sourceSampleIndices.length)}</span>
                  </div>
                  <div className="tools-slot-count" title={`Effective slots to copy${Math.min(sourceSampleIndices.length, 128 - destSampleStart) < sourceSampleIndices.length ? ` (${sourceSampleIndices.length - Math.min(sourceSampleIndices.length, 128 - destSampleStart)} will overflow)` : ''}`}>
                    <span className="tools-slot-count-number">{Math.min(sourceSampleIndices.length, 128 - destSampleStart)}</span>
                    <span className="tools-slot-count-label">slot{Math.min(sourceSampleIndices.length, 128 - destSampleStart) !== 1 ? 's' : ''}</span>
                  </div>
                  <button
                    type="button"
                    className="tools-slot-all-btn"
                    onClick={() => {
                      setDestSampleStart(0);
                    }}
                    title="Reset destination to start at slot 1"
                  >
                    Reset
                  </button>
                </div>
                <div className="tools-dual-range-slider tools-single-range">
                  <input
                    type="range"
                    className="tools-dual-range-input"
                    min="1"
                    max="128"
                    value={destSampleStart + 1}
                    onChange={(e) => {
                      setDestSampleStart(Math.max(0, Math.min(127, Number(e.target.value) - 1)));
                    }}
                  />
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
      )}

      {/* Fix Missing Samples Panel */}
      {operation === "fix_missing_samples" && (
        <div className="tools-fix-missing-layout">
          {/* Description pane — same as tools-description-pane used by other operations */}
          <div className="tools-description-pane">
            <p>Scans for missing audio files in the project directory, the Audio Pool and other projects within same Set. If any files are still not found, the user is prompted to choose specific locations to search.</p>
          </div>

          {/* Options panel */}
          {missingSamples.length > 0 && (
            <div className="tools-options-panel">
              <h3>Options</h3>

              {/* Pool option — only when audio pool exists */}
              {audioPoolStatus?.exists && (
                <div className="tools-field">
                  <label>When samples are found in Audio Pool</label>
                  <div className="tools-toggle-group">
                    <button
                      type="button"
                      className={`tools-toggle-btn ${poolOption === "use_from_pool" ? "selected" : ""}`}
                      onClick={() => setPoolOption("use_from_pool")}
                      title="Update Sample Slots to reference audio files from Audio Pool directory (../AUDIO/)"
                    >
                      Use from Pool
                    </button>
                    <button
                      type="button"
                      className={`tools-toggle-btn ${poolOption === "copy_to_project" ? "selected" : ""}`}
                      onClick={() => setPoolOption("copy_to_project")}
                      title="Copy audio files from Audio Pool into the project root directory"
                    >
                      Copy to Project
                    </button>
                  </div>
                </div>
              )}

              {/* Other project option — only when project is in a Set (has AUDIO dir) */}
              {audioPoolStatus?.exists && (
                <div className="tools-field">
                  <label>When samples are found in another project of Set</label>
                  <div className="tools-toggle-group">
                    <button
                      type="button"
                      className={`tools-toggle-btn ${otherProjectOption === "copy_to_project" ? "selected" : ""}`}
                      onClick={() => setOtherProjectOption("copy_to_project")}
                      title="Copy audio files from found projects path into the project root directory"
                    >
                      Copy to Project
                    </button>
                    <button
                      type="button"
                      className={`tools-toggle-btn ${otherProjectOption === "move_to_pool" ? "selected" : ""}`}
                      onClick={() => setOtherProjectOption("move_to_pool")}
                      title={`Move audio files to Audio Pool directory (../AUDIO/) and update Sample Slots for all projects that reference them`}
                    >
                      Move to Pool
                    </button>
                  </div>
                </div>
              )}

              {/* Auto-apply option — always visible */}
              <div className="tools-field tools-checkbox">
                <label title="Show the review screen before applying changes when all missing samples are found">
                  <input
                    type="checkbox"
                    checked={!skipReview}
                    onChange={(e) => setSkipReview(!e.target.checked)}
                  />
                  Review before applying changes
                </label>
              </div>
            </div>
          )}

          {/* Status pane */}
          <div className="tools-fix-status-panel">
            <h3>Status</h3>
            {loadingMissingSamples ? (
              <div className="tools-fix-status loading">
                <span className="loading-spinner-small"></span>
                <span>Scanning sample slots...</span>
              </div>
            ) : missingSamples.length === 0 ? (
              <div className="tools-fix-status all-good">
                <div className="tools-fix-status-count">0</div>
                <div className="tools-fix-status-label">missing sample files - All Sample Slots reference existing files</div>
              </div>
            ) : (
              <button
                className="tools-missing-files-summary"
                onClick={() => setShowMissingSamplesListModal(true)}
                title="Click to view missing samples list"
              >
                <span className="tools-fix-status-count">{missingSamples.length}</span>
                {" "}missing sample file{missingSamples.length !== 1 ? "s" : ""}
                <span className="tools-fix-status-detail">
                  {" - "}{missingSamples.filter(s => s.slot_type === "flex" || s.slot_type === "both").length} Flex,{" "}
                  {missingSamples.filter(s => s.slot_type === "static" || s.slot_type === "both").length} Static
                  {missingSamples.filter(s => s.slot_type === "both").length > 0 &&
                    ` (${missingSamples.filter(s => s.slot_type === "both").length} in both)`}
                </span>
              </button>
            )}
          </div>

          {/* Execute button */}
          {missingSamples.length > 0 && (
            <div className="tools-actions">
              <button
                className="tools-execute-btn"
                onClick={() => setShowFixModal(true)}
                disabled={loadingMissingSamples}
              >
                <i className="fas fa-wrench"></i>
                Execute
              </button>
            </div>
          )}
        </div>
      )}

      {/* Fix Project Samples Panel */}
      {operation === "fix_project_samples" && (
        <div className="tools-fix-missing-layout">
          <div className="tools-description-pane">
            <p>
              Scans Project for files that don't conform to Elektron's specification
                (wrong sample rate, bit depth, format, or a non-standard header).<br />
              Handles audio files referenced by Sample Slots. Optionally also scans
              this project's own directory for other, un-referenced audio files.<br />
              Execute converts audio files in place and updates all references.
            </p>
          </div>

          {(loadingProjectSamples || referencedIncompatible.length > 0 || unreferencedIncompatible.length > 0) && (
            <div className="tools-options-panel">
              <h3>Options</h3>
              <div className="tools-field tools-checkbox">
                <label title="Show the review screen listing planned conversions before applying them">
                  <input
                    type="checkbox"
                    checked={!skipProjectReview}
                    onChange={(e) => setSkipProjectReview(!e.target.checked)}
                  />
                  Review before applying changes
                </label>
              </div>
              <div className="tools-field tools-checkbox">
                <label title="Also scan this project's own directory for incompatible audio files that aren't referenced by any sample slot">
                  <input
                    type="checkbox"
                    checked={includeUnreferenced}
                    onChange={(e) => setIncludeUnreferenced(e.target.checked)}
                  />
                  Include un-referenced samples of project
                </label>
              </div>
            </div>
          )}

          <div className="tools-fix-status-panel">
            <h3>Status</h3>
            {loadingProjectSamples ? (
              <div className="tools-fix-status loading">
                <span className="loading-spinner-small"></span>
                <span>Scanning project samples... {projectScanProgress}%</span>
              </div>
            ) : projectIncompatibleFiles.length === 0 ? (
              <div className="tools-fix-status all-good">
                <div className="tools-fix-status-count">0</div>
                <div className="tools-fix-status-label">incompatible audio files - this project's samples can all be played by the Octatrack</div>
              </div>
            ) : (
              <button
                className="tools-missing-files-summary"
                onClick={() => setShowProjectIncompatibleListModal(true)}
                title="Click to view the incompatible files list"
              >
                <span className="tools-fix-status-count">{projectIncompatibleFiles.length}</span>
                {" "}incompatible audio file{projectIncompatibleFiles.length !== 1 ? "s" : ""}
                <span className="tools-fix-status-detail">{" - "}of {projectScanTotal} scanned</span>
              </button>
            )}
          </div>

          {projectIncompatibleFiles.length > 0 && (
            <div className="tools-actions">
              <button
                className="tools-execute-btn"
                onClick={() => setShowFixProjectModal(true)}
                disabled={loadingProjectSamples}
              >
                <i className="fas fa-wrench"></i>
                Execute
              </button>
            </div>
          )}
        </div>
      )}

      {/* Purge Project Samples Panel */}
      {operation === "purge_project_samples" && (
        <div className="tools-fix-missing-layout">
          <div className="tools-description-pane">
            <p>
              Scans this project's directory for audio files not referenced
              anywhere in Sample Slots (machine assignment, p-lock, or a
              loaded slot). Moves them into a chosen folder or deletes them
              (to the Trash Bin), and/or clears slots nothing ever triggers.
            </p>
          </div>

          <div className="tools-options-panel">
            <h3>Options</h3>
            <div className="tools-field">
              <div className="tools-toggle-group">
                <button
                  type="button"
                  className={`tools-toggle-btn ${purgeScope === 'files' ? 'selected' : ''}`}
                  onClick={() => setPurgeScope('files')}
                  title="Only remove audio files this project never references. Sample slots are left exactly as they are."
                >
                  Unused audio files
                </button>
                <button
                  type="button"
                  className={`tools-toggle-btn ${purgeScope === 'slots' ? 'selected' : ''}`}
                  onClick={() => setPurgeScope('slots')}
                  title="Only empty sample slots that have a file loaded but are never triggered. No file is deleted or moved."
                >
                  Unused sample slots
                </button>
                <button
                  type="button"
                  className={`tools-toggle-btn ${purgeScope === 'both' ? 'selected' : ''}`}
                  onClick={() => setPurgeScope('both')}
                  title="Clear unused slots and remove the files that leaves unreferenced, in one run"
                >
                  Both
                </button>
              </div>
            </div>
            {/* Stacked, unlike the Audio Pool tool: there is no scope checkbox
                here for "Exclude backups/" to qualify, so pairing them on one
                row only implied a relationship that does not exist. */}
            <div className="tools-field tools-checkbox">
              <label title={`Show the review screen listing planned changes before applying them${purgeMode === 'delete' ? ' - Required when deleting files' : ''}`}>
                <input
                  type="checkbox"
                  checked={purgeMode === 'delete' ? true : purgeReviewBeforeApply}
                  disabled={purgeMode === 'delete'}
                  onChange={(e) => setPurgeReviewBeforeApply(e.target.checked)}
                />
                Review before applying changes
              </label>
            </div>
            {purgesFiles && (
              <div className="tools-field tools-checkbox">
                <label className="exclude-backups-toggle" data-on={excludeBackups} title="Leave this project's backups/ directory out of the unused audio files scan">
                  <input type="checkbox" checked={excludeBackups} onChange={(e) => setExcludeBackups(e.target.checked)} />
                  Exclude backups/ directory
                </label>
              </div>
            )}
            {purgesFiles && (
            <div className="tools-field">
              <label>Action</label>
              <div className="tools-toggle-group">
                <button
                  type="button"
                  className={`tools-toggle-btn ${purgeMode === 'delete' ? 'selected' : ''}`}
                  onClick={() => setPurgeMode('delete')}
                  title="Send unused files to the OS Trash Bin - recoverable there until you empty it"
                >
                  Delete files
                </button>
                <button
                  type="button"
                  className={`tools-toggle-btn ${purgeMode === 'move' ? 'selected' : ''}`}
                  onClick={() => setPurgeMode('move')}
                  title="Move unused files into a folder of your choice instead of deleting them"
                >
                  Move files to folder
                </button>
              </div>
            </div>
            )}
            {purgesFiles && purgeMode === 'move' && (
              <div className="tools-field">
                <button
                  type="button"
                  className="tools-project-selector-btn"
                  onContextMenu={(e) => {
                    if (!purgeDestination) return;
                    e.preventDefault();
                    e.stopPropagation();
                    setDestMenu({ x: e.clientX, y: e.clientY, path: purgeDestination });
                  }}
                  title="Browse..."
                  onClick={async () => {
                    const selected = await open({ directory: true, multiple: false, title: 'Select destination folder' });
                    if (typeof selected === 'string') setPurgeDestination(selected);
                  }}
                >
                  <span className="tools-destination-path">{purgeDestination || 'Choose a destination folder...'}</span>
                  <span className="tools-destination-browse-label">
                    <i className="fas fa-folder-open"></i>
                    Browse
                  </span>
                </button>
              </div>
            )}
          </div>

          <div className="tools-fix-status-panel">
            <h3>Status</h3>
            {purgeScanLoading ? (
              <div className="tools-fix-status loading">
                <span className="loading-spinner-small"></span>
                <span>Scanning project samples... {purgeScanProgress}%</span>
              </div>
            ) : !purgeHasWork ? (
              <div className="tools-fix-status all-good">
                <div className="tools-fix-status-count">0</div>
                <div className="tools-fix-status-label">
                  {purgesFiles ? "unused audio files - every sample in this project is referenced" : "unused sample slots - every loaded slot is triggered"}
                </div>
              </div>
            ) : (
              <button className="tools-missing-files-summary" onClick={() => setShowPurgeListModal(true)} title="Click to view the full list">
                {purgePlan.length > 0 && (
                  <>
                    <span className="tools-fix-status-count">{purgeUnusedFileCount}</span>
                    {" "}unused audio file{purgeUnusedFileCount !== 1 ? "s" : ""} to purge
                    {purgeFreedBySlotClearing > 0 && (
                      <span className="tools-fix-status-detail" title="These files are still referenced today by a slot that never triggers them. Clearing those slots is what frees them.">
                        {" "}({purgeFreedBySlotClearing} freed by clearing slots)
                      </span>
                    )}
                    {/* The non-audio tail trails the scanned total: it is not part of
                        what was scanned, just what rides along when the findings go. */}
                    {purgeNonAudioCount > 0 && (
                      <span className="tools-fix-status-other">{" + "}{purgeNonAudioCount} related file{purgeNonAudioCount !== 1 ? "s" : ""}</span>
                    )}
                  </>
                )}
                {purgePlan.length > 0 && purgeSlotClearCount > 0 && <br />}
                {purgeSlotClearCount > 0 && (
                  <span className="tools-fix-status-slots" title="Slots with a sample loaded that no machine assignment or p-lock ever triggers. Their sample file is only removed too when it lives in this project - a file in the Audio Pool is left alone.">
                    <span className="tools-fix-status-count">{purgeSlotClearCount}</span>
                    {" "}unused sample slot assignment{purgeSlotClearCount !== 1 ? "s" : ""} to clear
                  </span>
                )}
                {/* The scanned total is what was looked AT, not part of what will
                    be purged - it reads as a qualifier of the count above when
                    tacked onto the same line. */}
                {purgesFiles && purgeScanTotal !== null && (
                  <>
                    <br />
                    <span className="tools-fix-status-detail">
                      {purgeScanTotal} file{purgeScanTotal !== 1 ? "s" : ""} scanned in total in project directory
                    </span>
                  </>
                )}
              </button>
            )}
          </div>

          {purgeHasWork && (
            <div className="tools-actions">
              <button
                className="tools-execute-btn"
                onClick={() => setShowPurgeModal(true)}
                disabled={purgeScanLoading || (purgesFiles && purgeMode === 'move' && purgeDestination.trim() === '')}
                title={purgesFiles && purgeMode === 'move' && purgeDestination.trim() === '' ? 'Choose a destination folder first' : undefined}
              >
                <i className="fas fa-trash"></i>
                Execute
              </button>
            </div>
          )}
        </div>
      )}

      {/* Execute Button */}
      {operation !== "fix_missing_samples" && operation !== "fix_project_samples" && operation !== "purge_project_samples" && operation !== "clear_project" && operation !== "export_import" && (
      <div className="tools-actions">
        <button
          className="tools-execute-btn"
          onClick={executeOperation}
          disabled={isExecuting || (operation === "copy_bank" && sourceBankIndices.length === 0) || (operation === "copy_bank" && destBankIndices.length === 0) || (operation === "copy_bank" && sourceBankIndices.length > 1 && destBankIndices.length !== sourceBankIndices.length) || (operation === "copy_bank" && copySamples && slotValidation !== null && !slotValidation.is_valid) || (operation === "copy_bank" && copySamples && slotValidation !== null && slotValidation.flex_memory_warning !== null) || (operation === "copy_scenes" && sourceBankIndex === -1) || (operation === "copy_scenes" && sourceSceneIndices.length === 0) || (operation === "copy_scenes" && sceneDestBankIndices.length === 0) || (operation === "copy_scenes" && sceneDestPartIndices.length === 0) || (operation === "copy_scenes" && destSceneIndices.length === 0) || (operation === "copy_scenes" && sourceSceneIndices.length > 1 && destSceneIndices.length !== sourceSceneIndices.length) || (operation === "copy_parts" && sourceBankIndex === -1) || (operation === "copy_parts" && destPartBankIndices.length === 0) || (operation === "copy_parts" && sourcePartIndices.length === 0) || (operation === "copy_parts" && destPartIndices.length === 0) || (operation === "copy_tracks" && sourceBankIndex === -1) || (operation === "copy_tracks" && sourceTrackIndices.length === 0) || (operation === "copy_tracks" && sourcePartIndex === -2) || (operation === "copy_tracks" && destTrackBankIndices.length === 0) || (operation === "copy_tracks" && destTrackIndices.length === 0) || (operation === "copy_tracks" && sourcePartIndex !== -1 && destTrackPartIndices.length === 0) || (operation === "copy_patterns" && sourceBankIndex === -1) || (operation === "copy_patterns" && sourcePatternIndices.length === 0) || (operation === "copy_patterns" && destPatternBankIndices.length === 0) || (operation === "copy_patterns" && destPatternIndices.length === 0) || (operation === "copy_patterns" && sourcePatternIndices.length > 1 && destPatternIndices.length !== sourcePatternIndices.length) || (operation === "copy_patterns" && partAssignmentMode === "select_specific" && destPart === -1) || (operation === "copy_patterns" && trackMode === "specific" && patternsTrackIndices.length === 0) || (operation === "copy_sample_slots" && sourceSampleIndices.length + destSampleStart > 128) || (operation === "copy_sample_slots" && !copyAssignments && !copyAttributes) || (operation === "copy_sample_slots" && copyAttributes && selectedAttributes.length === 0 && !copyAssignments)}
          title={
            isExecuting ? "Operation in progress..." :
            (operation === "copy_bank" && sourceBankIndices.length === 0 && destBankIndices.length === 0) ? "Select source and destination banks" :
            (operation === "copy_bank" && sourceBankIndices.length === 0) ? "Select a source bank" :
            (operation === "copy_bank" && destBankIndices.length === 0) ? "Select at least one destination bank" :
            (operation === "copy_bank" && sourceBankIndices.length > 1 && destBankIndices.length !== sourceBankIndices.length) ? `Select ${sourceBankIndices.length} destination banks, one per source bank` :
            (operation === "copy_bank" && copySamples && slotValidation !== null && !slotValidation.is_valid) || (operation === "copy_bank" && copySamples && slotValidation !== null && slotValidation.flex_memory_warning !== null) ? (slotValidation.error_message || "Not enough free slots in destination project") :
            (operation === "copy_scenes" && sourceBankIndex === -1) ? "Select a source bank" :
            (operation === "copy_scenes" && sourceSceneIndices.length === 0) ? "Select at least one scene to copy" :
            (operation === "copy_scenes" && sceneDestBankIndices.length === 0) ? "Select at least one destination bank" :
            (operation === "copy_scenes" && sceneDestPartIndices.length === 0) ? "Select at least one destination part" :
            (operation === "copy_scenes" && destSceneIndices.length === 0) ? "Select where the scenes should land" :
            (operation === "copy_scenes" && sourceSceneIndices.length > 1 && destSceneIndices.length !== sourceSceneIndices.length) ? `Select ${sourceSceneIndices.length} destination scenes, one per scene copied` :
            (operation === "copy_parts" && sourceBankIndex === -1 && destPartBankIndices.length === 0) ? "Select source and destination banks" :
            (operation === "copy_parts" && sourceBankIndex === -1) ? "Select a source bank" :
            (operation === "copy_parts" && destPartBankIndices.length === 0) ? "Select at least one destination bank" :
            (operation === "copy_parts" && sourcePartIndices.length === 0 && destPartIndices.length === 0) ? "Select source and destination parts" :
            (operation === "copy_parts" && sourcePartIndices.length === 0) ? "Select a source part" :
            (operation === "copy_parts" && destPartIndices.length === 0) ? "Select at least one destination part" :
            (operation === "copy_tracks" && sourceBankIndex === -1 && destTrackBankIndices.length === 0) ? "Select source and destination banks" :
            (operation === "copy_tracks" && sourceBankIndex === -1) ? "Select a source bank" :
            (operation === "copy_tracks" && destTrackBankIndices.length === 0) ? "Select at least one destination bank" :
            (operation === "copy_tracks" && sourceTrackIndices.length === 0 && destTrackIndices.length === 0) ? "Select source and destination tracks" :
            (operation === "copy_tracks" && sourceTrackIndices.length === 0) ? "Select a source track" :
            (operation === "copy_tracks" && destTrackIndices.length === 0) ? "Select at least one destination track" :
            (operation === "copy_tracks" && sourcePartIndex === -2 && destTrackPartIndices.length === 0) ? "Select source and destination parts" :
            (operation === "copy_tracks" && sourcePartIndex === -2) ? "Select a source part" :
            (operation === "copy_tracks" && sourcePartIndex !== -1 && destTrackPartIndices.length === 0) ? "Select at least one destination part" :
            (operation === "copy_patterns" && sourceBankIndex === -1 && destPatternBankIndices.length === 0) ? "Select source and destination banks" :
            (operation === "copy_patterns" && sourceBankIndex === -1) ? "Select a source bank" :
            (operation === "copy_patterns" && destPatternBankIndices.length === 0) ? "Select at least one destination bank" :
            (operation === "copy_patterns" && sourcePatternIndices.length === 0 && destPatternIndices.length === 0) ? "Select source and destination patterns" :
            (operation === "copy_patterns" && sourcePatternIndices.length === 0) ? "Select a source pattern" :
            (operation === "copy_patterns" && destPatternIndices.length === 0) ? "Select at least one destination pattern" :
            (operation === "copy_patterns" && sourcePatternIndices.length > 1 && destPatternIndices.length !== sourcePatternIndices.length) ? `Select ${sourcePatternIndices.length} destination patterns, one per source pattern` :
            (operation === "copy_patterns" && partAssignmentMode === "select_specific" && destPart === -1) ? "Select a destination part" :
            (operation === "copy_patterns" && trackMode === "specific" && patternsTrackIndices.length === 0) ? "Select at least one track" :
            (operation === "copy_sample_slots" && sourceSampleIndices.length + destSampleStart > 128) ? "Destination slot range overflows beyond slot 128. Adjust source range or destination slots." :
            (operation === "copy_sample_slots" && !copyAssignments && !copyAttributes) ? "Select at least one of Sample Assignments or Sample Attributes to copy" :
            (operation === "copy_sample_slots" && copyAttributes && selectedAttributes.length === 0 && !copyAssignments) ? "Select at least one attribute or enable Sample Assignments" :
            undefined
          }
        >
          {isExecuting ? (
            <>
              <span className="loading-spinner-small"></span>
              Processing
            </>
          ) : (
            <>
              <i className="fas fa-copy"></i>
              Execute
            </>
          )}
        </button>

        {showProgress && (
          <div className="modal-overlay">
            <div className="modal-content" onClick={(e) => e.stopPropagation()}>
              <div className="modal-header">
                <h3>
                  <span className="loading-spinner-small"></span>
                  Processing
                </h3>
              </div>
              <div className="modal-body">
                <p>{executingDetails}</p>
              </div>
            </div>
          </div>
        )}
      </div>
      )}

      {/* Status Modal */}
      {statusMessage && (
        <div className="modal-overlay" onClick={() => setStatusMessage("")}>
          <div className={`modal-content ${statusType === "error" ? "error-modal" : statusType === "success" ? "success-modal" : ""}`} onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h3>
                {statusType === "success" && <i className="fas fa-check-circle"></i>}
                {statusType === "error" && <i className="fas fa-exclamation-circle"></i>}
                {statusType === "info" && <i className="fas fa-info-circle"></i>}
                {statusType === "success" ? "Success" : statusType === "error" ? "Error" : "Info"}
              </h3>
              <button className="modal-close" onClick={() => setStatusMessage("")}>×</button>
            </div>
            <div className="modal-body">
              <p>{statusMessage}</p>
            </div>
          </div>
        </div>
      )}

      {/* Project Selector Modal - same picker for both panes */}
      {showProjectSelector && (
        <ProjectSelectorModal
          title={showProjectSelector === "source" ? "Select Source Project" : "Select Destination Project"}
          value={showProjectSelector === "source" ? sourceProject : destProject}
          onSelect={(path) => {
            if (showProjectSelector === "source") setSourceProject(path);
            else setDestProject(path);
            setShowProjectSelector(null);
          }}
          onClose={() => setShowProjectSelector(null)}
          currentProjectPath={projectPath}
          currentProjectName={projectName}
          locations={locations}
          standaloneProjects={standaloneProjects}
          browsedProjects={browsedProjects}
          isManualBrowseOpen={isManualBrowseOpen}
          setIsManualBrowseOpen={setIsManualBrowseOpen}
          onRescan={handleRescan}
          onBrowse={handleBrowse}
          isScanning={isScanning}
          onCreateProject={showProjectSelector === "dest"
            ? (setPath, setName) => setCreateModalTarget({ setPath, setName })
            : undefined}
          onCreateElsewhere={showProjectSelector === "dest" ? handleCreateElsewhere : undefined}
        />
      )}

      {/* Create Project Modal (from destination selector) */}
      {createModalTarget && (
        <CreateProjectModal
          setPath={createModalTarget.setPath}
          setName={createModalTarget.setName}
          existingNames={
            // Only known for Sets we have scanned; for a hand-picked folder the
            // backend's own "already exists" check is the safety net.
            locations
              .flatMap((l) => l.sets)
              .find((s) => s.path === createModalTarget.setPath)?.projects.map((p) => p.name) ?? []
          }
          onConfirm={async (name) => {
            try {
              const newPath = await invoke<string>('create_project', { setPath: createModalTarget.setPath, name });
              // A project made outside every known Set is invisible to a rescan,
              // so list it alongside the manually browsed ones.
              setBrowsedProjects((prev) =>
                prev.some((p) => p.path === newPath) ? prev : [...prev, { name, path: newPath }]);
              // Rescan to pick up the new project
              const result = await invoke<ScanResult>("scan_devices");
              const sortedLocations = [...result.locations].sort(compareLocations);
              setLocations(sortedLocations);
              setStandaloneProjects([...result.standalone_projects].sort((a, b) => naturalCompare(a.name, b.name)));
              // Auto-select the new project as destination
              setDestProject(newPath);
              setShowProjectSelector(null);
            } catch (err) {
              alert(`Create failed: ${err}`);
            }
            setCreateModalTarget(null);
          }}
          onCancel={() => setCreateModalTarget(null)}
        />
      )}

      {/* Missing Samples List Modal */}
      {showMissingSamplesListModal && (
        <MissingSamplesListModal
          missingSamples={missingSamples}
          onClose={() => setShowMissingSamplesListModal(false)}
        />
      )}

      {/* Fix Missing Samples Modal */}
      {showFixModal && operation === "fix_missing_samples" && (
        <FixMissingSamplesModal
          projectPath={projectPath}
          projectName={projectName}
          missingSamples={missingSamples}
          poolOption={poolOption}
          otherProjectOption={otherProjectOption}
          hasAudioPool={audioPoolStatus?.exists ?? false}
          skipReview={skipReview}
          onClose={() => setShowFixModal(false)}
          onApplied={() => {
            // Reload missing samples list
            invoke<MissingSample[]>("list_missing_samples", { projectPath })
              .then(setMissingSamples)
              .catch(() => setMissingSamples([]));
            if (onProjectRefresh) onProjectRefresh();
          }}
        />
      )}

      {/* Project Incompatible Samples List Modal */}
      {showProjectIncompatibleListModal && (
        <ProjectIncompatibleListModal
          projectPath={projectPath}
          files={projectIncompatibleFiles}
          usageMap={projectFilesUsageMap}
          usageLoading={usageLoading}
          onClose={() => setShowProjectIncompatibleListModal(false)}
        />
      )}

      {/* Fix Project Samples Modal */}
      {showFixProjectModal && operation === "fix_project_samples" && (
        <FixProjectFilesModal
          projectPath={projectPath}
          files={projectIncompatibleFiles}
          skipReview={skipProjectReview}
          usageMap={projectFilesUsageMap}
          usageLoading={usageLoading}
          onClose={() => setShowFixProjectModal(false)}
          onFixed={(_res: PoolFixResult) => {
            if (audioPoolStatus?.exists && audioPoolStatus.path) invalidatePoolUsage(audioPoolStatus.path);
            if (onProjectRefresh) onProjectRefresh();
          }}
        />
      )}

      {/* Unused Project Samples List Modal */}
      {destMenu && (
        <PathContextMenu
          menu={destMenu}
          onClose={() => setDestMenu(null)}
          copyLabel={destMenu.isDirectory ? 'Copy path to clipboard' : undefined}
        />
      )}
      {showPurgeListModal && (
        <PurgeUnusedListModal units={purgePlan} scope="project" slotsToClear={purgeSlotList} actionVerb={purgesFiles ? (purgeMode === "delete" ? "Delete" : "Move") : null} onClose={() => setShowPurgeListModal(false)} />
      )}

      {/* Purge Project Samples Modal */}
      {showPurgeModal && operation === "purge_project_samples" && (
        <PurgeFilesModal
          scope="project"
          scopePath={projectPath}
          units={purgePlan}
          // A slots-only run must not carry a move destination: the backend
          // validates it as an absolute path even for an empty plan.
          mode={!purgesFiles || purgeMode === 'delete' ? 'delete' : { destinationDir: purgeDestination }}
          skipReview={purgesFiles && purgeMode === 'move' && !purgeReviewBeforeApply}
          slotsToClear={purgeSlotList}
          onClose={() => setShowPurgeModal(false)}
          onPurged={() => {
            setPurgeRescanKey(k => k + 1);
            if (audioPoolStatus?.exists && audioPoolStatus.path) invalidatePoolUsage(audioPoolStatus.path);
            if (onProjectRefresh) onProjectRefresh();
          }}
          runPurge={(plan, destinationDir, transferId) => invoke('purge_project_files', {
            projectPath,
            plan,
            clearUnusedSlots,
            destinationDir,
            transferId,
          })}
        />
      )}
    </div>
  );
}

export default ToolsPanel;
