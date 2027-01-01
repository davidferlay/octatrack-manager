import { useState, useEffect, useTransition, useCallback, useRef } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { invoke } from "@tauri-apps/api/core";
import type { ProjectMetadata, Bank, PartsDataResponse, SampleSlotUsage } from "../context/ProjectsContext";
import { BankSelector, ALL_BANKS, formatBankName } from "../components/BankSelector";
import { useWriteHistory, WriteHistoryControls, type WriteHistory } from "../components/WriteHistoryControls";
import { TrackSelector, ALL_AUDIO_TRACKS, ALL_MIDI_TRACKS } from "../components/TrackSelector";
import { ScenesPanel, ScenesResponse } from "../components/ScenesPanel";
import { SampleSlotsTable } from "../components/SampleSlotsTable";
import PartsPanel from "../components/PartsPanel";
import ToolsPanel from "../components/ToolsPanel";
import { OverwriteModal } from "../components/OverwriteModal";
import { TransferProgressPanel } from "../components/TransferProgressPanel";
import { useAudioPoolTransfer, type CopiedFile } from "../hooks/useAudioPoolTransfer";
import { invalidatePoolUsage } from "../hooks/usePoolUsage";
import { WriteStatus, IDLE_STATUS, writeStatus } from "../types/writeStatus";
import { TrackBadge } from "../components/TrackBadge";
import { ScrollToTop } from "../components/ScrollToTop";
import { Version } from "../components/Version";
import { ShortcutsButton } from "../components/ShortcutsButton";
import { formatMixerLevel, formatMetronomePitch, formatPcChannel, formatTempo } from "../utils/format";
import { maxReserveSeconds } from "../utils/flexMemory";
import { isModalOpen, useEscapeClose } from "../hooks/useEscapeClose";
import { paramLocation } from "../utils/partLocks";
import { carryUsage } from "../utils/slotMoves";
import type { PatternEdit } from "../utils/patternSettings";
import type { Clip, CopyWhat } from "../utils/patternClipboard";
import { PatternsPanel, usePatternsView } from "../components/PatternsPanel";
import "../App.css";

// Most type definitions are now imported from ProjectsContext via Bank and ProjectMetadata types


// TrackInfo, Pattern, Part, and Bank interfaces are imported from ProjectsContext via Bank type

type TabType = "overview" | "parts" | "scenes" | "patterns" | "tracks" | "static-slots" | "flex-slots" | "tools";


/** What a project file holds, from its name (bank03.work, arr08.work...). */
function workFileLabel(file: string): string {
  const number = Number(file.replace(/\D/g, ''));
  if (file.startsWith('bank')) return `Bank ${String.fromCharCode(64 + number)}`;
  if (file.startsWith('arr')) return `Arrangement ${number}`;
  return file.startsWith('markers') ? 'Sample slot markers' : 'Project settings and sample slots';
}

