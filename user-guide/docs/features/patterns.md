---
sidebar_position: 6
sidebar_label: View and Edit Patterns
---

# View and Edit Patterns

The Patterns tab provides a visual representation of the sequencer data. It allows to inspect triggers, parameter locks, and trig conditions of every step in projects - all at a glance.

![Patterns](/img/screenshots/patterns-audio-tracks-bis.png)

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

![Patterns - Rec trigs only](/img/screenshots/patterns-trigs-rec.png)

In All, the recorder trigs sit on a thin row above each row of steps, so the two kinds of trig stay apart but line up step by step. Pointing at either cell of a step lights up both, the recorder cell in red and the step in orange, and so does selecting it.

![Patterns - Rec trigs in rows](/img/screenshots/patterns-rec-rows.png)

With **Hide empty** off, the selected trigs are always displayed, even when there are none. With **Hide empty** on, the recorder trigs of a track that has none are left out (the rec rows of **All** and the grid of **Rec**), and a pattern vanishes entirely when nothing is left to display. A track holding only recorder trigs still shows in **All**.

### Specialized Indicators
- **↗:** Slide trigger
- **%:** Trig Condition
- **<svg role="img" aria-label="Two arrows in a loop" viewBox="0 0 512 512" width="0.9em" height="0.9em" style={{verticalAlign: '-0.1em'}}><path fill="currentColor" d="M470.6 118.6c12.5-12.5 12.5-32.8 0-45.3l-64-64c-9.2-9.2-22.9-11.9-34.9-6.9S352 19.1 352 32l0 32-160 0C86 64 0 150 0 256 0 273.7 14.3 288 32 288s32-14.3 32-32c0-70.7 57.3-128 128-128l160 0 0 32c0 12.9 7.8 24.6 19.8 29.6s25.7 2.2 34.9-6.9l64-64zM41.4 393.4c-12.5 12.5-12.5 32.8 0 45.3l64 64c9.2 9.2 22.9 11.9 34.9 6.9S160 492.9 160 480l0-32 160 0c106 0 192-86 192-192 0-17.7-14.3-32-32-32s-32 14.3-32 32c0 70.7-57.3 128-128 128l-160 0 0-32c0-12.9-7.8-24.6-19.8-29.6s-25.7-2.2-34.9 6.9l-64 64z" /></svg>:** Trig Repeats (trig count) {/* Icon: Font Awesome Free 7.1.0, CC BY 4.0, https://fontawesome.com/license/free */}
- **µ:** Micro-timing offset
- **V:** Volume lock
- **S:** Sample Slot lock
- **Swing:** A green wave icon indicates that a swing trig is active on that step. Swing trigs are hidden when the track's swing amount is 50 (the default), since they have no effect. The swing amount is set per track and per pattern on the Octatrack: each pattern header shows its track's (see "Pattern Settings").

---

## Filtering Indicators

With every trig type, lock and modifier displayed at once, busy patterns can get dense. Things can be filtered out using two complementary filters:

- **Global filter:** The **Show:** chip row at the top of the tab lists every indicator:
    - Click a chip to hide or show that indicator in all patterns
    - Use **All** / **None** to toggle everything at once
    - A chip is dimmed and cannot be clicked when the displayed bank, patterns and tracks hold no such indicator, or when the **Trigs** view does not display it

<img src={require('@site/static/img/screenshots/patterns-filter-chips.png').default} style={{width: '87%', display: 'block', margin: '0 auto'}} />

- **Per-pattern filter:** The legend badges below each pattern grid are clickable too:
    - Clicking one hides that indicator in **that pattern only** (click again to restore)

---

## Detailed Step Inspection

Click on any step in the grid to open the **Parameter Details Panel**. This panel shows you every single piece of data associated with that specific trigger.

In **All**, the panel also lists the step's recorder trig, if it has one. In **Rec**, the recorder grid has its own panel, which reports the recorder trig state of the selected step. The selected steps are highlighted in orange on the track trigs and in red on the recorder trigs.

