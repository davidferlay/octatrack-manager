---
sidebar_position: 7
sidebar_label: Manage Sample Slots
---

# View & Manage Sample Slots

The Sample Slots tabs (**Flex** and **Static**) allow you to browse and manage the 256 samples assigned to your project. This is a powerful view for finding specific sounds and understanding how your project's samples are organized.

In **View mode** the table is read-only. Switch to **Edit mode** (the toggle in the project header, or press <kbd>E</kbd>) to assign new samples to slots, clear assignments or reset slot attributes. See [Assigning & Managing Samples](#assigning--managing-samples) below.

![Sample Slots - Flex Table](/img/screenshots/sample-slots-flex.png)

## Static vs. Flex Slots

The Octatrack manages memory in two distinct ways:

- **Static Slots (128):** Samples are streamed directly from the CF card. Generaly used for long recordings, backing tracks, or large sample libraries.
- **Flex Slots (128):** Samples are loaded into the Octatrack's RAM. Generaly used for real-time manipulation, slicing, and intensive sound design.

### Flex RAM Capacity

The Flex sample slots table displays the available Flex RAM in the toolbar (e.g., **FREE MEM: 57.4 MB**). This reproduces the exact behavior of the Octatrack's free memory indicator displayed in its Flex Sample Slot list menu.

<img src={require('@site/static/img/screenshots/sample-slots-free-mem.png').default} alt="FREE MEM in the Flex slots toolbar" style={{width: '32%', display: 'block', margin: '0 auto'}} />

The total Octatrack RAM is 85.5 MB. The available capacity for Flex samples depends on:

- **Reserved Recorder Buffers:** Each recorder reserves `length × 44100 × 2 channels × bytes_per_sample` bytes. The byte depth is 2 for 16-bit recording or 3 for 24-bit recording.
- **Loaded Flex samples:** Every slot counts, even when several hold the same file. A sample takes 2 bytes per sample and channel, or 3 for a 24-bit file when **Flex Format** is 24-bit.
- **Pages:** The Octatrack hands out this memory in pages of 6144 bytes, so each recorder and each sample is rounded up to the next page.

The value is displayed with 1 decimal place (for values ≥ 10 MB) or 2 decimal places (for values < 10 MB), using floor truncation (same as Octatrack).

![Sample Slots - Static Table](/img/screenshots/sample-slots-static.png)

---

## Exploring the Table

Every row in the table represents a slot (S1–S128 or F1–F128). The table provides several pieces of information:

| Column | What it shows |
|--------|----------------|
| **Slot** | The slot number (prefixed with "S" for Static or "F" for Flex). |
| **Name** | The filename of the sample. Hover on it to display the full file path - relative to project's folder. |
| **Compatibility** | Whether or not the audio file is compatible with Octatrack's audio engine. Uses same icons as on Octatrack. |
| **Status** | Whether or not the audio file is found at the exact location set for Sample Slot. |
| **Usage** | If and where the slot is used across the project. See [Slot Usage](#slot-usage) below. |
| **Source** | Whether the audio file is located in Project's directory or the Set's Audio pool. |
| **Gain** | The gain of that sample slot, in dB, from -24.0 to +24.0. A slot at 0.0 is untouched. |
| **Timestretch** | Shows the timestretch mode (Off, Normal, Beat). |
| **Loop** | Whether the sample loops: Off, On, or Ping Pong. |

<div style={{display: 'flex', gap: '0.75rem', alignItems: 'flex-start', justifyContent: 'center'}}>
  <img src={require('@site/static/img/screenshots/sample-slots-hover-compat.png').default} alt="Sample Slots - Hover compat" style={{width: '34%'}} />
  <img src={require('@site/static/img/screenshots/sample-slots-hover-status.png').default} alt="Sample Slots - Hover status" style={{width: '29%'}} />
  <img src={require('@site/static/img/screenshots/sample-slots-hover-source.png').default} alt="Sample Slots - Hover source" style={{width: '32%'}} />
</div>

### Filtering and Sorting

Each column cna be sorted or filtered:
- **Filter:** Click on the 3 dots menu in column header to filter the slots form existing values.
- **Sort:** Click on any column header to sort the slots by name, path, gain, etc.

<img src={require('@site/static/img/screenshots/sample-slots-flex-filters-col-filter.png').default} alt="Sample Slots - Column filter" style={{width: '46%', display: 'block', margin: '0 auto'}} />

Additionally, you can also use these advanced features:
- **Hide Empty:** Toggle the switch to focus only on slots that have a sample assigned.
- **Search:** Type a name to filter the list instantly.
<div style={{display: 'flex', gap: '0.75rem', alignItems: 'flex-start', justifyContent: 'center'}}>
  <img src={require('@site/static/img/screenshots/sample-slots-hide-empty.png').default} alt="Sample Slots - Hide Empty" style={{width: '17%'}} />
  <img src={require('@site/static/img/screenshots/sample-slots-search-bar.png').default} alt="Sample Slots - Search bar" style={{width: '19%'}} />
</div>


### Slot Usage

The **Usage** column tells you at a glance whether a slot matters to the project, with up to two badges:

- A blue **✓ N** badge counts the places where the slot audibly plays:
    - Track machines that actually have trigs
    - Sample locks on pattern steps
- A gray **○ N** badge counts silent references:
    - Machine assignments on tracks that never trig
    - Slots referenced by patterns whose bank contains no trigg at all are ommited (to avoid false positives from default project's assignements)

Click a badge to see the exact locations:

- Machine assignments read **Bank A (1) · Part 1 · T1 · Machine**.
- Sample locks read **Bank B (2) · Pattern 5 · T3 · Step 12 · Lock**.

<img src={require('@site/static/img/screenshots/sample-slots-usage-popover.png').default} alt="Usage popover of a Flex slot" style={{width: '56%', display: 'block', margin: '0 auto'}} />

The column can be filtered by values: Used (plays), "Referenced, not triggered" and "Unused".


### Column Preferences
You can customize which columns are visible. Click the column menu icon in the toolbar to toggle column visibility. These preferences are remembered across sessions.

<img src={require('@site/static/img/screenshots/sample-slots-flex-filters-bis-col-selec.png').default} alt="Sample Slots - Column selector" style={{width: '18%', display: 'block', margin: '0 auto'}} />

### Playback

An audio player is available the bottom of the page. Select an item from either the sample slots or the Audio Pool pane to play it:
- Double-click a slot or a pool file to play it right away. You can also right-click it and choose **Play**.
- Use <kbd>↑</kbd> / <kbd>↓</kbd> to move to the previous / next slot and play it as you go.
- Press <kbd>Space</kbd> to **play / pause** the loaded sample.
- Hold <kbd>Ctrl</kbd> and press <kbd>←</kbd> / <kbd>→</kbd> to scrub backward / forward the timeline; or drag the play head to any position.
- Drag **VOL** up/down to change volume. You can also scroll over it, or hold <kbd>Ctrl</kbd> and press <kbd>↑</kbd> / <kbd>↓</kbd>.
- Click **LOOP** or use <kbd>Shift</kbd> + <kbd>L</kbd> to toggle sample repeat.
- Click **AUTO** or use <kbd>Shift</kbd> + <kbd>Enter</kbd>) to toggle auto playback when selecting a slot or file.

![Audio player at the bottom of the sample slots page](/img/screenshots/sample-slots-playback.png)

With the Audio Pool pane open:

![Audio player with the Audio Pool pane open](/img/screenshots/sample-slots-playback-pane.png)

Common audio formats are supported: WAV, AIFF (`.aif`, `.aiff`, `.aifc`), FLAC, MP3, OGG/Opus, and M4A/AAC.

The player is also available from [Audio Pool](audio-pool.md#playback).

---

## Assigning & Managing Samples

All slot-editing actions require **Edit mode** (toggle in the project header, or press <kbd>E</kbd>). In View mode the same controls are visible but disabled, with a tooltip reminding you to switch to Edit mode.

Whenever you enter Edit mode, Octatrack Manager first backs up the project files it is about to modify.

<img src={require('@site/static/img/screenshots/sample-slots-edit-mode-toggle.png').default} alt="View / Edit mode toggle" style={{width: '42%', display: 'block', margin: '0 auto'}} />

### The Audio Pool pane

When a project belongs to a Set that has an `AUDIO/` pool, an **Audio Pool toggle** icon appears in the slot table toolbar (top left corner). Click it - or press <kbd>A</kbd> - to open the Audio Pool pane. From there you can drag samples straight from your pool onto slots without leaving the project.

![Audio Pool pane open next to the slot table](/img/screenshots/sample-slots-audio-pool-pane.png)

- **Browse:** Double-click a folder to enter it. The bottom path row shows the current path, a **Reset to AUDIO directory** button to jump straight back to the pool root, and the up (↑) button to go back one level at a time.
- **Search recursively:** Type in the search box to match files and folders in the current directory and all of its subfolders. A small spinner shows up while search is in progress. Clear the box to return to the plain directory listing.
- **Full path on hover:** Hover any item to see its path relative to the pool root (e.g. `AUDIO/Drums/kick.wav`).
- **Location is remembered:** The pane and the full [Audio Pool page](audio-pool.md) share the directory you are browsing, so opening one from the other keeps your place.
- **Import into the pool:** Click the **Import** dropdown button to import and convert files or directories to Audio Pool on the fly Files… or a whole Folder… (recursive) into the directory you are browsing.
- **Check compatibility:** The **Compat** column shows the Octatrack face icons for each pool file. Right-click an incompatible file and choose **Convert to Octatrack format** to fix it in place - slot references across the Set's projects are updated automatically (after a backup). See [Fixing Incompatible Files](audio-pool.md#fixing-incompatible-files).
- **See this project's own usage:** The **Usage** column shows the same blue **✓ N** / gray **○ N** badges as the [Audio Pool page](audio-pool.md#browsing-the-pool), but scoped to *this project only* - hover the column header for a reminder of that. Open the full Audio Pool page instead for a Set-wide view of who else uses a file.
- **Rename an audio file**: Right-click it and choose "Rename...". Sample slots pointing at it are automatically updated across every project of the Set (after a backup).
- **Open the full page:** Click the second top left icon to nevigate to the complete [Audio Pool](audio-pool.md) page of current Set. Once there, click the **Back to project** button (top left corner) to go back to the project you came from.

<div style={{display: 'flex', gap: '0.75rem', alignItems: 'flex-start', justifyContent: 'center'}}>
  <img src={require('@site/static/img/screenshots/sample-slots-open-pool-page.png').default} alt="Open the Audio Pool page for this Set" style={{width: '39%'}} />
  <img src={require('@site/static/img/screenshots/sample-slots-back-to-project.png').default} alt="Back to project button" style={{width: '52%'}} />
</div>

### Assigning samples to slots

Samples can be assigned to slots in several ways while in Edit mode:

- **Drag from the Audio Pool pane:** Drag one or more files onto a slot row. The drop target highlights while you hover. Selecting several files (or dragging a whole folder) fills **consecutive empty slots** starting at the drop target.
- **Drag from your computer:** Drag audio files or folders directly from OS file manager onto a slot. They are copied into project's directory (and [automatically converted](audio-pool.md#automatic-conversion) to Octatrack-supported format if needed) before being assigned.
- **Pool item right-click:** Right-click a file in the pane for **Assign to first empty slot**, or - when a slot is selected - **Assign to selected slot**.
- **Slot right-click:** Right-click a slot for **Import audio file(s) from system** or **Import audio directory from system** to bring files in from disk and assign them starting at selected slot.

:::note
The Octatrack only reads file and folder names made of letters without accents, digits, common signs and Western European accents (é, ñ, ã, ü...). A sample named with other characters, such as Japanese letters, emoji, curly quotes or long dashes, is skipped with a message: rename it first.

It also only opens files whose path from the root of the card is 259 characters or less, for instance `/MY SET/AUDIO/Drums/Kicks/kick.wav`. A sample past that is skipped with a message: shorten its name or the folders it sits in.
:::

![Dragging a sample from the Audio Pool pane onto a slot](/img/screenshots/sample-slots-drag-from-pool.png)

![Dragging an audio file from the OS file manager onto a slot](/img/screenshots/sample-slots-drag-from-computer.png)

A Transfers panel tracks the progress of these copies and conversions, similar to the [Progress Tracking](audio-pool.md#progress-tracking) pane on the Audio Pool page.

![Transfers panel showing copy progress](/img/screenshots/sample-slots-transfers.png)

![Audio Pool item right-click menu](/img/screenshots/sample-slots-pool-menu.png)

<img src={require('@site/static/img/screenshots/sample-slots-slot-menu-empty.png').default} alt="Right-click menu on an empty slot" style={{width: '59%', display: 'block', margin: '0 auto'}} />

A sample assigned to an **empty** slot will take on default attribute values (gain, timestretch, trig quantization, loop mode and trim length). Assigning a sample onto a **filled** slot keeps the slot's gain, loop mode, timestretch and trig quantization, and sets what belongs to the sample: its tempo and trim are those of the new sample, and the loop point and slices of the old one are removed.

### Managing existing assignments

Right-click to any slot (in Edit mode) for operations:

<img src={require('@site/static/img/screenshots/sample-slots-slot-menu.png').default} alt="Right-click menu on a filled slot" style={{width: '59%', display: 'block', margin: '0 auto'}} />

- **Copy slot** - remembers the slot, or the slots of the selection it is part of (empty ones are left out). Also <kbd>Ctrl</kbd> + <kbd>C</kbd>.
- **Paste slot (sample & attributes)** - turns the slot into a copy of the copied one: its sample and all its attributes (gain, timestretch, loop, trig quantization, trim, loop point, slices). Also <kbd>Ctrl</kbd> + <kbd>V</kbd>.
- **Paste sample assignment only** - assigns the copied slot's sample and keeps this slot's gain, loop mode, timestretch and trig quantization. Tempo, trim, loop point and slices follow the sample. An empty slot gets the attributes the Octatrack gives a newly assigned sample. Also <kbd>Ctrl</kbd> + <kbd>Shift</kbd> + <kbd>V</kbd>.

Paste works across the Flex and Static tabs. One copied slot pastes into the right-clicked slot, or into every slot of the selection it is part of. Several copied slots paste as a block, in their order, from the right-clicked slot down. Paste is greyed out, and its tooltip says why, when the block would run past slot 128 or the Flex RAM left is too small for the samples it brings.

- **Clear sample & reset attributes** - same result as "Clear" operation on the Octatrack.
- **Clear sample assignment** - removes the sample but keeps slot's attributes.
- **Reset attributes to defaults** - restores attributes to default values while keeping the sample.
- **Convert to Octatrack format** - only enabled for a slot whose file exists and isn't already compatible; converts that one file in place (after a backup) without leaving the Sample Slots tab. See [Fixing Incompatible Project Samples](#fixing-incompatible-project-samples) below.

Multiple Sample Slots can be selected at once to perform these operations using:
- <kbd>Shift</kbd>-click to select a range.
- <kbd>Ctrl</kbd>/<kbd>Cmd</kbd>-click to slect slots ndividual.

If the sample has a sibling `.ot` settings file in the project folder, Reset backs it up to the project's `backups/` folder and removes it, so assigning the sample again does not bring the old settings back. A `.ot` in the Audio Pool is left in place: other projects read it when they assign that sample.

Pressing keyboard <kbd>Delete</kbd> (or <kbd>Backspace</kbd>) clears the sample from any slot that has one, or resets attributes on a slot that is already empty - so pressing it twice on the same slot first clears the sample, then resets its attributes (same result as "Clear sample & reset attributes").

Three more operations can be found when right-clicking on Sample Slots, available in View mode too:

- **Play** - plays the slot's sample (same as double-clicking the slot).
- **Open in file explorer** - reveals the slot's sample (or a pool item) in your OS file manager.
- **Copy path to clipboard** - copies the absolute path of the slot's sample or a pool item.

### Reorganising slots

In Edit mode you can rearrange the Flex and Static lists.

There are four ways to do it:

- **Drag a slot** onto another slot. Dropped on a free slot, it moves there. Dropped on a taken slot, the two swap.
- **Drag a selection.** Select with <kbd>Shift</kbd>-click (a run) and/or <kbd>Ctrl</kbd>/<kbd>Cmd</kbd>-click (single slots), then drag:
    - The selected slots land as one continuous block starting at the drop slot, in their current slot order.
    - Empty slots in the selection are left behind.
    - Taken slots in the way are pushed down, each pushing the next, until there is enough room.
- **Move to slot...** In Edit mode, right-click a taken slot and choose it, then pick the target on the slider (or with the arrow keys) and press Move or <kbd>Enter</kbd>:
    - The window shows where the slots come from and where they go, with what the target holds now (for a selection: whether the slots it lands on are empty, or how many will be pushed down).
    - The slider's track maps the 128 slots: taken ones are shaded and a blue pin marks each slot being moved.
    - Hovering or dragging the slider shows the slot it points at, and what it holds, above the thumb. It works with any sort or filter.
- **Tidy** in the toolbar (Edit mode only) sorts the list:
    - Choose between several sorting modes: File name (A to Z), File name (Z to A), Duration (longest first), Duration (shortest first), or Folder/file name.
    - Shuffle puts the slots in a random order, a new one each time. Samples from the same folder are kept apart wherever possible, so scrolling the slots or a sample lock on the Octatrack always lands on something different. Undo brings the previous order back.
    - When the selection is one continuous run of slots (for example made with <kbd>Shift</kbd>-click), an option is available to apply sorting only to selection, instead of all slots.

What follows a moved slot:

- The slot's sample, attributes and markers.
- Every Part's slot assignment, in the edited and the saved copy, in all banks and for any machine.
- Trig sample locks on tracks whose Part runs a Flex or Static machine, through the list that machine plays from. Locks on Thru, Neighbor and Pickup tracks are left as they are.
- A reference to an empty slot keeps pointing at an empty slot.

Before writing, every file the move will write is copied to the project's `backups/` folder, and the whole move or Tidy is one step for Undo (see [Undo / Redo](undo-redo.md)). Only the working (`.work`) files are written: the device's last-saved copy (`.strd`) is left as it was, like every other edit the app makes.

### Fixing Incompatible Project Samples

Each Flex/Static tab's toolbar shows a health glyph next to the slot count (hidden while the Audio Pool pane is open): an orange badge with a wrench icon and the number of slots referencing an audio file the Octatrack can't play, or a green check when every referenced file is compatible. Click it - or select **Fix Incompatible Samples** from the **Tools** tab operation dropdown - to fix every incompatible file this project touches in one pass. To fix a single slot without leaving the tab, right-click it (in Edit mode) and choose **Convert to Octatrack format** - see [Managing existing assignments](#managing-existing-assignments) above.

See [Fix Incompatible Samples](fix-incompatible-samples.md) for the full walkthrough of both tools.

---

## How Sample Settings Are Stored

The Octatrack stores Audio Editor (AED) settings for each sample slot across multiple files:

| Data | File | Format |
|------|------|--------|
| Gain, BPM, loop mode, timestretch, trig quantization | `project.work` / `project.strd` | Text (per-slot `[SAMPLE]` blocks) |
| Trim points, loop points, slices | `markers.work` / `markers.strd` | Binary (per-slot entries) |

These files live inside the project directory and are always used by the Octatrack when loading a project.

### About `.ot` Files

`.ot` files are optional sidecar files created explicitly by the user on the Octatrack hardware via the Audio Editor's **FILE** menu (**Save Sample Settings**, **Save Sample Copy**, or **Save and Assign Sample**). They bundle both attributes and markers into a single file alongside the audio file.

:::important
The Octatrack reads a `.ot` when its sample is loaded into a slot, whether the pair sits in the project folder or in the Audio Pool (`AUDIO/` folder), and copies its settings into the slot. From then on the slot plays its own copy in `project.work` and `markers.work`: editing the `.ot` later does not change slots already assigned.
:::

### Importing a Sample With Its `.ot`

When audio is imported from your computer, into a slot (dropped on a slot row, or with Import audio file(s) / directory from system) or into the Audio Pool, a `.ot` next to each file comes along with it:

- It is copied next to the imported audio, under the imported file's name. Only WAV and AIFF files carry their `.ot`: the Octatrack plays no other format, so it never made one for them.
- When the audio is resampled to 44.1 kHz on import, the `.ot` is rescaled with it, so its trim, loop point and slices still land on the same sounds.
- A `.ot` reaching past the end of its audio is still used, its positions cut to the audio's length, as the Octatrack does. A `.ot` that can't be read is left out.
- When the import replaces a file that had a `.ot`, that old `.ot` is moved out of the way first: to the project's `backups/` folder in a project, renamed with a `.bak` ending in the Audio Pool. It stays when another file of the same name (such as `kick.aif` beside `kick.wav`) still uses it and the imported file brings none.

Assigning a sample then gives the slot the settings of the `.ot` next to it, as the Octatrack does when loading a sample, whether the sample sits in the project folder or in the Audio Pool. Which of BPM or trim length the slot keeps follows the setting that had priority in the `.ot` (the arrow next to ORIGINAL TEMPO or TRIM LEN in the Audio Editor).

An info message is displayed to inform what happened to each `.ot` on slot imports: copied, rescaled, applied with how many slices, cut to the audio's length, or left out and why.