export function ProjectDetail() {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const projectPath = searchParams.get("path");
  const projectName = searchParams.get("name");
  // Set when this project was opened from an Audio Pool page usage link, so the
  // back button returns there instead of to the project list - the mirror of the
  // Audio Pool page's own "Back to project" when opened from a Sample Slots pane.
  const fromPool = searchParams.get("fromPool");
  const fromSet = searchParams.get("fromSet") || "";
  // ?slot= from the same link: the slot tab named by ?tab= opens with this row
  // selected and scrolled to, so the sample the user clicked is right there. It is
  // tied to that one tab, so switching to the other pool does not select a slot
  // that merely shares the number.
  const slotParam = Number(searchParams.get("slot")) || null;
  const focusFlexSlotId = searchParams.get("tab") === "flex-slots" ? slotParam : null;
  const focusStaticSlotId = searchParams.get("tab") === "static-slots" ? slotParam : null;

  const [metadata, setMetadata] = useState<ProjectMetadata | null>(null);
  const [banks, setBanks] = useState<Bank[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [loadedBankIndices, setLoadedBankIndices] = useState<Set<number>>(new Set());
  const [failedBankIndices, setFailedBankIndices] = useState<Map<number, string>>(new Map()); // bank index -> error message
  const [allBanksLoaded, setAllBanksLoaded] = useState(false);
  const [loadingStatus, setLoadingStatus] = useState<string>("Initializing...");
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [titleMenu, setTitleMenu] = useState<{ x: number; y: number } | null>(null);
  useEffect(() => {
    if (!titleMenu) return;
    const close = () => setTitleMenu(null);
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setTitleMenu(null); };
    document.addEventListener('click', close);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('click', close);
      document.removeEventListener('keydown', onKey);
    };
  }, [titleMenu]);
  const [activeTab, setActiveTab] = useState<TabType>(() => {
    // Honor a ?tab= param so the Audio Pool page can return to the originating tab.
    const t = searchParams.get("tab");
    const valid: TabType[] = ["overview", "parts", "scenes", "patterns", "tracks", "static-slots", "flex-slots", "tools"];
    return (valid as string[]).includes(t ?? "") ? (t as TabType) : "overview";
  });
  // Set once by a Sample Slots tab's health glyph, so ToolsPanel opens with
  // "Fix Project Samples" pre-selected instead of whatever was last used.
  const [toolsInitialOperation, setToolsInitialOperation] = useState<"fix_project_samples" | undefined>(undefined);
  // Shift+1..7: switch between the page tabs (same order as the header)
  useEffect(() => {
    const tabOrder: TabType[] = ["overview", "parts", "scenes", "patterns", "flex-slots", "static-slots", "tools"];
    function onKey(e: KeyboardEvent) {
      if (!e.shiftKey || e.ctrlKey || e.metaKey || e.altKey) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;
      const m = /^Digit([1-7])$/.exec(e.code);
      if (!m) return;
      e.preventDefault();
      setActiveTab(tabOrder[Number(m[1]) - 1]);
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  const [selectedBankIndex, setSelectedBankIndex] = useState<number>(0);
  const [selectedTrackIndex, setSelectedTrackIndex] = useState<number>(0); // Default to track 0, will be set to active track
  const [selectedPatternIndex, setSelectedPatternIndex] = useState<number>(0); // Default to pattern 0, will be set to active pattern
  const patternsView = usePatternsView();

  /**
   * Every bank's scenes, read in the background once the banks are in.
   *
   * Without this the Scenes tab starts reading only when it is first displayed, and
   * "All Banks" then waits on sixteen bank reads in a row with nothing on screen. The
   * read is one call per bank covering all four of its Parts, run one bank at a time
   * so it stays out of the way of whatever the user is actually doing.
   */
  const [scenesCache, setScenesCache] = useState<Map<string, ScenesResponse[]>>(new Map());
  // Which banks the read-ahead has already asked for. A ref rather than the cache
  // itself, because the loop has to see it as it fills: the cache is state, so a
  // restarted loop would read its first value again and re-read every bank.
  const scenesAsked = useRef<Set<string>>(new Set());
  // Bank ids repeat across projects, so another project's scenes would read as this
  // one's. The page is not remounted on the way between them, so this is the only
  // thing that clears them.
  const scenesProjectRef = useRef(projectPath);
  useEffect(() => {
    if (scenesProjectRef.current === projectPath) return;
    scenesProjectRef.current = projectPath;
    scenesAsked.current = new Set();
    setScenesCache(new Map());
  }, [projectPath]);
  useEffect(() => {
    if (!projectPath || !allBanksLoaded) return;
    let cancelled = false;
    (async () => {
      for (const bankIndex of Array.from(loadedBankIndices).sort((a, b) => a - b)) {
        if (cancelled) return;
        const bank = banks[bankIndex];
        if (!bank || scenesAsked.current.has(bank.id)) continue;
        scenesAsked.current.add(bank.id);
        try {
          const parts = await invoke<ScenesResponse[]>('load_bank_scenes', {
            path: projectPath, bankId: bank.id,
          });
          if (cancelled) return;
          setScenesCache(prev => new Map(prev).set(bank.id, parts));
        } catch (err) {
          // A bank that will not read is already reported by the bank loader; the
          // Scenes tab falls back to reading it itself and shows the error there.
          // Asking again is allowed, in case the next attempt is on a settled card.
          scenesAsked.current.delete(bank.id);
          console.error(`Failed to read ahead scenes for bank ${bankIndex}:`, err);
        }
      }
    })();
    return () => { cancelled = true; };
  }, [projectPath, allBanksLoaded, loadedBankIndices, banks]);

  // Where each sample slot is used (machine assignments + sample locks),
  // computed in the background as soon as the project opens so the badges
  // are already there when a slots tab is first displayed. Bumping
  // usageRefreshKey (project refresh) recomputes. A recompute keeps the badges on screen until
  // the new figures replace them, so they never blink; only another project clears them.
  const [slotUsage, setSlotUsage] = useState<SampleSlotUsage | null>(null);
  const [usageRefreshKey, setUsageRefreshKey] = useState<number>(0);
  useEffect(() => { setSlotUsage(null); }, [projectPath]);
  useEffect(() => {
    if (!projectPath) return;
    let cancelled = false;
    invoke<SampleSlotUsage>('compute_sample_usage', { path: projectPath })
      .then((usage) => { if (!cancelled) setSlotUsage(usage); })
      .catch((err) => console.error('Failed to compute sample usage:', err));
    return () => { cancelled = true; };
  }, [projectPath, usageRefreshKey]);

  const [sharedPartsPageIndex, setSharedPartsPageIndex] = useState<number>(-1); // Shared page index for Parts panels (persists across bank changes), -1 = ALL
  const [sharedPartsLfoTab, setSharedPartsLfoTab] = useState<'LFO1' | 'LFO2' | 'LFO3' | 'DESIGN'>('LFO1'); // Shared LFO tab for Parts panels (persists across bank changes)
  const [sharedPartsActivePartIndex, setSharedPartsActivePartIndex] = useState<number | undefined>(undefined); // Active part index (persists across bank changes)

  const [isPending, startTransition] = useTransition(); // For smooth UI updates
  const [isSpinning, setIsSpinning] = useState<boolean>(false); // For refresh button animation
  const [partsWriteStatus, setPartsWriteStatus] = useState<WriteStatus>(IDLE_STATUS); // Parts write status
  const [lastStatusMessage, setLastStatusMessage] = useState<string>(''); // Keep last message for fade-out
  const [isEditMode, setIsEditMode] = useState<boolean>(false); // Global edit mode toggle
  const [showBankWarning, setShowBankWarning] = useState<boolean>(false); // Show failed banks warning
  const [showBankWarningModal, setShowBankWarningModal] = useState<boolean>(false); // Show modal with details
  // The .work files the device needs and only the .strd is there for
  const [missingWork, setMissingWork] = useState<string[]>([]);
  const [showMissingWork, setShowMissingWork] = useState(false);
  useEscapeClose(() => setShowMissingWork(false), showMissingWork);
  const [isTitleTruncated, setIsTitleTruncated] = useState<boolean>(false); // Track if project title is truncated
  const titleRef = useRef<HTMLHeadingElement>(null); // Ref for project title h1
  const [audioTrackMachineTypes, setAudioTrackMachineTypes] = useState<Record<number, string>>({}); // Track index (0-7) -> machine type
  const memorySaveDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null); // Debounce timer for memory settings save
  const [reserveLengthShaking, setReserveLengthShaking] = useState(false); // Shake animation for invalid reserve length
  const [audioPoolPath, setAudioPoolPath] = useState<string | null>(null); // Path to AUDIO/ directory (for sidebar)
  const [sidebarRefreshTrigger, setSidebarRefreshTrigger] = useState(0); // Incremented to trigger sidebar refresh after import

  /**
   * Which scene the Scenes tab has open, remembered per project.
   *
   * It lives here rather than in the panel so it survives leaving the tab, switching
   * bank or Part, and a round-trip to another page - a scene number means the same
   * thing in every bank and Part, so there is nothing to reset on the way.
   *
   * Stored as it is chosen rather than from an effect watching it. An effect pair -
   * one reading, one writing - races on every remount: both run in the same commit,
   * so the write goes out with the value from before the read, and the next read gets
   * that back. Writing at the point of the change has no such ordering to get wrong.
   */
  const storedScene = (path: string | null) => {
    if (!path) return 0;
    const stored = Number(sessionStorage.getItem(`projScene:${path}`));
    return Number.isInteger(stored) && stored >= 0 && stored < 16 ? stored : 0;
  };
  const [selectedSceneIndex, setSelectedSceneIndex] = useState<number>(
    () => storedScene(projectPath),
  );
  const sceneProjectRef = useRef(projectPath);
  useEffect(() => {
    if (sceneProjectRef.current === projectPath) return;
    sceneProjectRef.current = projectPath;
    setSelectedSceneIndex(storedScene(projectPath));
    // storedScene reads sessionStorage and holds no state of its own
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectPath]);
  const chooseScene = useCallback((sceneId: number) => {
    setSelectedSceneIndex(sceneId);
    if (projectPath) sessionStorage.setItem(`projScene:${projectPath}`, String(sceneId));
  }, [projectPath]);

  /**
   * Go to param, from a diffs window: open the tab, track, page or scene where the value
   * is edited, then scroll to the field and flash it. The field is found by the pointer
   * it carries (`data-lock-path`), inside its bank's panel, once that panel has drawn it.
   */
  const [focusTarget, setFocusTarget] = useState<{ bankId: string; paths: string[] } | null>(null);
  const goToParam = useCallback((bankId: string, partIndex: number, paths: string[]) => {
    const where = paramLocation(paths[0] ?? '');
    if (!where) return;
    setActiveTab(where.tab);
    setSharedPartsActivePartIndex(partIndex);
    if (where.tab === 'parts') {
      if (where.track !== undefined) setSelectedTrackIndex(where.track);
      if (where.page !== undefined) setSharedPartsPageIndex(where.page);
      if (where.lfoTab) setSharedPartsLfoTab(where.lfoTab);
    } else if (where.sceneId !== undefined) {
      chooseScene(where.sceneId);
    }
    setFocusTarget({ bankId, paths });
  }, [chooseScene]);
  useEffect(() => {
    if (!focusTarget) return;
    let frame = 0;
    let tries = 0;
    // ponytail: polls for up to a second while the tab and its bank draw; a panel
    // callback saying "drawn" would replace it if a slow bank ever misses the window
    const find = () => {
      const panel = document.querySelector(`[data-bank-id="${focusTarget.bankId}"]`);
      const field = focusTarget.paths
        .map(p => panel?.querySelector<HTMLElement>(`[data-lock-path="${p}"]`))
        .find(Boolean);
      if (field) {
        field.scrollIntoView({ block: 'center', behavior: 'smooth' });
        field.classList.add('param-flash');
        setTimeout(() => field.classList.remove('param-flash'), 1600);
        setFocusTarget(null);
      } else if (++tries < 60) {
        frame = requestAnimationFrame(find);
      } else {
        setFocusTarget(null);
      }
    };
    frame = requestAnimationFrame(find);
    return () => cancelAnimationFrame(frame);
  }, [focusTarget]);

  // Remember edit mode per project across navigation (e.g. round-trip to the Audio Pool page)
  useEffect(() => {
    if (projectPath && sessionStorage.getItem(`projEdit:${projectPath}`) === '1') setIsEditMode(true);
  }, [projectPath]);
  useEffect(() => {
    if (projectPath) sessionStorage.setItem(`projEdit:${projectPath}`, isEditMode ? '1' : '0');
  }, [isEditMode, projectPath]);

  // Transfer resize state
  const [transferPaneHeight, setTransferPaneHeight] = useState(200);
  const [isResizingTransfer, setIsResizingTransfer] = useState(false);
  const transferResizeStartY = useRef(0);
  const transferResizeStartHeight = useRef(0);

  // Audio transfer hook for sidebar OS drop imports
  const {
    transfers,
    isTransferQueueOpen,
    setIsTransferQueueOpen,
    overwriteModal,
    copyFilesToPool,
    cancelTransfer,
    clearAllTransfers,
    clearFinishedTransfers,
    handleOverwrite,
    handleOverwriteAll,
    handleSkip,
    handleSkipAll,
    handleCancelImport,
  } = useAudioPoolTransfer({
    onComplete: () => setSidebarRefreshTrigger(t => t + 1),
  });

  // Copy files into the project directory through the transfer pipeline (so the progress
  // pane opens automatically), resolving with each file written, for slot assignment.
  const importToProjectWithProgress = useCallback((sourcePaths: string[]) => {
    return new Promise<CopiedFile[]>((resolve) => {
      if (!projectPath) { resolve([]); return; }
      copyFilesToPool(sourcePaths, projectPath, undefined, resolve);
    });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectPath]);

  // Handle transfer pane resize
  useEffect(() => {
    if (!isResizingTransfer) return;

    const handleMouseMove = (e: MouseEvent) => {
      const deltaY = transferResizeStartY.current - e.clientY;
      const newHeight = Math.max(100, Math.min(500, transferResizeStartHeight.current + deltaY));
      setTransferPaneHeight(newHeight);
    };

    const handleMouseUp = () => {
      setIsResizingTransfer(false);
    };

    document.addEventListener('mousemove', handleMouseMove);
    document.addEventListener('mouseup', handleMouseUp);

    return () => {
      document.removeEventListener('mousemove', handleMouseMove);
      document.removeEventListener('mouseup', handleMouseUp);
    };
  }, [isResizingTransfer]);

  const handleTransferResizeStart = (e: React.MouseEvent) => {
    e.preventDefault();
    transferResizeStartY.current = e.clientY;
    transferResizeStartHeight.current = transferPaneHeight;
    setIsResizingTransfer(true);
  };

  // Computed values for transfer panel badge
  const activeTransfersCount = transfers.filter(t => t.status === "copying" || t.status === "pending").length;
  const hasTransfers = transfers.length > 0;
  const allTransfersSucceeded = hasTransfers && activeTransfersCount === 0 && transfers.every(t => t.status === "completed");
  const hasFailedTransfers = transfers.some(t => t.status === "failed");

  // Wrapper to capture last message before going idle (for fade-out effect)
  const handleWriteStatusChange = useCallback((status: WriteStatus) => {
    if (status.state !== 'idle' && status.message) {
      setLastStatusMessage(status.message);
    } else if (status.state !== 'idle') {
      // Set default messages
      if (status.state === 'writing') setLastStatusMessage('Saving...');
      else if (status.state === 'success') setLastStatusMessage('Saved');
      else if (status.state === 'error') setLastStatusMessage('Error');
    }
    setPartsWriteStatus(status);
    // Any write the app makes can be taken back, so the buttons follow every one of
    // them rather than each editor having to say so
    if (status.state === 'success') refreshHistoryRef.current?.();
  }, []);
  const refreshHistoryRef = useRef<(() => void) | null>(null);

  /**
   * Everything has to be read again: undo rewrote whole files.
   *
   * The panels hold their own copy of what they are editing, and the scenes are read
   * ahead into a cache, so both are thrown away and the panels read again.
   * They are asked rather than remounted: remounting would also throw away which page
   * tab and which view are open, and an undo has nothing to do with those.
   */
  const [restoreKey, setRestoreKey] = useState(0);
  const handleRestored = useCallback(() => {
    scenesAsked.current = new Set();
    setScenesCache(new Map());
    setRestoreKey(key => key + 1);
    void refreshProjectDataRef.current?.();
  }, []);
  const refreshProjectDataRef = useRef<(() => Promise<void>) | null>(null);

  const projectHistory = useWriteHistory({
    projectPath,
    onWriteStatusChange: handleWriteStatusChange,
    onRestored: handleRestored,
  });
  refreshHistoryRef.current = projectHistory.refresh;

  // A slot move or sort renumbered slots under every panel: read it all again, as after an
  // Undo. The table refreshes the history itself, failed or not (onWriteHistoryChanged).
  // The usage badges move with their rows when those arrive, rather than after the recompute
  // (a scan of all 16 banks: about 30 ms in a release build, close to a second in a dev build).
  const carriedUsage = useRef<{ pool: 'flex' | 'static'; moves: [number, number][] } | null>(null);
  const handleSlotsReorganised = useCallback((pool: 'flex' | 'static', moves: [number, number][]) => {
    carriedUsage.current = { pool, moves };
    handleRestored();
  }, [handleRestored]);

  // The backup of each bank in this Edit mode session, by bank letter. Made before the
  // first write to the bank; the writes that come while it runs wait for the same one
  const bankBackups = useRef<Map<string, Promise<void>>>(new Map());

  /** Resolves once the bank has its backup. A failed one is tried again at the next write. */
  const backUpBank = useCallback((bankId: string, alsoBackUp: string[] = []): Promise<void> => {
    const backups = bankBackups.current;
    const made = backups.get(bankId);
    if (made) return made;
    const bankFile = `bank${String(bankId.charCodeAt(0) - 64).padStart(2, '0')}.work`;
    const backup = invoke("backup_project_files", {
      projectPath,
      files: [bankFile, ...alsoBackUp],
      label: "edit_mode",
    }).then(() => {}, (err) => {
      console.error("Backup failed:", err);
      backups.delete(bankId);
    });
    backups.set(bankId, backup);
    return backup;
  }, [projectPath]);

  // Toggle edit mode (backup bank file and project.work on entering edit mode)
  const toggleEditMode = useCallback(async () => {
    if (!isEditMode && projectPath) {
      bankBackups.current = new Map();
      if (selectedBankIndex === ALL_BANKS) {
        try {
          await invoke("backup_project_files", { projectPath, files: ["project.work"], label: "edit_mode" });
        } catch (err) {
          console.error("Backup failed:", err);
        }
      } else {
        await backUpBank(String.fromCharCode(65 + selectedBankIndex), ["project.work"]);
      }
    }
    setIsEditMode(prev => !prev);
  }, [isEditMode, projectPath, selectedBankIndex, backUpBank]);

  // Leaving to the projects list resets edit mode (unlike the Audio Pool round-trip, which keeps it).
  const leaveToProjectList = useCallback(() => {
    if (fromPool) {
      navigate(`/audio-pool?path=${encodeURIComponent(fromPool)}&name=${encodeURIComponent(fromSet)}`);
      return;
    }
    if (projectPath) sessionStorage.removeItem(`projEdit:${projectPath}`);
    navigate('/');
  }, [navigate, projectPath, fromPool, fromSet]);

  // Handle memory setting changes with debounced save
  const handleMemorySettingChange = useCallback((field: string, value: boolean | number) => {
    if (!metadata || !projectPath) return;

    const currentSettings = metadata.memory_settings;
    const updatedSettings = { ...currentSettings, [field]: value };

    // When reserve recordings changes to 0, reserve length has no effect
    // When recorder count or format changes, clamp reserve length to new max
    if (field === 'reserved_recorder_count' || field === 'record_24bit') {
      const count = field === 'reserved_recorder_count' ? (value as number) : currentSettings.reserved_recorder_count;
      const is24bit = field === 'record_24bit' ? (value as boolean) : currentSettings.record_24bit;
      const maxLen = maxReserveSeconds(count, is24bit);
      if (updatedSettings.reserved_recorder_length > maxLen) {
        updatedSettings.reserved_recorder_length = maxLen;
      }
    }

    // Update metadata state immediately for responsive UI
    setMetadata(prev => {
      if (!prev) return prev;
      return { ...prev, memory_settings: updatedSettings };
    });

    // Debounced save
    if (memorySaveDebounceRef.current) {
      clearTimeout(memorySaveDebounceRef.current);
    }

    handleWriteStatusChange({ state: 'writing', message: 'Saving memory settings...' });

    memorySaveDebounceRef.current = setTimeout(() => {
      // Read latest metadata at save time
      setMetadata(currentMeta => {
        if (!currentMeta) return currentMeta;
        const settingsToSave = currentMeta.memory_settings;

        invoke<number>('save_memory_settings', {
          path: projectPath,
          settings: settingsToSave,
        }).then((flexRamFreeMb) => {
          // Update flex_ram_free_mb with the recomputed value from backend. The exact byte
          // figure isn't returned here, so clear it — the drop budget falls back to the fresh
          // (conservative) MiB value until the next full project reload.
          setMetadata(m => {
            if (!m) return m;
            return { ...m, memory_settings: { ...m.memory_settings, flex_ram_free_mb: flexRamFreeMb, flex_ram_free_bytes: undefined } };
          });
          handleWriteStatusChange({ state: 'success', message: 'Memory settings saved' });
          setTimeout(() => handleWriteStatusChange({ state: 'idle' }), 2000);
        }).catch(err => {
          console.error('Failed to save memory settings:', err);
          handleWriteStatusChange({ state: 'error', message: 'Failed to save memory settings' });
          setTimeout(() => handleWriteStatusChange({ state: 'idle' }), 3000);
        });

        return currentMeta;
      });

      memorySaveDebounceRef.current = null;
    }, 500);
  }, [metadata, projectPath, handleWriteStatusChange]);

  const checkMissingWork = useCallback(() => {
    invoke<string[]>("get_missing_work_files", { path: projectPath })
      .then(files => setMissingWork(Array.isArray(files) ? files : []))
      .catch(() => setMissingWork([]));
  }, [projectPath]);

  // Refresh metadata + reload all banks in-place (without unmounting the UI)
  const refreshProjectData = useCallback(async () => {
    if (!projectPath) return;
    // Taken now, so a failed reload cannot leave it for a later one
    const carried = carriedUsage.current;
    carriedUsage.current = null;
    try {
      // Reload metadata
      const projectMetadata = await invoke<ProjectMetadata>("load_project_metadata", { path: projectPath });
      setMetadata(projectMetadata);
      if (carried) {
        const key = carried.pool === 'flex' ? 'flex_usage' : 'static_usage';
        setSlotUsage(prev => prev && { ...prev, [key]: carryUsage(prev[key], carried.moves) });
      }
      setUsageRefreshKey((k) => k + 1); // recompute usage in the background

      // Reload all banks in-place
      const existingBankIndices = await invoke<number[]>("get_existing_banks", { path: projectPath });
      const reloadPromises = existingBankIndices.map(async (bankIndex) => {
        try {
          const bank = await invoke<Bank | null>("load_single_bank", { path: projectPath, bankIndex });
          if (bank) {
            setBanks(prev => {
              const newBanks = [...prev];
              newBanks[bankIndex] = bank;
              return newBanks;
            });
          }
        } catch (err) {
          console.error(`Failed to reload bank ${bankIndex}:`, err);
        }
      });
      await Promise.all(reloadPromises);
    } catch (err) {
      console.error("Failed to refresh project data:", err);
    }
  }, [projectPath]);
  refreshProjectDataRef.current = refreshProjectData;

  const recoverMissingWork = async () => {
    setShowMissingWork(false);
    handleWriteStatusChange(writeStatus.writing());
    try {
      const made = await invoke<string[]>("recover_work_files", { path: projectPath });
      handleWriteStatusChange(writeStatus.success(`Recovered ${made.length} file${made.length === 1 ? '' : 's'}`));
      setTimeout(() => handleWriteStatusChange(writeStatus.idle()), 2000);
    } catch (err) {
      handleWriteStatusChange(writeStatus.error(String(err)));
      setTimeout(() => handleWriteStatusChange(writeStatus.idle()), 3000);
    }
    checkMissingWork();
    await refreshProjectData();
  };

  // Reload a specific bank (used after copy operations in Tools panel)
  const reloadBank = useCallback(async (bankIndex: number) => {
    if (!projectPath) return;
    try {
      const bank = await invoke<Bank | null>("load_single_bank", {
        path: projectPath,
        bankIndex
      });
      if (bank) {
        setBanks(prev => {
          const newBanks = [...prev];
          newBanks[bankIndex] = bank;
          return newBanks;
        });
      }
    } catch (err) {
      console.error(`Failed to reload bank ${bankIndex}:`, err);
    }
  }, [projectPath]);

  /**
   * One pattern settings change: one write, one Undo step, then the bank is read again,
   * written or refused, so the block shows what the file holds.
   *
   * Writes wait for the one before, so two quick changes land in the order made.
   */
  const editQueue = useRef<Promise<void>>(Promise.resolve());
  const editPattern = useCallback((bankIndex: number, patternIndex: number, edit: PatternEdit): Promise<void> => {
    const write = async () => {
      if (!projectPath) return;
      const bankId = String.fromCharCode(65 + bankIndex);
      await backUpBank(bankId);
      handleWriteStatusChange(writeStatus.writing());
      try {
        await invoke("edit_pattern", {
          path: projectPath,
          bankId,
          pattern: patternIndex,
          edit,
        });
        handleWriteStatusChange(writeStatus.success());
        setTimeout(() => handleWriteStatusChange(writeStatus.idle()), 2000);
      } catch (err) {
        handleWriteStatusChange(writeStatus.error(String(err)));
        setTimeout(() => handleWriteStatusChange(writeStatus.idle()), 3000);
      }
      await reloadBank(bankIndex);
    };
    const done = editQueue.current.then(write);
    editQueue.current = done.catch(() => {});
    return done;
  }, [projectPath, handleWriteStatusChange, reloadBank, backUpBank]);

  // Queued with the edits: it reads the bank after those before it, and before those after it
  const copyPatternData = useCallback((bankIndex: number, patternIndex: number, what: CopyWhat): Promise<Clip> => {
    const done = editQueue.current.then(() => invoke<Clip>("copy_pattern_data", {
      path: projectPath,
      bankId: String.fromCharCode(65 + bankIndex),
      pattern: patternIndex,
      what,
    }));
    editQueue.current = done.then(() => {}, (err) => {
      handleWriteStatusChange(writeStatus.error(String(err)));
      setTimeout(() => handleWriteStatusChange(writeStatus.idle()), 3000);
    });
    return done;
  }, [projectPath, handleWriteStatusChange]);

  // Undo or Redo waits for the pattern writes still queued, and for the Part and scene
  // writes held by a backup: run before them, it would take back the step before, and
  // their late write would then drop Redo
  const afterWrites = (step: () => void) => () => {
    void Promise.all([editQueue.current, ...bankBackups.current.values()]).then(step);
  };
  const writeHistory: WriteHistory = {
    ...projectHistory,
    undo: afterWrites(projectHistory.undo),
    redo: afterWrites(projectHistory.redo),
  };

  // PROJECT or PATTERN tempo mode, then the metadata is read again either way
  const setPatternTempoMode = useCallback(async (enabled: boolean): Promise<void> => {
    if (!projectPath) return;
    handleWriteStatusChange(writeStatus.writing());
    try {
      await invoke("set_pattern_tempo_mode", { path: projectPath, enabled });
      handleWriteStatusChange(writeStatus.success());
      setTimeout(() => handleWriteStatusChange(writeStatus.idle()), 2000);
    } catch (err) {
      handleWriteStatusChange(writeStatus.error(String(err)));
      setTimeout(() => handleWriteStatusChange(writeStatus.idle()), 3000);
    }
    try {
      setMetadata(await invoke<ProjectMetadata>("load_project_metadata", { path: projectPath }));
    } catch (err) {
      console.error("Failed to reload project metadata:", err);
    }
  }, [projectPath, handleWriteStatusChange]);

  useEffect(() => {
    if (!projectPath) return;

    loadProjectData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectPath]);

  // Show bank warning when failed banks are detected, auto-hide after 90 seconds
  useEffect(() => {
    if (failedBankIndices.size > 0) {
      setShowBankWarning(true);
      const timer = setTimeout(() => setShowBankWarning(false), 90000);
      return () => clearTimeout(timer);
    }
  }, [failedBankIndices.size]);

  // Hide bank warning when save status indicator appears
  useEffect(() => {
    if (partsWriteStatus.state !== 'idle') {
      setShowBankWarning(false);
    }
  }, [partsWriteStatus.state]);

  // Track whether an HTML5 drag is in progress so Escape cancels the drag
  // (native behavior) instead of navigating back to the project list.
  const isDraggingRef = useRef(false);
  useEffect(() => {
    const start = () => { isDraggingRef.current = true; };
    const end = () => { isDraggingRef.current = false; };
    document.addEventListener('dragstart', start);
    document.addEventListener('dragend', end);
    document.addEventListener('drop', end);
    return () => {
      document.removeEventListener('dragstart', start);
      document.removeEventListener('dragend', end);
      document.removeEventListener('drop', end);
    };
  }, []);

  // Load machine types for the selected bank's active part
  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      // Don't handle shortcuts when a modal/dialog is open. The LFO design window is the one
      // exception, and only for E: it edits in place, so switching mode there is expected
      const overlays = document.querySelectorAll('.modal-overlay');
      const onlyLfoWindow = overlays.length === 1 && overlays[0].querySelector('.lfo-design-modal') !== null;
      if (overlays.length > 0 && !(onlyLfoWindow && (e.key === 'e' || e.key === 'E'))) return;

      const target = e.target as HTMLElement;
      const tag = target?.tagName;

      // For 'e'/'E' (edit toggle): allow even when SELECT, checkbox, or numeric-only input is focused
      // Only block when in a real text input (search bars, text areas, contenteditable)
      if (e.key === 'e' || e.key === 'E') {
        const isTextInput = tag === 'TEXTAREA' ||
          (tag === 'INPUT' && !['checkbox', 'radio'].includes((target as HTMLInputElement).type) &&
           !(target as HTMLElement).classList.contains('compact-input'));
        if (tag === 'SELECT' || !isTextInput) {
          if (!isLoading) toggleEditMode();
        }
        return;
      }

      // For all other shortcuts: don't handle when typing in an input/textarea/select
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

      if (e.key === 'Escape') {
        // Mid-drag Escape cancels the drag (handled natively); don't leave the project.
        if (isDraggingRef.current) return;
        // A dialog is open: Escape belongs to it, not to the page behind it.
        if (isModalOpen()) return;
        leaveToProjectList();
      }
    }
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [leaveToProjectList, isLoading, toggleEditMode]);

  useEffect(() => {
    if (!projectPath || selectedBankIndex < 0 || selectedBankIndex >= 16) {
      setAudioTrackMachineTypes({});
      return;
    }
    if (!loadedBankIndices.has(selectedBankIndex)) return;
    const bank = banks[selectedBankIndex];
    if (!bank) return;

    const loadMachineTypes = async () => {
      try {
        const response = await invoke<PartsDataResponse>('load_parts_data', {
          path: projectPath,
          bankId: bank.id
        });
        const activePartIndex = sharedPartsActivePartIndex ?? metadata?.current_state.part ?? 0;
        const partData = response.parts[activePartIndex];
        if (partData?.machines) {
          const types: Record<number, string> = {};
          for (const m of partData.machines) {
            types[m.track_id] = m.machine_type;
          }
          setAudioTrackMachineTypes(types);
        }
      } catch {
        setAudioTrackMachineTypes({});
      }
    };
    loadMachineTypes();
  }, [projectPath, selectedBankIndex, banks, loadedBankIndices, sharedPartsActivePartIndex, metadata?.current_state.part]);

  // Detect if project title is truncated (for conditional fade effect)
  useEffect(() => {
    const checkTruncation = () => {
      if (titleRef.current) {
        const isTruncated = titleRef.current.scrollWidth > titleRef.current.clientWidth;
        setIsTitleTruncated(isTruncated);
      }
    };
    checkTruncation();
    window.addEventListener('resize', checkTruncation);
    return () => window.removeEventListener('resize', checkTruncation);
  }, [projectName]);

  async function loadProjectData() {
    setIsLoading(true);
    setLoadedBankIndices(new Set());
    setFailedBankIndices(new Map());
    setAllBanksLoaded(false);
    setError(null);
    try {
      // Step 1: Load metadata first (fast) - this enables Overview tab immediately
      setLoadingStatus("Reading project metadata...");
      const projectMetadata = await invoke<ProjectMetadata>("load_project_metadata", { path: projectPath });

      setMetadata(projectMetadata);
      const activeBankIndex = projectMetadata.current_state.bank;
      // Set the selected bank to the currently active bank
      setSelectedBankIndex(activeBankIndex);
      // Set the selected track to the currently active track
      setSelectedTrackIndex(projectMetadata.current_state.track);
      // Set the selected pattern to the currently active pattern
      setSelectedPatternIndex(projectMetadata.current_state.pattern);

      // Step 2: Show UI immediately with metadata loaded
      setIsLoading(false);

      checkMissingWork();

      // Step 2b: Check audio pool status (async, non-blocking)
      invoke<{ exists: boolean; path: string | null; set_path: string | null }>("get_audio_pool_status", { projectPath })
        .then(status => {
          setAudioPoolPath(status.exists ? status.path : null);
        })
        .catch(() => {
          setAudioPoolPath(null);
        });

      // Step 3: Get list of existing bank files (skip non-existent banks early)
      const existingBankIndices = await invoke<number[]>("get_existing_banks", { path: projectPath });
      const existingBanksSet = new Set(existingBankIndices);

      // Mark non-existent banks as "loaded" immediately (nothing to load)
      const nonExistentIndices = Array.from({ length: 16 }, (_, i) => i).filter(i => !existingBanksSet.has(i));
      if (nonExistentIndices.length > 0) {
        setLoadedBankIndices(new Set(nonExistentIndices));
      }

      // Step 4: Load only the active bank first (fast) - enables Parts/Patterns/Tracks for active bank
      setLoadingStatus("Loading active bank...");
      const activeBank = await invoke<Bank | null>("load_single_bank", {
        path: projectPath,
        bankIndex: activeBankIndex
      });

      if (activeBank) {
        // Initialize banks array with just the active bank
        const initialBanks: Bank[] = [];
        initialBanks[activeBankIndex] = activeBank;
        setBanks(initialBanks);
        setLoadedBankIndices(prev => new Set([...prev, activeBankIndex]));
      }

      // Step 5: Load remaining existing banks in parallel with dynamic concurrency
      setLoadingStatus("Loading remaining banks...");
      const remainingIndices = existingBankIndices.filter(i => i !== activeBankIndex);

      // Get system resources to determine optimal concurrency
      const resources = await invoke<{ cpu_cores: number; available_memory_mb: number; recommended_concurrency: number }>("get_system_resources");
      const concurrency = Math.max(2, Math.min(resources.recommended_concurrency, 4)); // Between 2 and 4 (conservative for UI)

      // Helper to load a single bank
      const loadBank = async (bankIndex: number): Promise<{ bankIndex: number; bank: Bank | null; error?: string }> => {
        try {
          const bank = await invoke<Bank | null>("load_single_bank", {
            path: projectPath,
            bankIndex
          });
          return { bankIndex, bank };
        } catch (err) {
          console.error(`Failed to load bank ${bankIndex}:`, err);
          return { bankIndex, bank: null, error: String(err) };
        }
      };

      // Helper to yield to the main thread for UI responsiveness
      const yieldToMain = () => new Promise<void>(resolve => setTimeout(resolve, 0));

      // Process banks with controlled concurrency
      for (let i = 0; i < remainingIndices.length; i += concurrency) {
        const batch = remainingIndices.slice(i, i + concurrency);
        const batchResults = await Promise.all(batch.map(loadBank));

        // Update state progressively after each batch using startTransition for smooth UI
        const batchLoaded = batchResults.filter((r): r is { bankIndex: number; bank: Bank } => r.bank !== null);
        const batchFailed = batchResults.filter(r => r.bank === null && r.error);

        // Always mark all attempted banks as loaded (even if they failed/returned null)
        // This prevents "(loading...)" state from persisting forever for failed banks
        startTransition(() => {
          if (batchLoaded.length > 0) {
            setBanks(prev => {
              const newBanks = [...prev];
              for (const { bankIndex, bank } of batchLoaded) {
                newBanks[bankIndex] = bank;
              }
              return newBanks;
            });
          }
          setLoadedBankIndices(prev => {
            const newSet = new Set(prev);
            for (const { bankIndex } of batchResults) {
              newSet.add(bankIndex);
            }
            return newSet;
          });
          // Track failed banks for user-friendly error display
          if (batchFailed.length > 0) {
            setFailedBankIndices(prev => {
              const newMap = new Map(prev);
              for (const { bankIndex, error } of batchFailed) {
                newMap.set(bankIndex, error || 'Unknown error');
              }
              return newMap;
            });
          }
        });

        // Yield to main thread between batches to keep UI responsive
        await yieldToMain();
      }

      setAllBanksLoaded(true);
      setLoadingStatus("");
    } catch (err) {
      console.error("Error loading project data:", err);
      setError(String(err));
      setIsLoading(false);
    }
  }

  if (!projectPath || !projectName) {
    return (
      <main className="container">
        <div className="no-devices">
          <p>No project selected</p>
          <button onClick={() => navigate("/")} className="scan-button">
            Return to Home
          </button>
        </div>
      </main>
    );
  }

  /**
   * Recompute just the Usage data after a Sample Slot assignment changed.
   *
   * Two sources feed the badges and both have to move: this project's own per-slot
   * usage (the Flex/Static tabs) and the Set-wide pool usage shared with the Audio
   * Pool page and the Audio Pool pane. Nothing else about the project is re-read -
   * the slot lists, banks and parts are all still current.
   */
  const refreshSampleUsage = useCallback(() => {
    setUsageRefreshKey((key) => key + 1);
    if (audioPoolPath) invalidatePoolUsage(audioPoolPath);
  }, [audioPoolPath]);

  const handleRefresh = () => {
    // Trigger spin animation
    setIsSpinning(true);
    setTimeout(() => setIsSpinning(false), 600);
    if (audioPoolPath) invalidatePoolUsage(audioPoolPath);
    loadProjectData();
  };

  return (
    <main className="container">
      <div className="project-header">
        <div className="flex-row-lg" style={{ flex: '1' }}>
          <button
            onClick={leaveToProjectList}
            className="back-button"
            title={fromPool ? "Back to the Set's Audio Pool (Esc)" : "Back to projects (Esc)"}
          >
            {fromPool ? '← Back to Audio Pool' : '← Back'}
          </button>
          <h1 ref={titleRef} className={isTitleTruncated ? 'truncated' : ''} title={projectPath || ''} style={{ cursor: 'pointer' }}
            onClick={() => {
              if (projectPath) {
                navigator.clipboard.writeText(projectPath);
                setToast("Path copied!");
                setTimeout(() => setToast(null), 1500);
              }
            }}
            onContextMenu={(e) => { e.preventDefault(); setTitleMenu({ x: e.clientX, y: e.clientY }); }}
          >{projectName}</h1>
          {titleMenu && (
            <div className="context-menu" style={{ position: 'fixed', top: titleMenu.y, left: titleMenu.x }} onClick={(e) => e.stopPropagation()}>
              <button className="context-menu-item" disabled={!projectPath}
                onClick={() => { if (projectPath) invoke('reveal_in_file_manager', { path: projectPath }); setTitleMenu(null); }}
              >
                <i className="fas fa-folder-open"></i> Open in file explorer
              </button>
              <button className="context-menu-item" disabled={!projectPath}
                onClick={() => {
                  if (projectPath) {
                    navigator.clipboard.writeText(projectPath);
                    setToast("Path copied!");
                    setTimeout(() => setToast(null), 1500);
                  }
                  setTitleMenu(null);
                }}
              >
                <i className="fas fa-copy"></i> Copy path to clipboard
              </button>
            </div>
          )}
          {/* View/Edit mode toggle - hidden during loading */}
          {!isLoading && (
            <div className="mode-toggle" onClick={toggleEditMode} title="Toggle View/Edit mode (E)">
              <span className={`mode-toggle-btn ${!isEditMode ? 'active' : ''}`}>
                View
              </span>
              <span className={`mode-toggle-btn ${isEditMode ? 'active' : ''}`}>
                Edit
              </span>
            </div>
          )}
          {/* Taking back what the app wrote. Edit mode only: there is nothing to take
              back while only reading, and the pair would just sit there greyed out. */}
          {!isLoading && (
            <WriteHistoryControls history={writeHistory} visible={isEditMode} />
          )}
          {/* Status indicator area - shows either save status or bank warning */}
          <div className="status-indicator-area">
            <span className={`save-status-indicator ${partsWriteStatus.state}`}>
              {partsWriteStatus.state === 'writing' && (partsWriteStatus.message || 'Saving...')}
              {partsWriteStatus.state === 'success' && (partsWriteStatus.message || 'Saved')}
              {partsWriteStatus.state === 'error' && (partsWriteStatus.message || 'Error')}
              {partsWriteStatus.state === 'idle' && lastStatusMessage}
            </span>
            {/* Failed banks warning indicator - only shown when save status is idle */}
            {missingWork.length > 0 && partsWriteStatus.state === 'idle' && (
              <span
                className="bank-warning-indicator"
                onClick={() => setShowMissingWork(true)}
                title="The Octatrack will not find some files of this project. Click for details"
              >
                <i className="fas fa-exclamation-triangle"></i> Missing files
              </span>
            )}
            {showBankWarning && failedBankIndices.size > 0 && missingWork.length === 0 && partsWriteStatus.state === 'idle' && (
              <span
                className="bank-warning-indicator"
                onClick={() => setShowBankWarningModal(true)}
                title="Click for details"
              >
                <i className="fas fa-exclamation-triangle"></i> Unsupported banks
              </span>
            )}
          </div>
        </div>
        <div className="flex-row-sm">
          {!isLoading && !error && metadata && (
            <div className="header-tabs">
              <button
                className={`header-tab ${activeTab === "overview" ? "active" : ""}`}
                onClick={() => setActiveTab("overview")}
              >
                Overview
              </button>
              <button
                className={`header-tab ${activeTab === "parts" ? "active" : ""}`}
                onClick={() => setActiveTab("parts")}
              >
                Parts
              </button>
              <button
                className={`header-tab ${activeTab === "scenes" ? "active" : ""}`}
                onClick={() => setActiveTab("scenes")}
                title="The sixteen scenes of each Part, and what each one holds"
              >
                Scenes
              </button>
              <button
                className={`header-tab ${activeTab === "patterns" ? "active" : ""}`}
                onClick={() => setActiveTab("patterns")}
              >
                Patterns
              </button>
              <button
                className={`header-tab ${activeTab === "flex-slots" ? "active" : ""}`}
                onClick={() => setActiveTab("flex-slots")}
              >
                Flex ({metadata.sample_slots.flex_slots.filter(slot => slot.path).length})
              </button>
              <button
                className={`header-tab ${activeTab === "static-slots" ? "active" : ""}`}
                onClick={() => setActiveTab("static-slots")}
              >
                Static ({metadata.sample_slots.static_slots.filter(slot => slot.path).length})
              </button>
              <button
                className={`header-tab ${activeTab === "tools" ? "active" : ""}`}
                onClick={() => setActiveTab("tools")}
              >
                Tools
              </button>
            </div>
          )}
          <button
            onClick={handleRefresh}
            className={`toolbar-button ${isSpinning ? 'refreshing' : ''}`}
            disabled={isLoading}
            title="Refresh project"
          >
            <i className="fas fa-sync-alt"></i>
          </button>
          <ShortcutsButton page="project" section={activeTab} />
          <Version />
        </div>
      </div>

      {isLoading && (
        <div className="loading-section">
          <div className="loading-spinner"></div>
          <p>Loading project data...</p>
          <p className="loading-status">{loadingStatus}</p>
        </div>
      )}

      {error && (
        <div className="error-section">
          <p>Error loading project: {error}</p>
        </div>
      )}

      {showMissingWork && (
        <div className="modal-overlay" onClick={() => setShowMissingWork(false)}>
          <div className="modal-content warning-modal" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h3><i className="fas fa-exclamation-triangle"></i> Missing files</h3>
              <button className="modal-close" onClick={() => setShowMissingWork(false)}>×</button>
            </div>
            <div className="modal-body">
              <p>The Octatrack says FILE NOT FOUND when it opens this project, and loads it without these:</p>
              <ul>
                {missingWork.map(file => <li key={file}>{workFileLabel(file)} ({file})</li>)}
              </ul>
              <p>
                Their copy from the last project save on the device (.strd) is still there, and is what you
                see in this app. Recover makes the missing files from it. No other file is changed.
              </p>
            </div>
            <div className="modal-footer">
              <div className="modal-buttons-row">
                <button className="modal-button" onClick={() => setShowMissingWork(false)}>Cancel</button>
                <button className="modal-button notes-apply" onClick={() => void recoverMissingWork()}>Recover</button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Modal for failed banks details */}
      {showBankWarningModal && (
        <div className="modal-overlay" onClick={() => setShowBankWarningModal(false)}>
          <div className="modal-content warning-modal" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h3><i className="fas fa-exclamation-triangle"></i> Some banks could not be loaded</h3>
              <button className="modal-close" onClick={() => setShowBankWarningModal(false)}>×</button>
            </div>
            <div className="modal-body">
              <p>
                <strong>Failed banks: </strong>
                {Array.from(failedBankIndices.entries()).map(([idx]) =>
                  String.fromCharCode(65 + idx)
                ).join(', ')}
              </p>
              <p>
                These banks may be from an older Octatrack OS version with an incompatible file format.
              </p>
              <p>
                <strong>To fix:</strong> Open the project on your Octatrack and re-save the affected banks.
                This will update them to the current file format.
              </p>
            </div>
          </div>
        </div>
      )}

      {!isLoading && !error && metadata && (
        <div className="project-content">
          <div className="tab-content">
            {activeTab === "overview" && (
              <div className="overview-tab">
                <div className="overview-grid">
                  {/* Project Info */}
                  <section className="overview-section">
                    <h2>Project Info</h2>
                    <div className="compact-grid">
                      <div className="compact-item">
                        <span className="compact-label">Tempo</span>
                        <span className="compact-value">{formatTempo(metadata.tempo)} BPM</span>
                      </div>
                      <div className="compact-item">
                        <span className="compact-label">Time Sig</span>
                        <span className="compact-value">{metadata.time_signature}</span>
                      </div>
                      <div className="compact-item">
                        <span className="compact-label">OS</span>
                        <span className="compact-value">{metadata.os_version}</span>
                      </div>
                    </div>
                  </section>

                  {/* Current State */}
                  <section className="overview-section">
                    <h2>Current State</h2>
                    <div className="compact-grid">
                      <div className="compact-item">
                        <span className="compact-label">Bank</span>
                        <span className="compact-value">{metadata.current_state.bank_name}</span>
                      </div>
                      <div className="compact-item">
                        <span className="compact-label">Pattern</span>
                        <span className="compact-value">{metadata.current_state.pattern + 1}</span>
                      </div>
                      <div className="compact-item">
                        <span className="compact-label">Part</span>
                        <span className="compact-value">{metadata.current_state.part + 1}</span>
                      </div>
                      <div className="compact-item">
                        <span className="compact-label">Mode</span>
                        <span className="compact-value">{metadata.current_state.midi_mode === 0 ? "Audio" : "MIDI"}</span>
                      </div>
                    </div>
                  </section>

                  {/* Memory Settings */}
                  <section className="overview-section">
                    <h2>Memory</h2>
                    <div className="compact-grid">
                      <div className="compact-item">
                        <span className="compact-label">Flex Format</span>
                        {isEditMode ? (
                          <select
                            className="compact-select"
                            value={metadata.memory_settings.load_24bit_flex ? "true" : "false"}
                            onChange={(e) => handleMemorySettingChange('load_24bit_flex', e.target.value === "true")}
                          >
                            <option value="false">16-bit</option>
                            <option value="true">24-bit</option>
                          </select>
                        ) : (
                          <span className="compact-value">{metadata.memory_settings.load_24bit_flex ? "24-bit" : "16-bit"}</span>
                        )}
                      </div>
                      <div className="compact-item">
                        <span className="compact-label">Dynamic Recorders</span>
                        {isEditMode ? (
                          <select
                            className="compact-select"
                            value={metadata.memory_settings.dynamic_recorders ? "true" : "false"}
                            onChange={(e) => handleMemorySettingChange('dynamic_recorders', e.target.value === "true")}
                          >
                            <option value="false">No</option>
                            <option value="true">Yes</option>
                          </select>
                        ) : (
                          <span className="compact-value">{metadata.memory_settings.dynamic_recorders ? "Yes" : "No"}</span>
                        )}
                      </div>
                      <div className="compact-item">
                        <span className="compact-label">Recorder Format</span>
                        {isEditMode ? (
                          <select
                            className="compact-select"
                            value={metadata.memory_settings.record_24bit ? "true" : "false"}
                            onChange={(e) => handleMemorySettingChange('record_24bit', e.target.value === "true")}
                          >
                            <option value="false">16-bit</option>
                            <option value="true">24-bit</option>
                          </select>
                        ) : (
                          <span className="compact-value">{metadata.memory_settings.record_24bit ? "24-bit" : "16-bit"}</span>
                        )}
                      </div>
                      <div className="compact-item">
                        <span className="compact-label">Reserve Recordings</span>
                        {isEditMode ? (
                          <select
                            className="compact-select"
                            value={String(metadata.memory_settings.reserved_recorder_count)}
                            onChange={(e) => handleMemorySettingChange('reserved_recorder_count', Number(e.target.value))}
                          >
                            <option value="0">None</option>
                            <option value="1">R1</option>
                            <option value="2">R1-R2</option>
                            <option value="3">R1-R3</option>
                            <option value="4">R1-R4</option>
                            <option value="5">R1-R5</option>
                            <option value="6">R1-R6</option>
                            <option value="7">R1-R7</option>
                            <option value="8">R1-R8</option>
                          </select>
                        ) : (
                          <span className="compact-value">{metadata.memory_settings.reserved_recorder_count === 0 ? "None" : metadata.memory_settings.reserved_recorder_count === 1 ? "R1" : `R1-R${metadata.memory_settings.reserved_recorder_count}`}</span>
                        )}
                      </div>
                      <div className="compact-item">
                        <span className="compact-label">Reserve Length</span>
                        {isEditMode ? (
                          <span className="compact-input-with-suffix">
                            <input
                              type="text"
                              inputMode="numeric"
                              placeholder="0"
                              className={`compact-input${reserveLengthShaking ? ' shake' : ''}`}
                              value={metadata.memory_settings.reserved_recorder_length === 0 ? '' : String(metadata.memory_settings.reserved_recorder_length)}
                              size={Math.max(1, String(metadata.memory_settings.reserved_recorder_length || '').length)}
                              disabled={metadata.memory_settings.reserved_recorder_count === 0}
                            onKeyDown={(e) => {
                              // Only allow digits, Backspace, Delete, Tab, arrows, Home, End
                              if (!/^[0-9]$/.test(e.key) && !['Backspace', 'Delete', 'Tab', 'ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) {
                                e.preventDefault();
                              }
                            }}
                            onChange={(e) => {
                              const text = e.target.value.replace(/[^0-9]/g, '');
                              const raw = text === '' ? 0 : parseInt(text, 10);
                              const max = maxReserveSeconds(metadata.memory_settings.reserved_recorder_count, metadata.memory_settings.record_24bit);
                              if (raw > max) {
                                setReserveLengthShaking(false);
                                requestAnimationFrame(() => setReserveLengthShaking(true));
                                setTimeout(() => setReserveLengthShaking(false), 400);
                              }
                              const val = Math.min(max, raw);
                              if (val !== metadata.memory_settings.reserved_recorder_length) {
                                handleMemorySettingChange('reserved_recorder_length', val);
                              }
                            }}
                            onBlur={() => {
                              // Ensure 0 is committed on blur if field was emptied
                              if (metadata.memory_settings.reserved_recorder_length !== 0) return;
                              handleMemorySettingChange('reserved_recorder_length', 0);
                            }}
                          />
                          <span className="compact-input-suffix">s</span>
                          </span>
                        ) : (
                          <span className="compact-value">{metadata.memory_settings.reserved_recorder_length} s</span>
                        )}
                      </div>
                    </div>
                  </section>

                  {/* Audio Mode State */}
                  <section className="overview-section">
                    <h2>Audio Mode</h2>
                    <div className="compact-grid">
                      <div className="compact-item">
                        <span className="compact-label">Track</span>
                        <span className="compact-value">
                          <TrackBadge trackId={metadata.current_state.midi_mode === 0 ? metadata.current_state.track : metadata.current_state.track_othermode} />
                        </span>
                      </div>
                      <div className="compact-item">
                        <span className="compact-label">Muted</span>
                        <span className="compact-value">
                          {metadata.current_state.audio_muted_tracks.length > 0
                            ? metadata.current_state.audio_muted_tracks.map((t: number, idx: number) => (
                                <TrackBadge key={`audio-muted-${idx}`} trackId={t} />
                              ))
                            : "—"}
                        </span>
                      </div>
                      <div className="compact-item">
                        <span className="compact-label">Soloed</span>
                        <span className="compact-value">
                          {metadata.current_state.audio_soloed_tracks.length > 0
                            ? metadata.current_state.audio_soloed_tracks.map((t: number, idx: number) => (
                                <TrackBadge key={`audio-soloed-${idx}`} trackId={t} />
                              ))
                            : "—"}
                        </span>
                      </div>
                      <div className="compact-item">
                        <span className="compact-label">Cued</span>
                        <span className="compact-value">
                          {metadata.current_state.audio_cued_tracks.length > 0
                            ? metadata.current_state.audio_cued_tracks.map((t: number, idx: number) => (
                                <TrackBadge key={`audio-cued-${idx}`} trackId={t} />
                              ))
                            : "—"}
                        </span>
                      </div>
                    </div>
                  </section>

                  {/* MIDI Mode State */}
                  <section className="overview-section">
                    <h2>MIDI Mode</h2>
                    <div className="compact-grid">
                      <div className="compact-item">
                        <span className="compact-label">Track</span>
                        <span className="compact-value">
                          <TrackBadge trackId={(metadata.current_state.midi_mode === 1 ? metadata.current_state.track : metadata.current_state.track_othermode) + 8} />
                        </span>
                      </div>
                      <div className="compact-item">
                        <span className="compact-label">Muted</span>
                        <span className="compact-value">
                          {metadata.current_state.midi_muted_tracks.length > 0
                            ? metadata.current_state.midi_muted_tracks.map((t: number, idx: number) => (
                                <TrackBadge key={`midi-muted-${idx}`} trackId={t + 8} />
                              ))
                            : "—"}
                        </span>
                      </div>
                      <div className="compact-item">
                        <span className="compact-label">Soloed</span>
                        <span className="compact-value">
                          {metadata.current_state.midi_soloed_tracks.length > 0
                            ? metadata.current_state.midi_soloed_tracks.map((t: number, idx: number) => (
                                <TrackBadge key={`midi-soloed-${idx}`} trackId={t + 8} />
                              ))
                            : "—"}
                        </span>
                      </div>
                    </div>
                  </section>

                  {/* MIDI Sync */}
                  {metadata.midi_settings && (
                  <section className="overview-section">
                    <h2>MIDI Sync</h2>
                    <div className="compact-grid">
                      <div className="compact-item">
                        <span className="compact-label">Clock TX</span>
                        <span className="compact-value">{metadata.midi_settings.clock_send ? "Yes" : "No"}</span>
                      </div>
                      <div className="compact-item">
                        <span className="compact-label">Clock RX</span>
                        <span className="compact-value">{metadata.midi_settings.clock_receive ? "Yes" : "No"}</span>
                      </div>
                      <div className="compact-item">
                        <span className="compact-label">Trans TX</span>
                        <span className="compact-value">{metadata.midi_settings.transport_send ? "Yes" : "No"}</span>
                      </div>
                      <div className="compact-item">
                        <span className="compact-label">Trans RX</span>
                        <span className="compact-value">{metadata.midi_settings.transport_receive ? "Yes" : "No"}</span>
                      </div>
                      <div className="compact-item">
                        <span className="compact-label">PC TX</span>
                        <span className="compact-value">
                          {metadata.midi_settings.prog_change_send ? formatPcChannel(metadata.midi_settings.prog_change_send_channel) : "Off"}
                        </span>
                      </div>
                      <div className="compact-item">
                        <span className="compact-label">PC RX</span>
                        <span className="compact-value">
                          {metadata.midi_settings.prog_change_receive ? formatPcChannel(metadata.midi_settings.prog_change_receive_channel) : "Off"}
                        </span>
                      </div>
                    </div>
                  </section>
                  )}

                  {/* MIDI Channels */}
                  {metadata.midi_settings && (
                  <section className="overview-section">
                    <h2>MIDI Channels</h2>
                    <div className="compact-grid">
                      {metadata.midi_settings.trig_channels.map((ch, idx) => (
                        <div key={idx} className="compact-item">
                          <span className="compact-label">T{idx + 1}</span>
                          <span className="compact-value">{ch === -1 ? 'Off' : ch + 1}</span>
                        </div>
                      ))}
                      <div className="compact-item">
                        <span className="compact-label">Auto</span>
                        <span className="compact-value">{metadata.midi_settings.auto_channel === -1 ? 'Off' : metadata.midi_settings.auto_channel + 1}</span>
                      </div>
                    </div>
                  </section>
                  )}

                  {/* Mixer Settings */}
                  <section className="overview-section">
                    <h2>Mixer</h2>
                    <div className="compact-grid">
                      <div className="compact-item">
                        <span className="compact-label">Main</span>
                        <span className="compact-value">{formatMixerLevel(metadata.mixer_settings.main_level)}</span>
                      </div>
                      <div className="compact-item">
                        <span className="compact-label">Dir AB</span>
                        <span className="compact-value">{metadata.mixer_settings.dir_ab}</span>
                      </div>
                      <div className="compact-item">
                        <span className="compact-label">Gain AB</span>
                        <span className="compact-value">{formatMixerLevel(metadata.mixer_settings.gain_ab)}</span>
                      </div>
                      <div className="compact-item">
                        <span className="compact-label">Cue</span>
                        <span className="compact-value">{formatMixerLevel(metadata.mixer_settings.cue_level)}</span>
                      </div>
                      <div className="compact-item">
                        <span className="compact-label">Dir CD</span>
                        <span className="compact-value">{metadata.mixer_settings.dir_cd}</span>
                      </div>
                      <div className="compact-item">
                        <span className="compact-label">Gain CD</span>
                        <span className="compact-value">{formatMixerLevel(metadata.mixer_settings.gain_cd)}</span>
                      </div>
                      <div className="compact-item">
                        <span className="compact-label">Phones Mix</span>
                        <span className="compact-value">{formatMixerLevel(metadata.mixer_settings.phones_mix)}</span>
                      </div>
                    </div>
                  </section>

                  {/* Metronome Settings */}
                  {metadata.metronome_settings && (
                  <section className="overview-section">
                    <h2>Metronome</h2>
                    <div className="compact-grid">
                      <div className="compact-item">
                        <span className="compact-label">Active</span>
                        <span className="compact-value">{metadata.metronome_settings.enabled ? "Yes" : "No"}</span>
                      </div>
                      <div className="compact-item">
                        <span className="compact-label">Time Sig Numer</span>
                        <span className="compact-value">{metadata.metronome_settings.time_signature_numerator}/{metadata.metronome_settings.time_signature_denominator}</span>
                      </div>
                      <div className="compact-item">
                        <span className="compact-label">Time Sig Denom</span>
                        <span className="compact-value">{metadata.metronome_settings.time_signature_numerator}/{metadata.metronome_settings.time_signature_denominator}</span>
                      </div>
                      <div className="compact-item">
                        <span className="compact-label">Preroll</span>
                        <span className="compact-value">{metadata.metronome_settings.preroll === 0 ? "Off" : metadata.metronome_settings.preroll}</span>
                      </div>
                      <div className="compact-item">
                        <span className="compact-label">Cue Vol</span>
                        <span className="compact-value">{metadata.metronome_settings.cue_volume}</span>
                      </div>
                      <div className="compact-item">
                        <span className="compact-label">Main Vol</span>
                        <span className="compact-value">{metadata.metronome_settings.main_volume}</span>
                      </div>
                      <div className="compact-item">
                        <span className="compact-label">Tonal</span>
                        <span className="compact-value">{metadata.metronome_settings.tonal ? "Yes" : "No"}</span>
                      </div>
                      <div className="compact-item">
                        <span className="compact-label">Pitch</span>
                        <span className="compact-value">{formatMetronomePitch(metadata.metronome_settings.pitch)}</span>
                      </div>
                    </div>
                  </section>
                  )}
                </div>
              </div>
            )}

            {activeTab === "parts" && (
              <div className="banks-tab">
                <div className="bank-selector-section">
                  <BankSelector
                    id="parts-bank-select"
                    banks={banks}
                    value={selectedBankIndex}
                    onChange={setSelectedBankIndex}
                    currentBank={metadata?.current_state.bank}
                    loadedBankIndices={loadedBankIndices}
                    failedBankIndices={failedBankIndices}
                    allBanksLoaded={allBanksLoaded}
                  />

                  <TrackSelector
                    id="parts-track-select"
                    value={selectedTrackIndex}
                    onChange={setSelectedTrackIndex}
                    currentTrack={metadata?.current_state.track}
                    audioTrackMachineTypes={audioTrackMachineTypes}
                  />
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

                      // Determine selected track for PartsPanel
                      let trackForParts: number | undefined;
                      if (selectedTrackIndex === ALL_AUDIO_TRACKS) {
                        trackForParts = ALL_AUDIO_TRACKS; // Show all audio tracks
                      } else if (selectedTrackIndex === ALL_MIDI_TRACKS) {
                        trackForParts = ALL_MIDI_TRACKS; // Show all MIDI tracks
                      } else if (selectedTrackIndex >= 0 && selectedTrackIndex < 8) {
                        trackForParts = selectedTrackIndex; // Show specific audio track
                      } else if (selectedTrackIndex >= 8 && selectedTrackIndex < 16) {
                        trackForParts = selectedTrackIndex; // Show specific MIDI track
                      } else {
                        trackForParts = undefined; // Default to all audio tracks
                      }

                      // Get part names from bank
                      const partNames = bank.parts.map(part => part.name);

                      // Pass initial active part only for the current bank from project state
                      const initialPart = bankIndex === metadata?.current_state.bank ? metadata?.current_state.part : undefined;

                      return (
                        <PartsPanel
                          key={`bank-parts-${bankIndex}`}
                          projectPath={projectPath || ''}
                          bankId={bank.id}
                          bankName={formatBankName(bank.name, bankIndex)}
                          reloadKey={restoreKey}
                          partNames={partNames}
                          selectedTrack={trackForParts}
                          initialActivePart={initialPart}
                          isEditMode={isEditMode}
                          sharedPageIndex={sharedPartsPageIndex}
                          onSharedPageChange={setSharedPartsPageIndex}
                          sharedLfoTab={sharedPartsLfoTab}
                          onSharedLfoTabChange={setSharedPartsLfoTab}
                          sharedActivePartIndex={sharedPartsActivePartIndex}
                          onSharedActivePartChange={setSharedPartsActivePartIndex}
                          onSlotAssignmentSaved={refreshSampleUsage}
                          onMachineTypeChanged={(trackId, machineType) =>
                            setAudioTrackMachineTypes(prev => ({ ...prev, [trackId]: machineType }))
                          }
                          onPoolChanged={refreshProjectData}
                          sampleSlots={metadata ? {
                            static_slots: metadata.sample_slots.static_slots,
                            flex_slots: metadata.sample_slots.flex_slots,
                          } : undefined}
                          onWriteStatusChange={handleWriteStatusChange}
                          writeHistory={writeHistory}
                          onGoToParam={(partIndex, paths) => goToParam(bank.id, partIndex, paths)}
                          backUpBank={backUpBank}
                        />
                      );
                    });
                  })()}
                </div>
                )}
              </div>
            )}

            {activeTab === "scenes" && (
              <div className="banks-tab">
                <div className="bank-selector-section">
                  <BankSelector
                    id="scenes-bank-select"
                    banks={banks}
                    value={selectedBankIndex}
                    onChange={setSelectedBankIndex}
                    currentBank={metadata?.current_state.bank}
                    loadedBankIndices={loadedBankIndices}
                    failedBankIndices={failedBankIndices}
                    allBanksLoaded={allBanksLoaded}
                  />
                </div>
                {(() => {
                  const banksToDisplay = selectedBankIndex === ALL_BANKS
                    ? Array.from(loadedBankIndices).sort((a, b) => a - b)
                    : loadedBankIndices.has(selectedBankIndex) ? [selectedBankIndex] : [];
                  if (banksToDisplay.length === 0) {
                    return <div className="scenes-panel-loading">Reading bank...</div>;
                  }
                  // The Part follows the Parts tab's own selection, so switching between
                  // the two tabs keeps showing the same Part rather than resetting
                  const activePart = sharedPartsActivePartIndex
                    ?? metadata?.current_state.part ?? 0;
                  return (
                    <div className="bank-cards">
                      {banksToDisplay.map(bankIndex => {
                        const bank = banks[bankIndex];
                        if (!bank) return null;
                        return (
                          <ScenesPanel
                            key={`bank-scenes-${bankIndex}`}
                            projectPath={projectPath || ''}
                            bankId={bank.id}
                            bankName={formatBankName(bank.name, bankIndex)}
                            partId={activePart}
                            partNames={bank.parts.map(part => part.name)}
                            isEditMode={isEditMode}
                            onPartChange={setSharedPartsActivePartIndex}
                            onWriteStatusChange={handleWriteStatusChange}
                            preloaded={scenesCache.get(bank.id)?.[activePart]}
                            reloadKey={restoreKey}
                            selectedScene={selectedSceneIndex}
                            onSceneChange={chooseScene}
                            onGoToParam={(partIndex, paths) => goToParam(bank.id, partIndex, paths)}
                            backUpBank={backUpBank}
                          />
                        );
                      })}
                    </div>
                  );
                })()}
              </div>
            )}

            {activeTab === "patterns" && (
              <PatternsPanel
                view={patternsView}
                projectPath={projectPath || ''}
                banks={banks}
                loadedBankIndices={loadedBankIndices}
                failedBankIndices={failedBankIndices}
                allBanksLoaded={allBanksLoaded}
                metadata={metadata}
                audioTrackMachineTypes={audioTrackMachineTypes}
                selectedBankIndex={selectedBankIndex}
                setSelectedBankIndex={setSelectedBankIndex}
                selectedTrackIndex={selectedTrackIndex}
                setSelectedTrackIndex={setSelectedTrackIndex}
                selectedPatternIndex={selectedPatternIndex}
                setSelectedPatternIndex={setSelectedPatternIndex}
                isEditMode={isEditMode}
                editPattern={editPattern}
                copyPatternData={copyPatternData}
                setPatternTempoMode={setPatternTempoMode}
                isPending={isPending}
                startTransition={startTransition}
              />
            )}

            {activeTab === "flex-slots" && (
              <SampleSlotsTable
                slots={metadata.sample_slots.flex_slots}
                slotPrefix="F"
                tableType="flex"
                slotUsage={slotUsage?.flex_usage}
                focusSlotId={focusFlexSlotId}
                projectPath={projectPath}
                projectName={projectName}
                memorySettings={metadata.memory_settings}
                isEditMode={isEditMode}
                audioPoolPath={audioPoolPath}
                onPoolFixed={refreshProjectData}
                onOpenFixProjectSamples={() => {
                  setToolsInitialOperation("fix_project_samples");
                  setActiveTab("tools");
                }}
                onSlotsUpdated={(updatedSlots) => {
                  // Merge updated slots into metadata
                  setMetadata(prev => {
                    if (!prev) return prev;
                    const newFlexSlots = [...prev.sample_slots.flex_slots];
                    for (const updated of updatedSlots) {
                      const idx = newFlexSlots.findIndex(s => s.slot_id === updated.slot_id);
                      if (idx >= 0) {
                        newFlexSlots[idx] = updated;
                      }
                    }
                    return {
                      ...prev,
                      sample_slots: {
                        ...prev.sample_slots,
                        flex_slots: newFlexSlots,
                      },
                    };
                  });
                }}
                onFlexRamUpdated={(freeMb, freeBytes) => {
                  setMetadata(prev => {
                    if (!prev) return prev;
                    return { ...prev, memory_settings: { ...prev.memory_settings, flex_ram_free_mb: freeMb, flex_ram_free_bytes: freeBytes ?? undefined } };
                  });
                }}
                onImportToAudioPool={(paths, destPath) => {
                  setIsTransferQueueOpen(true);
                  copyFilesToPool(paths, destPath);
                }}
                onImportToProject={importToProjectWithProgress}
                sidebarRefreshTrigger={sidebarRefreshTrigger}
                transfersOpen={isTransferQueueOpen}
                transferCount={transfers.length}
                transfersActive={activeTransfersCount > 0}
                transfersSucceeded={allTransfersSucceeded}
                transfersFailed={hasFailedTransfers}
                onToggleTransfers={() => setIsTransferQueueOpen(!isTransferQueueOpen)}
                onDragStateChange={(active) => { isDraggingRef.current = active; }}
                onSlotsReorganised={(moves) => handleSlotsReorganised('flex', moves)}
                onWriteHistoryChanged={writeHistory.refresh}
              />
            )}

            {activeTab === "static-slots" && (
              <SampleSlotsTable
                slots={metadata.sample_slots.static_slots}
                slotPrefix="S"
                tableType="static"
                slotUsage={slotUsage?.static_usage}
                focusSlotId={focusStaticSlotId}
                projectPath={projectPath}
                projectName={projectName}
                isEditMode={isEditMode}
                audioPoolPath={audioPoolPath}
                onPoolFixed={refreshProjectData}
                onOpenFixProjectSamples={() => {
                  setToolsInitialOperation("fix_project_samples");
                  setActiveTab("tools");
                }}
                onSlotsUpdated={(updatedSlots) => {
                  // Merge updated slots into metadata
                  setMetadata(prev => {
                    if (!prev) return prev;
                    const newStaticSlots = [...prev.sample_slots.static_slots];
                    for (const updated of updatedSlots) {
                      const idx = newStaticSlots.findIndex(s => s.slot_id === updated.slot_id);
                      if (idx >= 0) {
                        newStaticSlots[idx] = updated;
                      }
                    }
                    return {
                      ...prev,
                      sample_slots: {
                        ...prev.sample_slots,
                        static_slots: newStaticSlots,
                      },
                    };
                  });
                }}
                onImportToAudioPool={(paths, destPath) => {
                  setIsTransferQueueOpen(true);
                  copyFilesToPool(paths, destPath);
                }}
                onImportToProject={importToProjectWithProgress}
                sidebarRefreshTrigger={sidebarRefreshTrigger}
                transfersOpen={isTransferQueueOpen}
                transferCount={transfers.length}
                transfersActive={activeTransfersCount > 0}
                transfersSucceeded={allTransfersSucceeded}
                transfersFailed={hasFailedTransfers}
                onToggleTransfers={() => setIsTransferQueueOpen(!isTransferQueueOpen)}
                onDragStateChange={(active) => { isDraggingRef.current = active; }}
                onSlotsReorganised={(moves) => handleSlotsReorganised('static', moves)}
                onWriteHistoryChanged={writeHistory.refresh}
              />
            )}

            {activeTab === "tools" && projectPath && (
              <ToolsPanel
                projectPath={projectPath}
                projectName={projectName || ""}
                banks={banks}
                loadedBankIndices={loadedBankIndices}
                onBankUpdated={reloadBank}
                onProjectRefresh={refreshProjectData}
                sampleSlots={metadata.sample_slots}
                slotUsage={slotUsage}
                initialOperation={toolsInitialOperation}
                onInitialOperationConsumed={() => setToolsInitialOperation(undefined)}
              />
            )}

          </div>
        </div>
      )}
      <ScrollToTop />
      {toast && (
        <div className="toast-notification">
          <i className="fas fa-check"></i> {toast}
        </div>
      )}

      {/* Transfer progress panel for audio pool imports (bottom overlay) */}
      <TransferProgressPanel
        transfers={transfers}
        isOpen={isTransferQueueOpen}
        onClose={() => setIsTransferQueueOpen(false)}
        onCancelTransfer={cancelTransfer}
        onClearFinished={clearFinishedTransfers}
        onClearAll={clearAllTransfers}
        height={transferPaneHeight}
        onResizeStart={handleTransferResizeStart}
        className="transfer-queue-overlay"
      />

      {/* Overwrite confirmation modal for audio pool imports */}
      <OverwriteModal
        isOpen={overwriteModal.isOpen}
        fileName={overwriteModal.fileName}
        remainingFiles={overwriteModal.pendingFiles.slice(overwriteModal.currentIndex)}
        onOverwrite={handleOverwrite}
        onOverwriteAll={handleOverwriteAll}
        onSkip={handleSkip}
        onSkipAll={handleSkipAll}
        onCancel={handleCancelImport}
      />
    </main>
  );
}

export default ProjectDetail;
