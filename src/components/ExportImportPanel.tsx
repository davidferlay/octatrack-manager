import { useEffect, useMemo, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { open } from "@tauri-apps/plugin-dialog";
import { applyItemClick, type SelectionState } from "../utils/multiSelect";
import { formatBankName } from "./BankSelector";

export interface ExportImportPanelProps {
  projectPath: string;
  /** Bank names for labels; index 0 = Bank A. */
  banks: { name: string }[];
  /** Which banks exist on disk - the rest cannot be targeted. */
  loadedBankIndices: Set<number>;
  onBankUpdated?: (bankIndex: number) => void;
  onProjectRefresh?: () => void;
}

interface ExportedPackage {
  bank_index: number;
  path: string;
  slots_static: number;
  slots_flex: number;
}

type Mode = "export" | "import";

const DIR_KEY = "otm-export-dir";
const ZIP_KEY = "otm-export-zip";
const MULTI_HINT = " - shift-click for a range, ctrl-click to add";
const bankLetter = (i: number) => String.fromCharCode(65 + i);

export function ExportImportPanel({ projectPath, banks, loadedBankIndices }: ExportImportPanelProps) {
  const [mode, setMode] = useState<Mode>("export");
  const [bankSelection, setBankSelection] = useState<SelectionState>({ selection: [], anchor: null });
  const [destDir, setDestDir] = useState<string>(() => localStorage.getItem(DIR_KEY) ?? "");
  const [zip, setZip] = useState<boolean>(() => localStorage.getItem(ZIP_KEY) === "1");
  const [missingFiles, setMissingFiles] = useState(0);
  const [isExecuting, setIsExecuting] = useState(false);
  const [status, setStatus] = useState<{ kind: "ok" | "error"; message: string } | null>(null);

  const bankIndices = bankSelection.selection;
  const selectableBanks = useMemo(
    () => Array.from({ length: 16 }, (_, i) => i).filter((i) => loadedBankIndices.has(i)),
    [loadedBankIndices]
  );
  const selectionKey = bankIndices.join(",");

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
    const selected = await open({ directory: true, multiple: false, title: "Select the destination folder" });
    if (selected && typeof selected === "string") {
      setDestDir(selected);
      localStorage.setItem(DIR_KEY, selected);
    }
  }

  function chooseZip(value: boolean) {
    setZip(value);
    localStorage.setItem(ZIP_KEY, value ? "1" : "0");
  }

  async function execute() {
    setIsExecuting(true);
    setStatus(null);
    try {
      const packages = await invoke<ExportedPackage[]>("export_banks", {
        sourceProject: projectPath,
        bankIndices,
        destDir,
        zip,
      });
      setStatus({
        kind: "ok",
        message: `Exported ${packages.length} bank(s):\n${packages.map((p) => p.path).join("\n")}`,
      });
    } catch (e) {
      setStatus({ kind: "error", message: String(e) });
    } finally {
      setIsExecuting(false);
    }
  }

  return (
    <div className="tools-panels">
      <div className="tools-source-panel">
        <div className="tools-field">
          <div className="tools-toggle-group">
            <button type="button" className={`tools-toggle-btn ${mode === "export" ? "selected" : ""}`} onClick={() => setMode("export")}>Export</button>
            <button type="button" className={`tools-toggle-btn ${mode === "import" ? "selected" : ""}`} onClick={() => setMode("import")}>Import</button>
          </div>
        </div>

        <div className="tools-field">
          <div className="tools-toggle-group">
            <button type="button" className="tools-toggle-btn selected">Banks</button>
            <button type="button" className="tools-toggle-btn" disabled title="Coming later">Patterns</button>
            <button type="button" className="tools-toggle-btn" disabled title="Coming later">Parts</button>
          </div>
        </div>

        {mode === "import" && <div className="tools-hint">Import comes next</div>}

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
                        disabled={!loadedBankIndices.has(idx)}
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
                    onClick={() => setBankSelection({ selection: [], anchor: null })}
                    title="Deselect all banks"
                  >
                    None
                  </button>
                  <button
                    type="button"
                    className={`tools-multi-btn bank-btn tools-select-all ${bankIndices.length === selectableBanks.length && selectableBanks.length > 0 ? "selected" : ""}`}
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
              <button type="button" className="tools-toggle-btn" onClick={pickFolder}>Destination folder...</button>
              {destDir && <div className="tools-hint">{destDir}</div>}
            </div>

            <div className="tools-field">
              <label>Zip</label>
              <div className="tools-toggle-group">
                <button type="button" className={`tools-toggle-btn ${zip ? "selected" : ""}`} onClick={() => chooseZip(true)}>Yes</button>
                <button type="button" className={`tools-toggle-btn ${!zip ? "selected" : ""}`} onClick={() => chooseZip(false)}>No</button>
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

      {mode === "export" && (
        <div className="tools-actions">
          <button
            className="tools-execute-btn"
            onClick={execute}
            disabled={isExecuting || blocker !== null}
            title={blocker ?? "Export the selected banks"}
          >
            <i className="fas fa-file-export"></i>
            Execute
          </button>
          {status && (
            <div className={`tools-hint ${status.kind === "error" ? "tools-hint-error" : ""}`} style={{ whiteSpace: "pre-line" }}>
              {status.message}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
