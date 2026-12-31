---
sidebar_position: 2
sidebar_label: View Project Details
---

# View Project Details

The Project Detail page provides a comprehensive, high-level view of an Octatrack project. From here, you can inspect your project's settings, explore its banks, parts, patterns and sample slots.

## Overview Tab

The **Overview** tab displays the global settings that define how your project behaves on the Octatrack.

It's a view that captures the exact state of the project when it was last saved on the hardware.

![Project Detail - Overview](/img/screenshots/project-details.png)

### Project Metadata
Located in the **Project Info** section, this shows:
- **Tempo:** The project BPM (30–300).
- **Time Sig:** The project's time signature (e.g., 4/4).
- **OS Version:** The firmware version used to save the project (e.g., 1.40B).

### Playback State
The **Current State** section reflects what was active on the device:
- **Bank & Pattern:** The currently active sequence.
- **Part:** The part (1–4) assigned to the current bank.
- **Mode:** Indicates whether the Octatrack was in Audio Mode or MIDI Mode.
- **Track Status:** Shows which audio and MIDI tracks were **Muted**, **Soloed**, or **Cued**.

### Mixer Settings
The **Mixer** section mirrors the Octatrack's project-level gain and routing configuration:
- **Gain AB / CD:** Input gain for the physical inputs.
- **Dir AB / CD:** Direct-through level for the inputs.
- **Phones Mix:** The blend between Main and Cue in the headphones.
- **Main / Cue Level:** The master output volumes.

### MIDI & Memory
- **MIDI Sync:** View whether Clock, Transport, and Program Change messages were enabled for send or receive.
- **MIDI Channels:** Shows the MIDI channel assigned to each track and the **Auto Channel**.
- **Memory:** Displays RAM allocation settings including **Flex Format** (16/24-bit), **Dynamic Recorders**, **Recorder Format** (16/24-bit), **Reserve Recordings** (None to R1–R8), and **Reserve Length** (in seconds). In **Edit Mode**, these settings become editable — changes are saved to the project file with the FREE MEM value updating in real time on the Flex tab.

### Metronome
The **Metronome** section displays all click track settings, including volume, pitch, and tonal/noise click preferences.

---

## Navigation Tabs

At the top of the project header, you can switch between several specialized views:

![Project Detail - Menu tabs](/img/screenshots/project-details-menu.png)

### Parts
The **Parts** tab takes you to the [Parts Editor](./parts-editor.md), where you can view and modify the sound design parameters of each bank. This is where you can edit Source, Amp, effects, and LFOs perameters for each track - according to machine type. In Edit mode, See diffs (or <kbd>D</kbd>) lists what Save and Reload would overwrite, see [Seeing what Save and Reload overwrite](./parts-editor.md#4-seeing-what-save-and-reload-overwrite).

### Scenes
The **Scenes** tab shows the 16 [scenes](./scenes.md) of each Part: what each one holds, which two the crossfader sits between, and a matrix and comparison view of them all. In Edit mode, scene values, crossfader ends and mutes can be changed.

### Patterns
The **Patterns** tab provides a visual representation of your sequencer data. Steps can be [inspected](./patterns.md) and display their trigger, parameter lock, and trig condition.

### Flex & Static Slots
The **Flex** and **Static** tabs list all 256 sample slots in project. You can search and filter slots, check their attributes and [assign samples to slots](./sample-slots.md) using drag & drop from the Audio Pool or from OS File Explorer. In Edit mode you can also drag slots to new positions, swap them, or sort the list with Tidy, see [Reorganising slots](./sample-slots.md#reorganising-slots).

### Tools
The **Tools** tab provides bulk operations for copying content between projects ([banks](./copy-bank.md), [parts](./copy-parts.md), [scenes](./copy-scenes.md), [patterns](./copy-patterns.md), [tracks](./copy-tracks.md) or [sample slots](./copy-sample-slots.md)) as well as additional unique features (like [fixing missing samples](./fix-missing-samples.md), [fixing project samples that the Octatrack can't play](./sample-slots.md#fixing-incompatible-project-samples) or [clearing parts of the project](./clear-project.md)).

---

## Action Bar

In addition of the menu, the header of the Project Detail page also contains several important actions:

- **Back Button:** <img src={require('@site/static/img/screenshots/project-details-menu-back.png').default} alt="Back button" style={{height: '44px', verticalAlign: 'middle'}} /> Return to the [Home Page](./project-discovery.md).
- **View/Edit Mode:** <img src={require('@site/static/img/screenshots/project-details-menu-edit.png').default} alt="View/Edit toggle" style={{height: '44px', verticalAlign: 'middle'}} /> Use the toggle to switch between a safe, read-only view and **Edit Mode**.
- **Undo / Redo:** In Edit mode, take back the last changes made by the editors, or redo them. See [Undo / Redo](./undo-redo.md).
- Shortcuts & zoom: the accessibility icon (or <kbd>?</kbd>) lists the keyboard shortcuts of the tab you are on, and shows the interface zoom with buttons to change it. See [Keyboard Shortcuts](../reference/keyboard-shortcuts.md).
- **Refresh (↻):** <img src={require('@site/static/img/screenshots/project-details-menu-refresh.png').default} alt="Refresh button" style={{height: '44px', verticalAlign: 'middle'}} /> Reload the project from disk. Use this if you have manually replaced project files on your computer.
- **Save Status:** <img src={require('@site/static/img/screenshots/project-details-menu-saved.png').default} alt="Save status" style={{height: '34px', verticalAlign: 'middle'}} /> Displays when changes are being saved to `.unsaved` files or committed to the project.
- **Missing files:** Appears when the project lacks a `.work` file the Octatrack needs (a bank, an arrangement or the sample markers) while its copy from the last project save, the `.strd` file, is still there. The Octatrack says FILE NOT FOUND when it opens such a project, and loads it without that content. Click the badge for the list, then **Recover** to make the missing files from their copies. No other file is changed.
- **Unsupported Banks Warning:** <img src={require('@site/static/img/screenshots/project-details-menu-bankerr.png').default} alt="Unsupported banks warning" style={{height: '34px', verticalAlign: 'middle'}} /> Appears if some bank files are from an older OS version. Click it for instructions on how to update them on your hardware.

<img src={require('@site/static/img/screenshots/project-details-unsupported-banks-bank-load-error.png').default} alt="Unsupported banks warning dialog" style={{width: '59%', display: 'block', margin: '0 auto'}} />

<img src={require('@site/static/img/screenshots/project-details-bank-selector-unsupported-banks.png').default} alt="Unsupported banks bank selector" style={{width: '78%', display: 'block', margin: '0 auto'}} />

---

## Multi-Bank View

- In the **Parts**, Scenes and **Patterns** tabs, you can use the **Bank Selector** to focus on a single bank (A–P) or select **All Banks** to see an overview of your entire project simultaneously.

- By viewing "All Banks", you can scroll through all 16 banks on a single page, making it much easier to organize complex projects.

![Project details bank selector](/img/screenshots/project-details-bank-selector.png)

