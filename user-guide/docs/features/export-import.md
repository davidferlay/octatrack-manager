---
sidebar_position: 18
---

# Export / Import

Export / Import saves banks outside of any project, as standalone packages, and brings them back into a project later. A package outlives the project it came from, so it works as a backup, a library of sketches, or a way to share a bank with other Octatrack users who do not have your Audio Pool.

It can be found in the Tools tab of the project page. Pick "Export / Import" in the operation list, then switch between Export and Import with the mode toggle. The content selector offers Banks; Patterns and Parts are listed but disabled ("Coming later").

For moving a bank between two projects that are both available, [Copy Banks](./copy-bank.md) is more direct.

## What a package is

A package is a regular Octatrack project that holds one bank. That bank sits in bank A, and the package contains:

- the bank itself: Parts, Patterns, and saved Parts
- only the sample slots that bank uses, including the ones used by saved Parts and by sample locks, with their Audio Editor settings
- every audio file those slots point to, with its `.ot` sidecar if there is one. Files that came from the Audio Pool are copied into the package

Because a package is a plain project, it can be opened by the app like any other. Copying the package folder into a Set on the CF card should let the Octatrack load it as a project, and bank A should play as the source bank did. This has not been verified on hardware yet.

### Not included

Project-level data stays behind:

- project tempo (per-pattern tempo lives in the bank and does travel with it)
- arrangements
- MIDI settings
- mixer settings

## Exporting

1. Choose Export, content Banks.
2. Select the banks to export: click for one, shift-click for a range, ctrl-click to add individual banks, or use the None / All row underneath.
3. Pick a destination folder. The app remembers it across restarts.
4. Choose Zip Yes or No. It starts at No and is remembered too.
5. Execute.

![Export / Import - Export of bank A](/img/screenshots/tools-export.png)

One package is created per bank, so exporting three banks gives three packages.

If some audio files the bank uses are missing from disk, a warning says so. The export still runs; the missing files are simply absent from the package.

An existing package with the same name is never overwritten.

### Folder or zip

- Folder: a project folder, ready to open in the app or copy to a Set. It carries about 9 MiB of empty padding (the unused banks and arrangements of a project)
- Zip: one `.zip` file holding that same folder, convenient to share. The padding compresses to almost nothing

### Package name

Packages are named automatically:

```
<project>_<bank letter>_<DDMonYYYY>-<HHMMSS>
```

For example `TECHNO5r_C_24Nov2026-233012`. The name is at most 32 characters; when the project name is too long, the project part is shortened. To use another name, rename the folder or zip in your file manager.

## Importing

1. Choose Import.
2. Click "Open .zip..." or "Open folder..." and pick packages. Several can be picked at once. Each package that opens gets a validation line. A regular project can be opened too: when more than one of its banks holds something, a "Banks to import" picker appears under it, with bank A (or the first used bank) chosen and empty banks disabled. Shift-click picks a range, Ctrl-click adds or removes a bank; at least one bank stays picked. A file that is not a bank package is not added to the list; its error shows as a separate red line under the package list.
3. Choose the destination banks in the current project. One destination bank per bank to import is preselected, from bank A or from the bank already chosen. With several banks to import, the destination is locked to as many consecutive banks, in the order listed (packages first to last, and within a project its banks A to P).
4. Choose Slot Placement:
   - Keep position: each sample keeps its slot number when that slot is free, otherwise it takes the first free slot
   - Stack from first: samples are placed in the first free slots, one after another
5. Execute and confirm. The confirmation names the banks that will be replaced.

![Export / Import - Import of a package into bank A](/img/screenshots/tools-import.png)

With a package and a regular project opened together, the project gets its Banks to import picker, and the destination is locked to two consecutive banks:

![Export / Import - Import of a package and a project](/img/screenshots/tools-import-project.png)

<img src={require('@site/static/img/screenshots/tools-import-confirm.png').default} alt="Import confirmation" style={{width: '57%', display: 'block', margin: '0 auto'}} />

Importing reads bank A of a package, or the banks picked in a regular project, and each replaces its destination bank completely. A bank counts as empty when its file is identical to most of the project's other bank files, which is how untouched banks look.

:::warning
An import cannot be undone in the app. Before anything is written, the app automatically backs up the files it is about to change (see [Automatic Backups](../getting-started/quick-start.md#automatic-backups)), so the previous state can be restored by hand from the project directory.
:::

## Samples on import

Imported audio always goes into the project folder, never into the Audio Pool.

- If a file with the same name already exists in the project and is a different file, the incoming one is copied as `name-2.wav` (then `-3`, and so on), together with its `.ot` sidecar. Nothing already in the project is overwritten
- An existing slot is reused only when its file and its Audio Editor settings (gain, BPM, timestretch, loop, trim, slices and so on) are identical to the incoming ones. The same file with another trim gets a slot of its own
- Sample locks and the slots used by saved Parts follow the sample to its new slot, in both the Flex and Static pools

The validation line of each package shows how many samples are already in the destination and will be reused. The same rules apply to Copy Banks, see [Copy Sample Slots](./copy-sample-slots.md).

## Safety

A zip is refused when an entry tries to write outside its extraction folder, or when an entry turns out larger than its declared size. Zips made on macOS, with their `__MACOSX` folder, and zips with the package inside a top-level folder are both handled. Zips must use the standard deflate compression.