The panel groups the step's data by page, as the device does: TRIG first (trig type, then condition, trig count, micro-timing and sample lock on every step that holds a trig, NONE, 1x, ON GRID and TRK DEFAULT included), then the parameter pages - SRC, AMP, LFO, FX1 and FX2 on an audio track, NOTE, ARP, LFO, CTRL1 and CTRL2 on a MIDI track. The panel is the same in View and Edit mode; in Edit mode its values can be changed where they stand (see "Editing a step").

- **Notes & Chords:** For MIDI tracks, the panel shows NOTE as a note name (the track's default note, marked as such, when NOTE is not locked) and NOT2 to NOT4 as offsets from it, as the device does; the notes come first, VEL last. The grid shows the notes the step plays, the track's own NOT2 to NOT4 included, and names common chords.
- **P-Lock Values:** Lists every parameter lock and its exact value, effect, arpeggiator and MIDI CC locks included. Locks are named after the machine and the effects of the Part the pattern is linked to, which may not be the Part shown in the Parts tab.
- **Slices:** When the track's machine has **SLIC** enabled and its sample is sliced, a **STRT** lock selects a slice - the panel shows the slice number (**STRT (Slice)**) instead of the raw start value.
- **Micro-timing:** Shows the precise offset (+1/32 for instance), ON GRID for none.

![Patterns - Parameter Details](/img/screenshots/patterns-details.png)

![Patterns - Parameter Details](/img/screenshots/patterns-details-2.png)

![Patterns - Parameter Details](/img/screenshots/patterns-details-3.png)

When viewing all patterns at once, each track's triggers are displayed across multiple rows with full indicator detail:

![Patterns - All Patterns multi-track view](/img/screenshots/patterns-details-bis.png)

:::tip
**Hide Empty:** Toggle the **Hide empty** switch in the header to focus only on patterns that contain triggers.
:::

### Selecting several steps

To look at several steps of a track at once:

- <kbd>Ctrl</kbd> + click (<kbd>Cmd</kbd> + click on macOS) adds a step to the selection, or takes it out
- <kbd>Shift</kbd> + click selects every step from the last step clicked without <kbd>Shift</kbd> to this one
- In Edit mode, with the Select brush, drag across the steps

The selected steps are all on one card. With several tracks or patterns on screen, a click on a step of another card starts a new selection there. Show another track or pattern, and the selection waits on its own card until you come back.

The panel then sums the selected steps up item by item. A value all the steps share reads as is; values that differ read as "mixed", with the range ("mixed -4 to 36") or the list ("mixed: Fill, 1:2"); a value only some steps hold says how many ("36 (3 of 4)"). Only steps holding a trig are summed up, and the header says how many of the selected steps do.

### Keyboard Navigation

Once a step is selected, you can move through the pattern from the keyboard:

- <kbd>←</kbd> / <kbd>→</kbd> or <kbd>Tab</kbd> / <kbd>Shift</kbd>+<kbd>Tab</kbd>: previous / next step.
- <kbd>↑</kbd> / <kbd>↓</kbd>: jump a full page row (16 steps) up or down.
- <kbd>Esc</kbd>: close the details panel.

From several selected steps, an arrow selects the single step next to the last one clicked, and <kbd>Esc</kbd> deselects them all.

When viewing a single pattern, moving past its last step continues into the next pattern (and moving before step 1 goes back to the previous one), so you can walk through a whole bank without touching the mouse.

---

## Pattern Navigation

- **Single Pattern:** Select a specific pattern (1–16) from the selector. Patterns with no trig at all, recorder trigs included, are marked **(Empty)**.
- **All Patterns:** View all sequences in a bank at once by selecting **All** from the pattern selector.

---

## Pattern Settings

The settings of the PATTERN SETTINGS and SCALE SETUP menus of the Octatrack show where they apply: the pattern-wide ones in a settings block above the pattern's cards, each track's own in its card's header. The Pattern settings toggle in the header shows or hides the blocks; it is on by default. The card headers always show their track's settings.

The block shows:

- The Part the pattern is linked to, as "→ Part N"; hover it for the Part's name. In Edit mode a click on it picks another Part
- Scale mode: NORMAL or PER TRACK
- Length and Speed: In NORMAL scale mode, the length in steps and the speed multiplier. In PER TRACK scale mode they become Master length and Master speed. Master length is a step count with an INF box next to it; while INF is on (white rather than grey), the step count reads a dimmed "-". In NORMAL the INF box is disabled
- Tempo: The pattern's own tempo, shown cut to one decimal as the device shows it. The icon next to it shows which tempo plays: a globe while the project is in PROJECT tempo mode, where the pattern keeps its tempo but plays at the project's, and three linked dots in PATTERN tempo mode. Hovering the tempo or the icon says which one is in use
- Use prj settings and Chain after: YES when the pattern follows the project's CHAIN AFTER setting, its own Chain after value then reads a dimmed "-"; NO with the pattern's own Chain after value

Each card's header shows, after the pattern's name and the track, that track's own settings, each in an orange badge; with T1 to T8 or M1 to M8 selected, every track's card shows its own:

- Swing: 50 to 80
- Start silent: AUTO, NO or YES
- Plays free: YES or NO
- 1-shot trk, Trig mode and Trig quant: Only apply while Plays free is on; otherwise they read a dimmed "-". They come up as soon as Plays free is switched on, and the stored values are kept when it is switched off
- Len and Speed: PER TRACK scale mode only, after the others, which stay in place when the scale mode changes

On/off values read YES or NO. Settings are stored per pattern, so each pattern shows its own.

Hover a setting to read what it does, what its values mean and, when it reads a dimmed "-", why it does not apply.

### Editing patterns

In Edit mode, every value of the block and of the card headers becomes a control in the same place and at the same size, so nothing moves when switching between View and Edit mode. The controls get an amber border: a box that opens a picker for choices (see "Pickers" below), a box that switches with a click for on/off values (YES/NO) and for Scale mode, which has only two, and a number field for lengths, swing and tempo (the tempo takes at most one decimal). A number field writes when Enter is pressed or when the field is left; a value that is out of range or cannot be read is dropped and the stored value is shown again.

As in the Parts editor, the scroll wheel over a control steps its value, up for more, and so does a drag up or down on a number field or a YES/NO box. The tempo steps a whole BPM at a time and keeps its tenth. Each step shows at once; only the last value is written, once the wheel or the drag has rested for half a second, so a burst of steps is one write and one Undo step.

Scrolling the page changes no value: a field that passes under the pointer leaves the wheel to the page. Move the pointer onto a field once the page has stopped, and the wheel steps it. This holds for every field of the app.

- Each change is written to the bank file at once, with no Apply or Cancel
- Each change is one step in Undo and Redo, as for Parts and Scenes edits, see [Undo / Redo](./undo-redo.md)
- The first change to a bank in an Edit mode session backs that bank up, as entering Edit mode does for the selected bank
- If a change is refused, nothing is written and the save indicator shows an error
- After each write the bank is read again, so the block always shows what is in the file

What the controls accept:

- Start silent: AUTO, NO or YES
- Length: 2 to 64 steps in NORMAL scale mode, and 2 to 64 steps for each track in PER TRACK scale mode
- Master length: 2 to 1024 steps, or INF, in PER TRACK scale mode
- Tempo: 30.0 to 300.0 BPM in tenths
- Swing: 50 to 80

In NORMAL scale mode the device also shows a total pattern length of 16, 32, 48 or 64 steps. It is not stored: the device derives it from the length, 16 for 2 to 16 steps, 32 for 17 to 32, 48 for 33 to 48 and 64 for 49 to 64.

Changing a length in the app only changes the length. It never copies trigs the way the device's page autocopy does, and trigs past the new length are kept, so lengthening the pattern back brings them back.

Switching the scale mode only changes the mode. The other scale values keep what they held.

#### Tempo mode

A pattern's tempo is only played when the project is in PATTERN tempo mode. The icon next to each pattern's Tempo shows the project's mode, and in Edit mode it is a button: a click switches the whole project between PROJECT and PATTERN tempo mode, so every pattern's icon changes with it. Its hover says which tempo is in use and what a click does. The change is one Undo step as well. In PROJECT tempo mode the pattern tempos can still be edited, they are stored whatever the mode.

### Placing trigs

In Edit mode a palette of brushes stands at the right of the steps, each with the icon of its trig: Select, Trig, Lock, Trigless, One-shot, Swing, Slide, Rec, Rec 1-shot and Clear. Select is pressed when Edit mode starts: a click then selects a step and shows its details, as in View mode. Every other brush writes trigs where you click, the way the Octatrack writes them.

The palette floats over the page. Drag it by its handle, the BRUSHES strip at its top, to put it anywhere in the window, for instance to reach the steps under it. The app remembers its place.

What a click does with each brush:

- Trig, Lock, Trigless, One-shot: on a step without a trig, places one of that kind (a sample trig, or a note trig on a MIDI track). On a step holding the same kind, removes it. On a step holding another kind, turns it into the brush's kind, keeping its parameter locks, trig condition, micro-timing and trig count, as the Octatrack does
- Swing, Slide: switches the step's swing trig or slide trig on or off, leaving its trig alone. A slide trig can sit on a step without a trig
- Rec, Rec 1-shot: on a step without a recorder trig, places one recording from all three sources, one-shot with Rec 1-shot. On a recorder trig of the same kind, removes it. On one of the other kind, turns it into the brush's, keeping its sources
- Clear: removes the step's trig, slide trig and recorder trig. The swing trig stays, as it is a timing setting the Octatrack turns on by default on every even step

A new trig starts fresh, with no parameter lock, no condition, no micro-timing and a trig count of 1. Removing a trig clears its parameter locks, sample lock included, and its condition; its trig count and micro-timing stay stored, as on the Octatrack, but a trig placed there later starts fresh.

Under the pointer, a step looks as the click would leave it. A trig to place shows faintly in the step; a Rec brush shows it in the recorder trig cell. What a click would take away fades, and only that: a trig goes with its locks and its condition, while its swing, slide, trig count and micro-timing stay (Clear takes the slide and the recorder trig too). Once clicked or painted, the step shows the trig in full, and nothing of what a second click would do until the pointer has left it and come back. A click with a brush also selects the step, so its details show the result.

Press on a step and drag across others to paint them all: the first step decides whether the drag places or removes, and the steps that are already right, or that the brush cannot act on, are skipped. A drag stays in the grid it started in: one pattern, one track, one kind of cell. On release, the whole drag is one write and one Undo step, named after what it did, for example "Place lock trigs on T2 steps 1-4 of pattern 3". So is a single click. A step being written takes no click until its write has landed, a moment later; the other steps can be clicked meanwhile. A quick drag still paints the steps the pointer jumps over within a row.

What a recorder trig records from is set in the step details, see "Editing a step" below.

MIDI tracks have no one-shot, slide or recorder trigs: those brushes do nothing there and the pointer shows it. Trig, Lock, Trigless, Swing and Clear work on MIDI tracks as on audio tracks.

The Rec brushes act on recorder trigs, the others on the step's trigs. A step's recorder trig cell and track trig cell both take the click: both light up under the pointer, and the trig to place shows in the one the brush acts on, the recorder trig cell for a Rec brush. Choosing a Rec brush while Trigs is on Track, or another brush while it is on Rec, switches it to All so the brush acts on trigs you can see; so does Clear, which acts on both. With Hide empty on, a track's recorder trig row shows again while a Rec brush is chosen, so the first recorder trig can be placed.

Swing trigs do nothing while the track's swing is 50, so the grid hides them. While the Swing brush is chosen they show, dimmed at swing 50, and the Swing chip of the Show filter can hide them again. A brush whose trigs the Show filter hides is struck through in the palette: what it writes would not show.

A step holding two trig kinds at once is not something the Octatrack writes, though such steps turn up in some projects. The trig brushes leave it alone and its tooltip says so; Clear removes it.

Esc puts the brush down, back to Select. With Select and a step selected, Esc deselects it; with neither, Esc goes back to the projects list.

Parameter locks, trig conditions, micro-timing, trig counts and notes are edited in the step details, see below.

### Editing a step

In Edit mode, the values of the step details panel can be changed where they stand: the panel looks as in View mode, and a value that can be written gets the amber border every edit field has. Select a step that holds a trig (a sample or note trig, a lock trig, a trigless trig or a one-shot trig): the Octatrack needs a trig on a step before it takes anything else, so a step without one has nothing to edit: place a trig on it with a brush first. In both modes the panel of such a step reads "No trig on this step", or "Only a recorder trig on this step" when Trigs is on Track and leaves that one out.

#### Pickers

A value with a set of choices, in the step details panel or in a pattern's settings block, opens a picker window when clicked: every choice is a card, grouped under a heading where the choices fall in groups (Add P-Lock), and the value held is lit. A click on a card sets it and closes the window; the lit card, Esc, the × or a click outside close it without writing anything. A long list (Add P-Lock) takes the window's full width and has a search box on the right of its title: type to keep only the matching cards, Esc there clears the search, then closes. A short list's window is only as wide as its cards: Speed's seven on one line, Start silent's and Trig mode's three. Chain after and Trig quant show their named values first (PLEN; DIRECT and TR.LEN), then the lengths under Steps: Chain after's 15 on three lines of 5, Trig quant's 16 on four lines of 4, each line twice the one above. When the selected steps hold different values, no card is lit. Each picker has an icon by its title, as do the cards of short lists whose choices differ in kind (Start silent). The Part picker lays the four Parts out as the cross the Octatrack draws: Part 1 on top, Parts 4 and 2 on the middle line, Part 3 below.

Under TRIG, a click on a value opens its window. Condition, Trig count and Micro-timing work the same way: Apply (or Enter) writes the value as one write and one Undo step, Clear goes back to none and waits for Apply as any other change, and Cancel, Esc, the × or a click outside write nothing. Steps that differ read "mixed" until one value is set for all:

- Condition: the Octatrack's 64 conditions, all in sight. The top line says what the one picked does, and draws the next 16 loops of the pattern: full where the trig plays, faint for a chance, dashed where something else decides (FILL, or another trig)
    - Play when: Fill, Pre, Nei and 1st, each beside its opposite
    - Chance: a bar for each percentage from 1% to 99%. Click one or drag along them, or use the wheel or the left and right arrows
    - Loop A of every B: a line for each B, from 2 to 8. The 2 of the line "of 4" is 2:4, which plays on the 2nd of every 4 loops
    - A click on the lit one, or Clear, goes back to OFF
- Trig count: 1x to 8x. The window draws the way from the step to the next one, with the trig in orange and the hits the count adds in cyan, evenly spread as the Octatrack plays them. Click one of the 8 pads, drag along them, type 1 to 8, or use the wheel or the arrows. Clear goes back to 1x
- Micro-timing: opens a window with the Octatrack's ruler, from the step before to the step after, the grid in the middle. Drag the trig along it or click a tick, from -23/384 to +23/384; the arrows at both ends and the arrow keys move it by 1/384, Page Up and Page Down by 1/64, and Clear or a double-click puts it back on the grid (ON GRID)
- Rec Sources, without a picker: INAB (inputs A and B), INCD (inputs C and D) and SRC3 (the source chosen as SRC3 in the recorder's setup), each switched on or off with a click, as with [TRIG] and [REC1] to [REC3] on the Octatrack. A recorder trig keeps at least one, so its last one cannot be switched off. It needs no other trig on the step, and is in the Rec view's panel too. Over several steps, a source only some of them record from is drawn in between: a click switches it on for all, and leaves their other sources alone
- Sample lock: opens the slot picker of the Parts editor on the pool the track's machine plays (Flex or Static), with its search, its player and its keys, so a sample can be heard before it is locked. The locked slot is marked Assigned; Assign or a double-click locks the slot under the cursor, TRK DEFAULT removes the lock. Thru, Neighbor and Pickup tracks and MIDI tracks have no sample lock. A sample name too long for its box is cut short; hovering it shows the whole name

A parameter lock is named after the machine and effects of the Part the pattern plays. Drag its value up or down, or focus it (Tab) and use the arrow keys, Shift for steps of 10: the value writes when the drag is released, or a moment after the last key, so a whole drag is one write. A parameter the Parts editor shows as a list (an effect's type of filter, say) opens a picker instead. With slices on, STRT moves a slice at a time. A lock is removed with the × in its corner, shown under the pointer.

To lock another parameter, click Add P-Lock, next to the panel's title: its picker offers every parameter not locked yet, under its page (SRC, AMP, LFO, FX1, FX2 on an audio track). A new lock starts from the value the pattern's Part has for that parameter on the track, as on the Octatrack. On a MIDI track NOTE is edited the same way, locked or not: dragging the default note locks NOTE.

The notes of a MIDI trig can be dragged as the other locks, each on its own: moving NOTE there leaves the extra notes at their pitch, so their distances from it change (to -64 or +63 at most; an extra note NOTE lands on reads 0, no extra note). The × on NOTE does the same when it gives the step the track's own note back. Each is one write and one Undo step. To move a whole chord, use the Notes window: a click on any of the notes (or Enter, once focused) opens it. The whole chord is set there at once: a keyboard, and under it a switch and a slider for each of NOTE, NOT2, NOT3 and NOT4. The buttons at the top choose how the keyboard is drawn, and the choice is kept for the next time: Piano (the default) and Pads show 3 octaves with larger keys, the pads laid out as the device's trig keys in CHROMATIC mode; LEDs and Outline show every note from C-1 to G9. The 3 octaves of Piano and Pads follow the note being set, and a click or a drag on the strip above them, which shows the whole range, moves them.

- Slide a note to change it, or click a key: it sets the note last touched, the highlighted one. The arrow keys move a semitone, Page Up and Page Down an octave
- NOT2 to NOT4 are extra notes, held as a distance from NOTE (-64 to +63 semitones), so they follow when NOTE moves, unless unlinked (see below). Their switch adds or removes the note; it starts at +4, +7 and +12, a major chord, or below NOTE when NOTE is too high for that. On NOTE itself they are off
- The link at the end of a row says what an extra note does when NOTE moves: linked, it follows and keeps its distance; unlinked, it keeps its pitch and its distance changes, as far as -64 to +63 allows. The link on NOTE's row does it for the three at once. The links act in the window only: they write nothing and are all on when it opens
- The Chord line under the sliders builds a chord on NOTE with one click: two notes (m3, M3, 5, oct), three (maj, min, dim, aug, sus2, sus4) or four (maj7, min7, 7, dim7, m7b5, add9). It switches NOTE on, at the note it plays, sets NOT2 to NOT4 and switches off those the chord does not use. The chord that plays is lit, however it was made; a click on it leaves NOTE alone. A chord that would go past G9 is grey. Over several steps, each gets the chord on its own NOTE; where they differ, NOTE is left as each step has it
- NOTE's switch off gives the step the track's own note back, marked "default". An extra note the track itself plays is marked so too; switching it off silences it on the step
- Clear takes the four notes off the step, which then plays the track's own
- Apply (or Enter) writes the notes that changed, as one write and one Undo step; Cancel, Esc, the × or a click outside write nothing
- Over several steps, the title says how many, and a note they do not share reads "mixed"; only the notes changed are written, the same on every step. Notes that differ from step to step cannot be unlinked

Several steps at once: select them (Ctrl-click, Shift-click or a drag with the Select brush, see "Selecting several steps") and change a value. It is set on every selected step that holds a trig, the same value on all of them; the steps without a trig are left alone. A value the steps do not share reads "mixed" with what they hold; a drag starts from the first selected step's value. Removing a lock removes it from all of them, and Add P-Lock offers what is not yet locked on all of them.

Every change is one write and one Undo step, for example "Lock AMP 4 on T1 steps 1-4 of pattern 3". While it is written, the values wait; then they show what the bank holds.

Some locks are shown as text and not edited:

- A Pickup machine's SRC parameters: the Octatrack does not lock them (manual A.5)
- XVOL on the AMP page: the Octatrack sets it from scenes only (manual 10.3.2)

A MIDI track's CTRL locks can be set while their control is OFF in the Part, as on the Octatrack. The Octatrack reads such a lock as OFF; hovering its name says so. Switch the control on in the [Parts editor](./parts-editor.md).

### Copying, pasting and clearing

A right-click on a step opens a menu with Copy, Paste and Clear for the selected steps; on a step that is not selected, it selects it first. Below them, Condition, Trig count, Micro-timing and Sample lock (on a Flex or Static track) or Notes (on a MIDI track) open the windows of the step details, for the selected steps that hold a trig. A right-click anywhere else on the card opens Copy, Paste and Clear for the card's track and for its whole pattern (8 audio and 8 MIDI tracks), as does the ⋮ button at the right end of the card's header. In View mode only Copy works.

On the selected steps, <kbd>Ctrl</kbd> + <kbd>C</kbd> copies, <kbd>Ctrl</kbd> + <kbd>V</kbd> pastes, and <kbd>Delete</kbd> or <kbd>Backspace</kbd> clears (<kbd>Cmd</kbd> on macOS).

The app holds one copy at a time, the last one made, until the project is closed. The Paste line names it, for example "Paste 3 steps from T2 of A01". A copy can be pasted any number of times, on another track, pattern or bank of the project.

- Steps: a step carries its trig, slide and recorder trigs, parameter and sample locks, condition, trig count and micro-timing. The swing trigs stay with their place. One copied step goes on every selected step; several go from the first selected step on, at the distances they had, and those that would fall past the last step are left out (the Paste line says how many). A copied step without a trig empties the one it lands on
- Track: every trig of the track and its settings (swing, start silent, plays free, length and speed among them)
- Pattern: the 16 tracks and all the pattern's settings, tempo and scale included, and the link to its Part, as on the Octatrack. The Part itself is not copied: in another bank, the pattern uses that bank's Part of the same number

Steps and tracks go from an audio track to an audio track, or from a MIDI track to a MIDI track. Otherwise the Paste line is grey, and hovering it says why. Locks are copied as they are stored: on a track with another machine or other effects, the same locks act on that track's parameters.

Clear on steps does what the Clear brush does. Clear track and Clear pattern do what the Octatrack's own clear does, on every step, those past the length included:

- Clear track: trigs, locks, conditions, trig counts and micro-timing go, and the swing trigs go back to every even step. The track's settings stay
- Clear pattern: the same on the 16 tracks, each of which also goes back to 16 steps at 1x, and the PER TRACK master length to 64 steps at 1x. The other settings and the Part stay. A window asks first, as the tracks off screen go too, audio and MIDI alike: it names the tracks holding trigs

Paste pattern asks first too when the pattern it lands on holds trigs, as it replaces the same 16 tracks.

Each paste and clear is one write and one Undo step, for example "Paste T2 of A01 on T3 of pattern 5".

---

## Advanced Pattern Data

![Patterns - Advanced info](/img/screenshots/patterns-details-infos.png)

### Part Assignment
Each pattern's settings block starts with its assigned part, as a **"→ Part N"** label. Hovering over this label shows a tooltip with the part's name, making it easy to identify parts at a glance.

### Scale & Length
The settings block shows the pattern's Length (in steps) and Speed. In PER TRACK scale mode they become Master length and Master speed, and each track's own length and speed show in its card's header (Len, Speed).

### Chain Behavior
Use prj settings and Chain after, in the settings block, say how long the pattern plays before a cued pattern starts. Every pattern either follows the project's CHAIN AFTER setting or carries its own, which on the device is the USE PRJ SET / USE PAT SET pair in the PATTERN SETTINGS menu:

- Use prj settings YES: the pattern follows the project's CHAIN AFTER; its own Chain after reads a dimmed "-"
- Use prj settings NO: the pattern chains on its own Chain after value

PLEN plays the pattern to its end; the other values are sixteenth steps, as the device shows them (2/16 to 256/16).

---

## MIDI Patterns

For MIDI tracks, everything works the same - except triggers are replced by MIDI notes! The app detects and displays:
- The default note for the track.
- The name of the chord (maj, min7, sus2...) if several notes are triggered on a single step.

![Patterns - MIDI Tracks](/img/screenshots/patterns-midi-tracks.png)

![Patterns - MIDI Tracks detail](/img/screenshots/patterns-midi-tracks-bis.png)

