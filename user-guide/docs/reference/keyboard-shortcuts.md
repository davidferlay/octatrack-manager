---
sidebar_position: 1
---

# Keyboard Shortcuts

Octatrack Manager is designed for intuitivity. While you can use your mouse for everything, many tasks can also be performed with keyboard shortcuts.

The accessibility icon <img src={require('@site/static/img/screenshots/project-details-menu-shortcuts.png').default} alt="Shortcuts & zoom button" style={{height: '34px', verticalAlign: 'middle'}} /> at the top right of every page (or <kbd>?</kbd>) opens the Shortcuts & zoom window: the shortcuts of the page you are on, then the ones that work everywhere, with the interface zoom at the top. Change the zoom there with the - and + buttons, and go back to 100% with the reset button.

![Shortcuts & zoom window, opened from the Parts tab](/img/screenshots/shortcuts-window.png)

## Universal Navigation

These shortcuts work across the entire application:

| Shortcut | Action |
|----------|---------|
| <kbd>Tab</kbd> | Move focus to the next button or control. |
| <kbd>Shift</kbd> + <kbd>Tab</kbd> | Move focus to the previous button or control. |
| <kbd>Enter</kbd> | Click the focused button or select the focused item. |
| <kbd>Escape</kbd> | Close a modal, cancel a dialog, or deselect all items. Whatever is on top closes first, one layer per press: a context menu before the dialog holding it, and a dialog before the page behind it. |
| <kbd>?</kbd> | Open or close the Shortcuts & zoom window (not while typing text, such as in a search box). |
| <kbd>,</kbd> | Open or close the Shortcuts & zoom window (not while typing text, such as in a search box). Only for keyboard with AZERTY layout. |
| <kbd>Ctrl</kbd>+<kbd>+</kbd> (or <kbd>=</kbd>) | Zoom the whole interface in, up to 200%. A badge shows the new level. |
| <kbd>Ctrl</kbd>+<kbd>-</kbd> | Zoom the whole interface out, down to 50%. |
| <kbd>Ctrl</kbd>+<kbd>0</kbd> | Back to 100%. The zoom you choose is kept for the next launch, and the window opens large enough for it. On macOS, use <kbd>Cmd</kbd>. The keypad's <kbd>+</kbd>, <kbd>-</kbd> and <kbd>0</kbd> work too. |

---

## Home Page (Project Discovery)

| Shortcut | Action |
|----------|---------|
| <kbd>Ctrl</kbd>+<kbd>F</kbd> | Focus the project search box. <kbd>Escape</kbd> clears it, then returns focus to the list. |
| <kbd>Tab</kbd> / <kbd>Shift</kbd>+<kbd>Tab</kbd> | Navigate between project cards. |
| <kbd>↑</kbd> / <kbd>↓</kbd> / <kbd>←</kbd> / <kbd>→</kbd> | Move focus within a Set's project grid. |
| <kbd>Enter</kbd> | Open the focused project. |
| <kbd>F2</kbd> | Rename the focused project. |
| <kbd>Delete</kbd> | Delete the focused project (with confirmation). |
| <kbd>Ctrl</kbd>+<kbd>C</kbd> | Copy the focused project to clipboard. |
| <kbd>Ctrl</kbd>+<kbd>V</kbd> | Paste clipboard into the focused project's Set. |
| <kbd>Escape</kbd> | Close menu, modal, or dialog. |

---

## Project Detail & Navigation

