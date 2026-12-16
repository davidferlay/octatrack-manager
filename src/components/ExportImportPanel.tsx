import { useEffect, useMemo, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { open } from "@tauri-apps/plugin-dialog";
import { applyItemClick, pairSourcesWithDests, type SelectionState } from "../utils/multiSelect";
import { ALL_ATTRIBUTES } from "../utils/slotAttributes";
import { useEscapeClose } from "../hooks/useEscapeClose";
import { formatBankName } from "./BankSelector";

export interface ExportImportPanelProps {
  projectPath: string;
  /** Bank names for labels; index 0 = Bank A. */
  banks: { name: string }[];
  /** Which banks exist on disk - the rest cannot be targeted. */
  loadedBankIndices: Set<number>;
  onBankUpdated?: (bankIndex: number) => void;
  onProjectRefresh?: () => void;
  /** ToolsPanel's Copy path / Open in file explorer menu. */
  onPathContextMenu?: (path: string, isDirectory?: boolean) => (e: React.MouseEvent) => void;
}

interface ExportedPackage {
  bank_index: number;
  path: string;
  slots_static: number;
  slots_flex: number;
}

interface BankPackage {
  project_path: string;
  name: string;
  temp: boolean;
  /** Banks with something in them: a package has only A, a regular project maybe more. */
  content_banks: number[];
  /** What the user opened, the zip or the folder: set here, not by the backend. */
  source: string;
  /** The banks to import, picked among content_banks, never none: set here, not by the backend. */
  pick: SelectionState;
}

/** Validations are per package and per picked banks. */
const pkgKey = (p: BankPackage) => `${p.project_path}#${p.pick.selection.join(",")}`;

interface PackageValidation {
  is_valid: boolean;
  missing_files: number;
  static_needed: number;
  flex_needed: number;
  static_dedup: number;
  flex_dedup: number;
  flex_memory_warning: string | null;
  error_message: string | null;
}

type Mode = "export" | "import";
type SlotPlacement = "keep_position" | "stack_from_first";
/** dir and files: an export's destination folder and package paths, listed under the message. */
type Status = { kind: "ok" | "error"; message: string; dir?: string; files?: string[] };

const DIR_KEY = "otm-export-dir";
const ZIP_KEY = "otm-export-zip";
const MULTI_HINT = " - shift-click for a range, ctrl-click to add";
const bankLetter = (i: number) => String.fromCharCode(65 + i);
const bankFile = (i: number) => `bank${String(i + 1).padStart(2, "0")}.work`;

function discardTemp(packages: BankPackage[]) {
  return Promise.all(packages.filter((p) => p.temp).map((p) =>
    invoke("discard_bank_package", { projectPath: p.project_path }).catch(() => {})));
}

function describeValidation(v: PackageValidation, banks: number[]): string {
  if (v.flex_memory_warning) return v.flex_memory_warning;
  if (!v.is_valid) return v.error_message ?? "Cannot import this package";
  const total = v.static_needed + v.flex_needed;
  const kinds = [
    v.static_needed > 0 ? `${v.static_needed} Static` : null,
    v.flex_needed > 0 ? `${v.flex_needed} Flex` : null,
  ].filter(Boolean).join(", ");
  const dedup = v.static_dedup + v.flex_dedup;
  return `Bank ${banks.map(bankLetter).join(", ")} + ${total} slot${total !== 1 ? "s" : ""} to copy${kinds ? ` (${kinds})` : ""}${dedup > 0 ? ` - ${dedup} already in destination and reused` : ""}`;
}

export function ExportImportPanel({ projectPath, banks, loadedBankIndices, onBankUpdated, onProjectRefresh, onPathContextMenu }: ExportImportPanelProps) {
  const [mode, setMode] = useState<Mode>("export");
  const [bankSelection, setBankSelection] = useState<SelectionState>({ selection: [], anchor: null });
  const [destDir, setDestDir] = useState<string>(() => localStorage.getItem(DIR_KEY) ?? "");
  const [zip, setZip] = useState<boolean>(() => localStorage.getItem(ZIP_KEY) === "1");
  const [missingFiles, setMissingFiles] = useState(0);
  const [isExecuting, setIsExecuting] = useState(false);
  // Outlives isExecuting by 300ms, as in ToolsPanel, so a fast run still shows it.
  const [showProgress, setShowProgress] = useState(false);
  const [progress, setProgress] = useState("");
  const [status, setStatus] = useState<Status | null>(null);
  useEscapeClose(() => setStatus(null), !!status);

  const [packages, setPackages] = useState<BankPackage[]>([]);
  const [openErrors, setOpenErrors] = useState<string[]>([]);
  const [destSelection, setDestSelection] = useState<SelectionState>({ selection: [], anchor: null });
  const [slotPlacement, setSlotPlacement] = useState<SlotPlacement>("keep_position");
  const [validations, setValidations] = useState<Record<string, PackageValidation>>({});
  const [confirming, setConfirming] = useState(false);
  useEscapeClose(() => setConfirming(false), confirming);

  function startExecuting(label: string) {
    setIsExecuting(true);
    setShowProgress(true);
    setProgress(label);
    setStatus(null);
  }

  function stopExecuting() {
    setIsExecuting(false);
    setTimeout(() => setShowProgress(false), 300);
  }

  // Unmount cleanup needs the latest list, not the one the effect closed over.
  const packagesRef = useRef<BankPackage[]>([]);
  packagesRef.current = packages;
  // An import still reads its packages after the panel is gone (tab change, Shift+digit,
  // leaving the project): it discards them itself when it ends.
  const importingRef = useRef(false);
  const unmountedRef = useRef(false);
  useEffect(() => {
    unmountedRef.current = false;
    return () => {
      unmountedRef.current = true;
      if (!importingRef.current) discardTemp(packagesRef.current);
    };
  }, []);

  const bankIndices = bankSelection.selection;
  const selectableBanks = useMemo(
    () => Array.from({ length: 16 }, (_, i) => i).filter((i) => loadedBankIndices.has(i)),
    [loadedBankIndices]
  );
  const selectionKey = bankIndices.join(",");

  // A result belongs to the choices that produced it.
  useEffect(() => { setStatus(null); }, [selectionKey, destDir, zip, mode]);

  // Only missing_files is read: the destination is irrelevant for an export.
  useEffect(() => {
    if (mode !== "export" || bankIndices.length === 0) {
      setMissingFiles(0);
      return;
    }
    let cancelled = false;
    invoke<{ missing_files: number }>("validate_bank_sample_slots", {
      sourceProject: projectPath,
      sourceBankIndices: bankIndices,
      destProject: projectPath,
      sampleScope: "referenced_only",
      slotPlacement: "keep_position",
    })
      .then((r) => { if (!cancelled) setMissingFiles(r?.missing_files ?? 0); })
      .catch(() => { if (!cancelled) setMissingFiles(0); });
    return () => { cancelled = true; };
    // bankIndices is derived from the selection; its join keys the effect.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, projectPath, selectionKey]);

  const blocker = bankIndices.length === 0
    ? "Select at least one bank"
    : !destDir
      ? "Choose a destination folder"
      : null;

  async function pickFolder() {
    try {
      const selected = await open({ directory: true, multiple: false, title: "Select the destination folder" });
      if (selected && typeof selected === "string") {
        setDestDir(selected);
        localStorage.setItem(DIR_KEY, selected);
      }
    } catch (e) {
      setStatus({ kind: "error", message: String(e) });
    }
  }

  function chooseZip(value: boolean) {
    setZip(value);
    localStorage.setItem(ZIP_KEY, value ? "1" : "0");
  }

  async function execute() {
    startExecuting(`Exporting Bank ${bankIndices.map(bankLetter).join(", ")}`);
    try {
      const packages = await invoke<ExportedPackage[]>("export_banks", {
        sourceProject: projectPath,
        bankIndices,
        destDir,
        zip,
      });
      setStatus({
        kind: "ok",
        message: `Exported ${packages.length} bank${packages.length === 1 ? "" : "s"} to`,
        dir: destDir,
        files: packages.map((p) => p.path),
      });
    } catch (e) {
      setStatus({ kind: "error", message: String(e) });
    } finally {
      stopExecuting();
    }
  }

  // Each picked bank of each package is one import.
  const items = packages.flatMap((p) => p.pick.selection.map((bank) => ({ p, bank })));
  const count = items.length;
  const destIndices = destSelection.selection;
  const importBlocker = count === 0
    ? "Open at least one package"
    : (count === 1 ? destIndices.length === 0 : destIndices.length !== count)
      ? count === 1 ? "Select at least one destination bank" : `Select the first of ${count} consecutive destination banks`
      : packages.some((p) => validations[pkgKey(p)]
          && (!validations[pkgKey(p)].is_valid || validations[pkgKey(p)].flex_memory_warning))
        ? "A package cannot be imported (see above)"
        : null;

  async function openPackages(selected: string | string[] | null) {
    if (!selected) return;
    const paths = Array.isArray(selected) ? selected : [selected];
    const errors: string[] = [];
    const opened: BankPackage[] = [];
    for (const path of paths) {
      try {
        const pkg = await invoke<Omit<BankPackage, "source" | "pick">>("open_bank_package", { path });
        const first = pkg.content_banks[0] ?? 0;
        opened.push({ ...pkg, source: path, pick: { selection: [first], anchor: first } });
      } catch (e) {
        errors.push(`${path}: ${String(e)}`);
      }
    }
    setOpenErrors(errors);
    if (opened.length > 0) {
      setPackages((prev) => [...prev, ...opened]);
    }
    setStatus(null);
  }

  async function pickPackages(directory: boolean) {
    try {
      const selected = directory
        ? await open({ directory: true, multiple: true })
        : await open({ multiple: true, filters: [{ name: "Zip", extensions: ["zip"] }] });
      await openPackages(selected as string | string[] | null);
    } catch (e) {
      setStatus({ kind: "error", message: String(e) });
    }
  }

  function pickSourceBank(index: number, bank: number, e: React.MouseEvent) {
    setPackages((prev) => prev.map((p, i) => {
      if (i !== index) return p;
      const pick = applyItemClick(p.pick, bank, { shift: e.shiftKey, ctrl: e.ctrlKey || e.metaKey }, (b) => p.content_banks.includes(b));
      return pick.selection.length > 0 ? { ...p, pick } : p;
    }));
    setStatus(null);
  }

  function removePackage(index: number) {
    const pkg = packages[index];
    if (pkg.temp) invoke("discard_bank_package", { projectPath: pkg.project_path }).catch(() => {});
    setPackages((prev) => prev.filter((_, i) => i !== index));
    setStatus(null);
  }

  // One bank to import: free multi-select. Several: a run of `count` consecutive banks.
  const runFits = (start: number, n = count) =>
    start + n <= 16 && Array.from({ length: n }, (_, i) => start + i).every((i) => loadedBankIndices.has(i));

  // Opening or removing packages preselects one bank per package: from the
  // current start if the run still fits there, else from the first bank it fits.
  useEffect(() => {
    setDestSelection((prev) => {
      const preferred = prev.anchor ?? 0;
      const start = count === 0 ? -1 : runFits(preferred) ? preferred : [...Array(16).keys()].find((i) => runFits(i)) ?? -1;
      return start < 0
        ? { selection: [], anchor: null }
        : { selection: Array.from({ length: count }, (_, i) => start + i), anchor: start };
    });
    // Only a change in the number of packages moves the selection.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [count]);

  function clickDestBank(idx: number, e: React.MouseEvent) {
    setStatus(null);
    if (count <= 1) {
      setDestSelection((prev) => applyItemClick(prev, idx, { shift: e.shiftKey, ctrl: e.ctrlKey || e.metaKey }, (i) => loadedBankIndices.has(i)));
    } else {
      setDestSelection({ selection: Array.from({ length: count }, (_, i) => idx + i), anchor: idx });
    }
  }

  const packagesKey = packages.map(pkgKey).join("|");
  useEffect(() => {
    if (packages.length === 0) { setValidations({}); return; }
    let cancelled = false;
    packages.forEach((p) => {
      invoke<PackageValidation>("validate_bank_sample_slots", {
        sourceProject: p.project_path,
        sourceBankIndices: p.pick.selection,
        destProject: projectPath,
        sampleScope: "referenced_only",
        slotPlacement,
      })
        .then((v) => { if (!cancelled && v) setValidations((prev) => ({ ...prev, [pkgKey(p)]: v })); })
        .catch(() => {});
    });
    return () => { cancelled = true; };
    // packages is keyed by its paths and picked banks.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [packagesKey, projectPath, slotPlacement]);

  async function executeImport() {
    setConfirming(false);
    startExecuting(`Importing into Bank ${destIndices.map(bankLetter).join(", ")}`);
    importingRef.current = true;
    let discarded = false;
    try {
      await invoke("backup_project_files", {
        projectPath,
        files: [...destIndices.map(bankFile), "project.work", "markers.work"],
        label: "import_bank",
        strict: true,
      });
      const options = {
        copySamples: true,
        sampleScope: "referenced_only",
        audioMode: "copy",
        slotPlacement,
        copyAttributes: true,
        attributeSelection: [...ALL_ATTRIBUTES],
      };
      // Banks already replaced when a later copy fails still need a refresh.
      const done: number[] = [];
      let failing: { name: string; bank: number } | null = null;
      try {
        // A project with a picker is named with its bank, a package is just its name.
        const itemName = ({ p, bank }: (typeof items)[number]) =>
          p.content_banks.length > 1 ? `${p.name} Bank ${bankLetter(bank)}` : p.name;
        if (count === 1) {
          failing = { name: itemName(items[0]), bank: destIndices[0] };
          await invoke("copy_bank", {
            sourceProject: items[0].p.project_path, sourceBankIndex: items[0].bank, destProject: projectPath,
            destBankIndices: destIndices, ...options,
          });
          done.push(...destIndices);
        } else {
          for (const pair of pairSourcesWithDests(items.map((_, i) => i), destIndices)) {
            const item = items[pair.src];
            failing = { name: itemName(item), bank: pair.dst };
            await invoke("copy_bank", {
              sourceProject: item.p.project_path, sourceBankIndex: item.bank, destProject: projectPath,
              destBankIndices: [pair.dst], ...options,
            });
            done.push(pair.dst);
          }
        }
      } catch (e) {
        done.forEach((i) => onBankUpdated?.(i));
        onProjectRefresh?.();
        const replaced = done.length > 0 ? `Imported Bank ${done.map(bankLetter).join(", ")}; ` : "";
        const where = count === 1 ? "" : ` -> Bank ${bankLetter(failing!.bank)}`;
        setStatus({ kind: "error", message: `${replaced}${failing!.name}${where} failed: ${String(e)}` });
        return;
      }
      destIndices.forEach((i) => onBankUpdated?.(i));
      onProjectRefresh?.();
      discarded = true;
      await discardTemp(packages);
      const imported = destIndices.length;
      setPackages([]);
      setOpenErrors([]);
      setDestSelection({ selection: [], anchor: null });
      setStatus({ kind: "ok", message: `Imported ${imported} bank${imported === 1 ? "" : "s"}: ${destIndices.map(bankLetter).join(", ")}` });
    } catch (e) {
      setStatus({ kind: "error", message: String(e) });
    } finally {
      importingRef.current = false;
      // The panel is gone: nobody else will discard them, imported or not.
      if (unmountedRef.current && !discarded) discardTemp(packagesRef.current);
      stopExecuting();
    }
  }

  const bankGrid = (
    selected: number[],
    onClick: (idx: number, e: React.MouseEvent) => void,
    isDisabled: (idx: number) => boolean,
  ) => (
    <div className="tools-multi-select banks-stacked">
      {[[0, 1, 2, 3, 4, 5, 6, 7], [8, 9, 10, 11, 12, 13, 14, 15]].map((row, rowIdx) => (
        <div className="tools-track-row-buttons" key={rowIdx}>
          {row.map((idx) => (
            <button
              key={idx}
              type="button"
              className={`tools-multi-btn bank-btn ${selected.includes(idx) ? "selected" : ""} ${isDisabled(idx) ? "disabled" : ""}`}
              disabled={isExecuting || isDisabled(idx)}
              onClick={(e) => onClick(idx, e)}
              title={loadedBankIndices.has(idx)
                ? `${banks[idx] ? formatBankName(banks[idx].name, idx) : `Bank ${bankLetter(idx)}`}${count <= 1 ? MULTI_HINT : ""}`
                : "Bank not loaded"}
            >
              {bankLetter(idx)}
            </button>
          ))}
        </div>
      ))}
    </div>
  );

  return (
    <div className="tools-panels tools-clear-panels">
      <div className="tools-source-panel tools-clear-panel">
        <div className="tools-field">
          <div className="tools-toggle-group">
            <button type="button" className={`tools-toggle-btn ${mode === "export" ? "selected" : ""}`} disabled={isExecuting} onClick={() => setMode("export")}>Export</button>
            <button type="button" className={`tools-toggle-btn ${mode === "import" ? "selected" : ""}`} disabled={isExecuting} onClick={() => setMode("import")}>Import</button>
          </div>
        </div>

        <div className="tools-field">
          <div className="tools-toggle-group">
            <button type="button" className="tools-toggle-btn selected">Banks</button>
            <button type="button" className="tools-toggle-btn" disabled title="Coming later">Patterns</button>
            <button type="button" className="tools-toggle-btn" disabled title="Coming later">Parts</button>
          </div>
        </div>

        {mode === "import" && (
          <>
            <div className="tools-field">
              <label>Packages</label>
              <div className="tools-toggle-group">
                <button type="button" className="tools-toggle-btn" disabled={isExecuting} onClick={() => pickPackages(false)}>Open .zip...</button>
                <button type="button" className="tools-toggle-btn" disabled={isExecuting} onClick={() => pickPackages(true)}>Open folder...</button>
              </div>
              {packages.map((p, i) => (
                <div className="tools-package-entry" key={`${p.project_path}-${i}`}>
                  <div className="tools-project-selector-btn tools-package-row" title={p.source} onContextMenu={onPathContextMenu?.(p.source, !p.temp)}>
                    <span className="tools-destination-path">{p.name}</span>
                    <button type="button" className="tools-destination-browse-label tools-package-remove" aria-label={`Remove ${p.name}`} title="Remove" disabled={isExecuting} onClick={() => removePackage(i)}>
                      <i className="fas fa-times"></i>
                      Remove
                    </button>
                  </div>
                  {p.content_banks.length > 1 && (
                    <div className="tools-package-banks">
                      <label>Banks to import</label>
                      <div className="tools-track-row-buttons">
                        {Array.from({ length: 16 }, (_, b) => (
                          <button
                            key={b}
                            type="button"
                            className={`tools-multi-btn ${p.pick.selection.includes(b) ? "selected" : ""}`}
                            aria-label={`Import Bank ${bankLetter(b)} of ${p.name}`}
                            title={p.content_banks.includes(b) ? `Import Bank ${bankLetter(b)}${MULTI_HINT}` : "Nothing in this bank"}
                            disabled={isExecuting || !p.content_banks.includes(b)}
                            onClick={(e) => pickSourceBank(i, b, e)}
                          >
                            {bankLetter(b)}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                  {validations[pkgKey(p)] && (
                    <div className={`tools-validation-status ${validations[pkgKey(p)].is_valid && !validations[pkgKey(p)].flex_memory_warning ? "valid" : "invalid"}`}>
                      {describeValidation(validations[pkgKey(p)], p.pick.selection)}
                    </div>
                  )}
                  {(validations[pkgKey(p)]?.missing_files ?? 0) > 0 && (
                    <div className="tools-validation-status warning">
                      {validations[pkgKey(p)].missing_files} audio file(s) missing in package
                    </div>
                  )}
                </div>
              ))}
              {openErrors.map((m, i) => <div className="tools-hint tools-hint-error" key={i}>{m}</div>)}
            </div>

            <div className="tools-field">
              <label>Destination banks</label>
              {bankGrid(
                destIndices,
                clickDestBank,
                (idx) => !loadedBankIndices.has(idx) || (count > 1 && !runFits(idx)),
              )}
              {count > 1 && <div className="tools-hint">{count} banks to import - destination locked to {count} consecutive banks</div>}
            </div>

            <div className="tools-field">
              <label>Slot Placement</label>
              <div className="tools-toggle-group">
                <button type="button" className={`tools-toggle-btn ${slotPlacement === "keep_position" ? "selected" : ""}`} disabled={isExecuting} onClick={() => setSlotPlacement("keep_position")}>Keep position</button>
                <button type="button" className={`tools-toggle-btn ${slotPlacement === "stack_from_first" ? "selected" : ""}`} disabled={isExecuting} onClick={() => setSlotPlacement("stack_from_first")}>Stack from first</button>
              </div>
            </div>
          </>
        )}

        {mode === "export" && (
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
                        className={`tools-multi-btn bank-btn ${bankIndices.includes(idx) ? "selected" : ""} ${!loadedBankIndices.has(idx) ? "disabled" : ""}`}
                        disabled={isExecuting || !loadedBankIndices.has(idx)}
                        onClick={(e) => setBankSelection((prev) =>
                          applyItemClick(prev, idx, { shift: e.shiftKey, ctrl: e.ctrlKey || e.metaKey }, (i) => loadedBankIndices.has(i)))}
                        title={loadedBankIndices.has(idx)
                          ? `${banks[idx] ? formatBankName(banks[idx].name, idx) : `Bank ${bankLetter(idx)}`}${MULTI_HINT}`
                          : "Bank not loaded"}
                      >
                        {bankLetter(idx)}
                      </button>
                    ))}
                  </div>
                ))}
                <div className="tools-select-actions">
                  <button
                    type="button"
                    className="tools-multi-btn bank-btn tools-select-all"
                    disabled={isExecuting}
                    onClick={() => setBankSelection({ selection: [], anchor: null })}
                    title="Deselect all banks"
                  >
                    None
                  </button>
                  <button
                    type="button"
                    className={`tools-multi-btn bank-btn tools-select-all ${bankIndices.length === selectableBanks.length && selectableBanks.length > 0 ? "selected" : ""}`}
                    disabled={isExecuting}
                    onClick={() => setBankSelection((prev) =>
                      prev.selection.length === selectableBanks.length
                        ? { selection: [], anchor: null }
                        : { selection: selectableBanks, anchor: selectableBanks[0] ?? null })}
                    title="Select all banks"
                  >
                    All
                  </button>
                </div>
              </div>
            </div>

            <div className="tools-field">
              <label>Destination folder</label>
              <button type="button" className="tools-project-selector-btn" aria-label="Destination folder" title={destDir || "Browse..."} disabled={isExecuting} onClick={pickFolder} onContextMenu={destDir ? onPathContextMenu?.(destDir, true) : undefined}>
                <span className="tools-destination-path">{destDir || "Choose a destination folder..."}</span>
                <span className="tools-destination-browse-label">
                  <i className="fas fa-folder-open"></i>
                  Browse
                </span>
              </button>
            </div>

            <div className="tools-field">
              <label>Zip</label>
              <div className="tools-toggle-group">
                <button type="button" className={`tools-toggle-btn ${zip ? "selected" : ""}`} disabled={isExecuting} onClick={() => chooseZip(true)}>Yes</button>
                <button type="button" className={`tools-toggle-btn ${!zip ? "selected" : ""}`} disabled={isExecuting} onClick={() => chooseZip(false)}>No</button>
              </div>
            </div>

            {missingFiles > 0 && (
              <div className="tools-validation-status">
                {missingFiles} audio file(s) missing in source - consider Fix Missing Samples first
              </div>
            )}
          </>
        )}
      </div>

      {(mode === "export" || mode === "import") && (
        <div className="tools-actions">
          <button
            className="tools-execute-btn"
            onClick={mode === "export" ? execute : () => setConfirming(true)}
            disabled={isExecuting || (mode === "export" ? blocker !== null : importBlocker !== null)}
            title={(mode === "export" ? blocker : importBlocker) ?? (mode === "export" ? "Export the selected banks" : "Import the opened packages")}
          >
            {isExecuting ? (
              <>
                <span className="loading-spinner-small"></span>
                Processing
              </>
            ) : (
              <>
                <i className="fas fa-file-export"></i>
                Execute
              </>
            )}
          </button>
        </div>
      )}

      {/* ToolsPanel's progress modal: it also keeps the mouse off the panel and the header tabs */}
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
              <p>{progress}</p>
            </div>
          </div>
        </div>
      )}

      {/* ToolsPanel's status modal */}
      {status && (
        <div className="modal-overlay" onClick={() => setStatus(null)}>
          <div className={`modal-content ${status.kind === "error" ? "error-modal" : "success-modal"}`} onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h3>
                <i className={`fas ${status.kind === "error" ? "fa-exclamation-circle" : "fa-check-circle"}`}></i>
                {status.kind === "error" ? "Error" : "Success"}
              </h3>
              <button className="modal-close" onClick={() => setStatus(null)}>×</button>
            </div>
            <div className="modal-body">
              <p className={status.dir ? "export-status-message" : undefined} style={{ overflowWrap: "anywhere" }}>{status.message}</p>
              {status.dir && (
                <p className="export-status-dir" onContextMenu={onPathContextMenu?.(status.dir, true)}>{status.dir}</p>
              )}
              {status.files?.map((f) => (
                <p className="export-status-file" key={f} title={f} onContextMenu={onPathContextMenu?.(f, !f.endsWith(".zip"))}>
                  <i className={`fas ${f.endsWith(".zip") ? "fa-file-archive" : "fa-folder"}`}></i>
                  {f.split(/[\\/]/).pop()}
                </p>
              ))}
            </div>
          </div>
        </div>
      )}

      {confirming && (
        <div className="modal-overlay" onClick={() => setConfirming(false)}>
          <div className="modal-content" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h3>Import</h3>
            </div>
            <div className="modal-body">
              <p>Replace {destIndices.length > 0 ? `Bank ${destIndices.map(bankLetter).join(", ")}` : "the selected banks"} with the imported {count === 1 ? "bank" : "banks"}?</p>
              <p style={{ fontSize: "0.95rem", fontStyle: "italic", color: "var(--elektron-text-secondary)" }}>This cannot be undone.<br />A backup will be available in project directory.</p>
            </div>
            <div className="modal-footer">
              <div className="modal-buttons-row">
                <button className="modal-button" onClick={() => setConfirming(false)}>Cancel</button>
                <button className="modal-button primary" onClick={executeImport}>Import</button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
