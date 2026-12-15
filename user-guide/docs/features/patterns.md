---
sidebar_position: 6
sidebar_label: View Patterns
---

# View Patterns

The Patterns tab provides a visual representation of the sequencer data. It allows to inspect triggers, parameter locks, and trig conditions of every step in projects - all at a glance.

![Patterns - Track Settings](/img/screenshots/patterns-audio-tracks-bis.png)

## Visualizing Triggers

Each pattern is displayed as a grid of steps. It matches the global or per-track length defined in Scale Setup menu of the Octatrack.

### Trig Types
- **Trigger:** Solid orange circle. A traditional sequencer trigger.
- **One-Shot:** Solid yellow circle. A trigger that plays only once, until re-armed.
- **Trigless:** Solid green circle. A trigger that changes parameters but does not restart the sample envelope.
- **Lock:** Outlined green circle. A trigless lock (lock trig) that holds parameter locks without triggering anything.
- **P-Lock:** Indicated by the letter **P** (or a count like **3P**). Shows that one or more parameter locks are present on that step. A step whose only lock is a sample lock shows **S** alone, without **P**.

### Recorder Trigs

A red **R** marks a recorder trig; a yellow **R** marks a One-Shot recorder trig.

A recorder trig samples from all three sources (INAB, INCD and SRC3) unless some are switched off for that trig on the Octatrack (hold its [TRIG] key and press [REC1], [REC2] or [REC3]). Then the sources it still samples from follow the **R** in small letters, for example **R** SRC3. The step's tooltip and details panel (**Rec Sources**) name them too.

The **Trigs** control next to the bank selector picks which trigs are displayed:

- **Track:** Sample and note trigs only.
- **All:** Both, on the same grid, so a recorder trig sits next to the steps that play back what it records.
- **Rec:** Recorder trigs only, on their own grid, as on the Octatrack itself.

In **All**, the **Rec trigs** control picks where the recorder trigs go:

- **Rows:** A thin row above each row of steps, so the two kinds of trig stay apart but line up step by step.
- **Merged:** Inside the steps, above the track trig indicators. A step holding only a recorder trig gets a red border.

With **Hide empty** off, the selected trigs are always displayed, even when there are none. With **Hide empty** on, the recorder trigs of a track that has none are left out (the rec rows of **All** and the grid of **Rec**), and a pattern vanishes entirely when nothing is left to display. A track holding only recorder trigs still shows in **All**.

### Specialized Indicators
- **↗:** Slide trigger
- **%:** Trig Condition
- **X:** Trig Repeats
- **µ:** Micro-timing offset
- **V:** Volume lock
- **S:** Sample Slot lock
- **Swing:** A green wave icon indicates that a swing trig is active on that step. Swing trigs are hidden when the track's swing amount is 50 (the default), since they have no effect. The swing amount is set per track and per pattern on the Octatrack, so when it is above 50 the pattern header shows it as a **Swing: N%** chip next to Length and Speed.

---

## Filtering Indicators

With every trig type, lock and modifier displayed at once, busy patterns can get dense. Things can be filtered out using two complementary filters:

- **Global filter:** The **Show:** chip row at the top of the tab lists every indicator:
    - Click a chip to hide or show that indicator in all patterns
    - Use **All** / **None** to toggle everything at once
- **Per-pattern filter:** The legend badges below each pattern grid are clickable too:
    - Clicking one hides that indicator in **that pattern only** (click again to restore)

---

## Detailed Step Inspection

Click on any step in the grid to open the **Parameter Details Panel**. This panel shows you every single piece of data associated with that specific trigger.

In **All**, the panel also lists the step's recorder trig, if it has one. In **Rec**, the recorder grid has its own panel, which reports the recorder trig state of the selected step. The selected step is highlighted in orange on the track trigs and in red on the recorder trigs.

- **Notes & Chords:** For MIDI tracks, it shows the exact notes and even detects common chord types.
- **P-Lock Values:** Lists every parameter lock and its exact value.
- **Slices:** When the track's machine has **SLIC** enabled and its sample is sliced, a **STRT** lock selects a slice - the panel shows the slice number (**STRT (Slice)**) instead of the raw start value.
- **Micro-timing:** Shows the precise offset (+1/32 for instance).

![Patterns - Parameter Details](/img/screenshots/patterns-details.png)

![Patterns - Parameter Details](/img/screenshots/patterns-details-2.png)

![Patterns - Parameter Details](/img/screenshots/patterns-details-3.png)

When viewing all patterns at once, each track's triggers are displayed across multiple rows with full indicator detail:

![Patterns - All Patterns multi-track view](/img/screenshots/patterns-details-bis.png)

:::tip
**Hide Empty:** Toggle the **Hide empty** switch in the header to focus only on patterns that contain triggers.
:::

### Keyboard Navigation

Once a step is selected, you can move through the pattern from the keyboard:

- <kbd>←</kbd> / <kbd>→</kbd> or <kbd>Tab</kbd> / <kbd>Shift</kbd>+<kbd>Tab</kbd>: previous / next step.
- <kbd>↑</kbd> / <kbd>↓</kbd>: jump a full page row (16 steps) up or down.
- <kbd>Esc</kbd>: close the details panel.

When viewing a single pattern, moving past its last step continues into the next pattern (and moving before step 1 goes back to the previous one), so you can walk through a whole bank without touching the mouse.

---

## Pattern Navigation

- **Single Pattern:** Select a specific pattern (1–16) from the selector. Patterns with no trig at all, recorder trigs included, are marked **(Empty)**.
- **All Patterns:** View all sequences in a bank at once by selecting **All** from the pattern selector.

---

## Track Settings

Toggle **Track settings** in the header to see the configuration for each track within the bank.

This section shows:
- **Trig Mode:** The track's trig mode (e.g., Plays Free, One-Shot).
- **Quantization:** The trig quantization settings.
- **Start Silent:** Whether the track starts silently.

![Patterns - Track Settings toggle](/img/screenshots/patterns-details-track-settings.png)

---

## Advanced Pattern Data

![Patterns - Advanced info](/img/screenshots/patterns-details-infos.png)

### Part Assignment
Each pattern displays its assigned part as a **"→ Part N"** label. Hovering over this label shows a tooltip with the part's name, making it easy to identify parts at a glance.

### Scale & Length
The app displays the **Length** (in steps) and **Master Scale** (speed) for every pattern. If you are using **Per Track** scale mode, the individual track length and speed are shown instead.

### Chain Behavior
The **Chain after** indicator shows how long this pattern plays before a cued pattern starts.

Every pattern either follows the project's CHAIN AFTER setting or carries its own, which on the device is the USE PRJ SET / USE PAT SET pair in the PATTERN SETTINGS menu. The badge shows the value that actually applies and where it comes from:

- `Chain after: PLEN (project)` - the pattern keeps USE PRJ SET on, and the project is set to play each pattern to its end (the device's PAT.LEN default).
- `Chain after: 16 (project)` - same, but the project chains after a set number of steps.
- `Chain after: 8 (pattern)` - this pattern has USE PRJ SET off and chains on its own value instead of the project's.

Values other than PLEN are counted in pattern steps. Hovering the badge spells out which setting is in force and what the other one holds.

---

## MIDI Patterns

For MIDI tracks, everything works the same - except triggers are replced by MIDI notes! The app detects and displays:
- The default note for the track.
- Chord information (major, minor, 7th, etc.) if multiple notes are triggered on a single step.

![Patterns - MIDI Tracks](/img/screenshots/patterns-midi-tracks.png)

![Patterns - MIDI Tracks detail](/img/screenshots/patterns-midi-tracks-bis.png)

