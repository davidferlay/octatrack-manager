---
sidebar_position: 4
sidebar_label: Navigate Projects
---

# Navigate Projects

Navigating through an Octatrack project is intuitive and provides a much broader view of your data than is possible on the device's screen.

## Navigating Banks (A–P)

You can choose how much of your project you want to see at once using the **Bank Selector** in the header.

### Single Bank View
By default, the app focuses on a single bank. Select a letter (A through P) to display the Parts or Patterns for that specific bank.

### "All Banks" View
Select **All** from the bank selector to see an overview of every bank in your project on a single, scrollable page. This is incredibly useful for:
- Getting a bird's-eye view of your entire live set.
- Quickly finding where a specific part or pattern is located.
- Comparing content across different sections of your project.

![Project details bank selector](/img/screenshots/project-details-bank-selector.png)

---

## Navigating Tracks (T1–T8 & M1–M8)

The **Track Selector** allows you to focus on a specific audio or MIDI track, or view all tracks of a given type at once.

- **Audio Tracks (T1–T8):** The 8 audio tracks, each with its own machine, effects, and LFOs.
    - Each audio track displays its active machine type from the current part - _T1 (Flex)_, _T2 (Thru)_, etc
- **MIDI Tracks (M1–M8):** The 8 MIDI tracks for sequencing external gear.
- **"All Audio" / "All MIDI":** View all 8 tracks of a given type simultaneously.

The machine type shown updates automatically when you switch banks or change the active part, and also when you change a track's machine in the [Parts Editor](./parts-editor.md#changing-a-tracks-machine).

![Project details track selector](/img/screenshots/parts-editor-track-selector.png)

---

## Switching Parts (1–4)

In the **Parts** tab, you can navigate between the four snapshots (kits) available in each bank.

- Click on the **Part 1**, **Part 2**, **Part 3**, or **Part 4** tabs within a bank.
- The interface updates instantly to show the sound design settings (Machine, LFO, Amp, FX) for all tracks in that part.

<img src={require('@site/static/img/screenshots/parts-editor-part-selector.png').default} alt="Project details part selector" style={{width: '50%', display: 'block', margin: '0 auto'}} />


---

## Navigating Patterns (1–16)

In the **Patterns** tab, you can choose which sequences to inspect.

- Use the **Pattern Selector** to focus on a single pattern (1 through 16).
- Use the **"All Patterns"** option to see every sequence in the bank simultaneously. This helps you visualize how your track evolves across patterns.
- Use the **"Hide Empty"** toggle in the header to filter out patterns that contain no triggers or data.

![Project details part selector](/img/screenshots/patterns-details-pattern-selector.png)

---

:::tip
Octatrack Manager synchronizes your navigation across different tabs. For example:
- If you select **Bank B** in the Parts tab, the app will stay on **Bank B** when you switch to the Patterns tab.
- This ensures that your workflow remains fluid as you move between different aspects of your project.
:::

## Window size and zoom

The window opens sized for your screen: large enough for the whole layout at your desktop's text scaling, and never larger than most of the screen. <kbd>Ctrl</kbd> + <kbd>+</kbd> and <kbd>Ctrl</kbd> + <kbd>-</kbd> zoom the whole interface (<kbd>Ctrl</kbd> + <kbd>0</kbd> goes back to 100%), and the zoom you choose is kept for the next launch. The accessibility icon at the top right of every page (or <kbd>?</kbd>) opens the Shortcuts & zoom window, which shows the zoom with buttons to change it. See [Keyboard Shortcuts](../reference/keyboard-shortcuts.md).