| Shortcut | Action |
|----------|---------|
| <kbd>E</kbd> | Toggle between View and Edit mode. |
| <kbd>Escape</kbd> | Patterns tab, one per press: puts the trig brush down, then deselects the steps, then goes back to the projects list. See [Placing trigs](../features/patterns.md#placing-trigs). |
| <kbd>Ctrl</kbd> + click (<kbd>Cmd</kbd> + click on macOS) | Patterns tab: add a step to the selection, or take it out. See [Selecting several steps](../features/patterns.md#selecting-several-steps). |
| <kbd>Shift</kbd> + click | Patterns tab: select every step from the last step clicked without <kbd>Shift</kbd> to this one. |
| <kbd>Ctrl</kbd> + <kbd>C</kbd> / <kbd>Ctrl</kbd> + <kbd>V</kbd> | Patterns tab: copy the selected steps / paste them from the first selected step on (paste in Edit mode). <kbd>Cmd</kbd> on macOS. See [Copying, pasting and clearing](../features/patterns.md#copying-pasting-and-clearing). |
| <kbd>Delete</kbd> or <kbd>Backspace</kbd> | Patterns tab, in Edit mode: clear the selected steps. |
| <kbd>D</kbd> | Parts and Scenes tabs, in Edit mode: open or close the diffs of the Part on screen against its saved copy, when it holds edits. Not available with All Banks shown. See [Seeing what Save and Reload overwrite](../features/parts-editor.md#4-seeing-what-save-and-reload-overwrite). |
| <kbd>L</kbd> | Parts tab: open or close the LFO design window of the selected track, or of T1 (M1) while all tracks are shown. View and Edit mode. Not available with All Banks shown. See [Custom LFO Designer](../features/parts-editor.md#custom-lfo-designer). |
| <kbd>←</kbd> / <kbd>→</kbd> | Move between bank buttons (A–P), parts (1–4), or patterns (1–16). |
| <kbd>↑</kbd> / <kbd>↓</kbd> | Move between the bank, track, and pattern selector groups. |
| <kbd>Enter</kbd> | Select the currently focused bank, part, or pattern. |
| <kbd>Shift</kbd> + click | Scenes tab, Matrix view: select the range of scenes from the selected one to this one. See [Acting on several scenes](../features/scenes.md#acting-on-several-scenes). |
| <kbd>Ctrl</kbd> + click | Scenes tab, Matrix view: add or remove one scene, keeping the rest. <kbd>Cmd</kbd> on macOS. |

---

## LFO design window

Open from the LFO design preview on the Parts tab, or with <kbd>L</kbd>. Drawing and value changes need Edit mode. The drawing has the focus when the window opens, and the arrow keys act on it.

| Shortcut | Action |
|----------|---------|
| Drag | Edit mode: draw the shape, past the edges too. |
| <kbd>Shift</kbd> + drag | Edit mode: draw finely. |
| <kbd>←</kbd> / <kbd>→</kbd> | Select the previous / next step. |
| <kbd>↑</kbd> / <kbd>↓</kbd> | Edit mode: change the selected step by 1. |
| <kbd>Shift</kbd> + <kbd>↑</kbd> / <kbd>↓</kbd> | Edit mode: change it by 8. |
| Wheel / drag up or down on a step's value | Edit mode: change that step a step at a time. |
| <kbd>E</kbd> | Switch between View and Edit mode; the window stays open. |
| <kbd>Enter</kbd> | In a step's value field: apply the value and go back to the drawing. |
| <kbd>Tab</kbd> / <kbd>Shift</kbd> + <kbd>Tab</kbd> | Move through the window's controls. The focus stays inside the window. |
| <kbd>Escape</kbd> | Close the window. In a step's value field, the first press puts the old value back and goes back to the drawing; the next one closes the window. |

See [Custom LFO Designer](../features/parts-editor.md#custom-lfo-designer).

---

## Audio Pool & Sample Tables

| Shortcut | Action |
|----------|---------|
| <kbd>Ctrl</kbd>+<kbd>F</kbd> | Focus the search box. <kbd>Escape</kbd> clears it, then returns focus to the table. |
| <kbd>↑</kbd> / <kbd>↓</kbd> | Move through the list of files or sample slots (also previews the selection). |
| <kbd>←</kbd> / <kbd>→</kbd> | Switch focus between the Audio Pool pane and the sample slots table (when the pane is open). |
| <kbd>Enter</kbd> | Open a folder (in Audio Pool) or copy a filename (in Sample Slots). |
| <kbd>Backspace</kbd> | Go up to the parent directory (in the Audio Pool pane or page). |
| <kbd>B</kbd> | Toggle the Browse (source) pane on the Audio Pool page. |
| <kbd>Ctrl</kbd> + <kbd>A</kbd> | Select all files in the current folder. |
| <kbd>Shift</kbd> + <kbd>Click</kbd> | Select a range of files or slots. |
| <kbd>Ctrl</kbd> + <kbd>Click</kbd> | Add or remove individual files from the selection. |
| <kbd>A</kbd> | Toggle the Audio Pool pane on a Flex/Static tab (when the Set has a pool). |
| <kbd>T</kbd> | Toggle the Transfers pane (Audio Pool page and Flex/Static tabs). |
| <kbd>Shift</kbd> + <kbd>1</kbd>..<kbd>7</kbd> | Switch tabs: Files/Tools on the Audio Pool page (1-2); Overview, Parts, Scenes, Patterns, Flex, Static, Tools on the project page (1-7). |
| <kbd>Delete</kbd> / <kbd>Backspace</kbd> | In Edit mode: clear the selected slots' samples, or reset attributes on slots that are already empty. |
| <kbd>Ctrl</kbd> + <kbd>C</kbd> | In Edit mode: copy the selected slots. See [Managing existing assignments](../features/sample-slots.md#managing-existing-assignments). |
| <kbd>Ctrl</kbd> + <kbd>V</kbd> | In Edit mode: paste the copied slots, sample and attributes, at the selected slot. |
| <kbd>Ctrl</kbd> + <kbd>Shift</kbd> + <kbd>V</kbd> | In Edit mode: paste only the copied samples, each target keeping its attributes. |
| Drag | Flex/Static tabs, in Edit mode: move the slot, or the selected slots, to another position. Dropped on a taken slot, one slot swaps with it. See [Reorganising slots](../features/sample-slots.md#reorganising-slots). |

---

## Sample Preview & Playback

These control the playback bar at the bottom of the Sample Slots and Audio Pool views. Selecting a slot or file that exists on disk loads it into the bar.

| Shortcut | Action |
|----------|---------|
| <kbd>Space</kbd> | Play / pause the loaded sample. |
| <kbd>↑</kbd> / <kbd>↓</kbd> | Select the previous / next slot or file and preview it (auto-plays when AUTO is on). |
| <kbd>Ctrl</kbd> + <kbd>←</kbd> / <kbd>→</kbd> | Scrub the playhead backward / forward. |
| <kbd>Ctrl</kbd> + <kbd>↑</kbd> / <kbd>↓</kbd> | Increase / decrease the preview volume. |
| <kbd>Shift</kbd> + <kbd>Enter</kbd> | Toggle AUTO (auto-play a sample as soon as it is selected). |
| <kbd>Shift</kbd> + <kbd>L</kbd> | Toggle LOOP (repeat the sample when it reaches the end). |

---

## Tools & Copy Operations

| Shortcut | Action |
|----------|---------|
| <kbd>Tab</kbd> | Cycle through the source and destination selections. |
| <kbd>Space</kbd> | Toggle the selection of the focused bank, part, or track button. |
| <kbd>Shift</kbd> + click | Select the range of source banks (Copy Banks) or source patterns (Copy Patterns) between the last click and this one. |
| <kbd>Ctrl</kbd> + click | Add or remove one source bank or source pattern, keeping the rest. <kbd>Cmd</kbd> on macOS. |
| <kbd>Enter</kbd> | Execute the copy operation (when the button is focused). |

---

## Dialogs & Confirmations

| Shortcut | Action |
|----------|---------|
| <kbd>←</kbd> / <kbd>→</kbd> | Move focus between options (e.g., Overwrite, Skip, Cancel). |
| <kbd>Enter</kbd> | Confirm your choice. |
| <kbd>Escape</kbd> | Cancel the operation and close the dialog. |
