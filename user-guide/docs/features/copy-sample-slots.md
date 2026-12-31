---
sidebar_position: 13
---

# Copy Sample Slots

**Copy Sample Slots** manages the 256 sample slots (128 Static, 128 Flex) across projects. It can independently copy **sample assignments** (file path references + audio files) and **sample attributes** (Audio Editor settings like gain, BPM, trim points, slices…).

![Tools - Copy Sample Slots](/img/screenshots/tools-copy-sample-slots.png)

## Workflow

1. **Source:** Choose the source project (the one you are viewing, by default), then use `One` mode to select a single slot or `Range` mode to select a contiguous range (with dual sliders).
2. **Destination:** Select the destination slot positions in target project.
3. **Configure Options:** Choose slot type, sample assignments, audio file handling, and sample attributes.
4. **Execute:** Perform the sample slot copy.

### Choosing the Source Project

The source pane has its own project selector, defaulting to the project you are viewing. Point it at another project to copy out of a project without opening it. It is the same picker as the destination one - see [Copy Banks](./copy-bank.md#choosing-the-source-and-destination-projects) for what it lists and how to browse for a project it does not know about.

<img src={require('@site/static/img/screenshots/tools-copy-sample-slots-source-one.png').default} alt="Copy Sample Slots - One mode" style={{width: '47%'}} /> <img src={require('@site/static/img/screenshots/tools-copy-sample-slots-source-range.png').default} alt="Copy Sample Slots - Range mode" style={{width: '47%'}} />

---

## Configuration Options

### Slot Type
- **Static + Flex:** Copy both Static and Flex slot data.
- **Static Only:** Copy only Static slot data; Flex slots are untouched.
- **Flex Only:** Copy only Flex slot data; Static slots are untouched.

### Sample Assignments

Controls whether sample path references are copied to the destination slots.

- **Copy:** Copy source slot file paths to destination. Show the **Audio Files** sub-option (see below).
- **Don't Copy:** Destination slot paths are left untouched — useful when destination slots already reference valid files and you only want to copy Audio Editor settings.

When **Copy** is selected, the **Audio Files** sub-option controls how the underlying audio files are handled:

- **Mirror locations:** Mirror source references — files referenced from the Audio Pool keep their `../AUDIO/` path, while project-local files are copied to the destination project's root directory. Only available when both projects are in the same Set (pool references would be invalid otherwise).
- **Copy all to project:** Copy all referenced audio files to the destination project's root directory, making the destination self-contained.
- **Move all to Pool:** Move project-local audio files to the Set's shared `AUDIO/` folder and update slot paths to `../AUDIO/` in **both** the source and destination projects.
    - Only available when source and destination projects are in the same Set.
    - If a source file is also referenced by the opposite slot type (e.g., a file used by both a Static and Flex slot), the original file is kept to avoid breaking the other reference — the success message reports how many shared files were preserved.

:::tip
When **Copy** is selected, a warning badge is displayed if any source audio files are missing on disk.
:::

In Mirror locations and Copy all to project, a copied file never overwrites a different file in the destination project: when the name is taken by a file with other audio, the copy is named `name-2.ext` (then `name-3.ext`, and so on) and the slot points at it. A file with the same name and the same audio is reused as is. Its `.ot` file, if any, follows under the new name.

:::note
A `.ot` settings file next to an audio file goes wherever the audio goes: copied with it into the destination project, or moved with it to the Audio Pool. The Octatrack reads a `.ot` when its sample is assigned, in a project or the Audio Pool alike, so it stays useful there. Slots are not changed by it: each slot keeps its own settings in `project.work` and `markers.work`.
:::

### Sample Attributes

Controls whether Audio Editor (AED) settings are copied to the destination slots.

- **Copy:** Copy selected attributes from source to destination, taken from the source slot itself (`project.work` and `markers.work`), which is what the Octatrack plays. A `.ot` next to the sample is not read: the Octatrack only reads it when a sample is assigned.
- **Don't Copy:** The destination slot keeps its gain, timestretch, loop mode and trig quantization - useful when the destination project has its own purposefully configured Audio Editor settings. Its tempo, trim, loop point and slices belong to the sample, so they follow the new one: tempo and trim are set for it, and the old loop point and slices are removed. A slot that already holds that same sample is left as it is. A destination slot that held nothing gets what the Octatrack writes for a newly assigned sample (or the settings of a `.ot` next to it).

When **Copy** is selected, individual attribute toggle buttons let you select exactly which settings to copy (all are selected by default):

| Attribute | Source |
|-----------|--------|
| **Gain** | `GAIN=` field |
| **BPM / Tempo** | `BPMx24=` field |
| **Timestretch** | `TSMODE=` field |
| **Loop mode** | `LOOPMODE=` field |
| **Trig quantization** | `TRIGQUANTIZATION=` field |
| **Trim points** | Markers file: trim_offset, trim_end |
| **Loop point** | Markers file: loop_point |
| **Slices** | Markers file: slices, slice_count |

Use **None** to deselect all, or **All** to select all attributes.

:::note
Recording buffers (Flex slots 129–136) are not affected by Copy Sample Slots — only user-selectable slots 1–128 are copied.
:::

:::note
The **Execute** button is disabled when both Sample Assignments and Sample Attributes are set to "Don't Copy" (nothing to do).
:::

---

## Slot Mapping

Each copied slot(s) respects user selection regarding destination slot ID: For example, copying source slot 2 to destination slot 10 results in a slot with `slot_id = 10`, not the source's original ID.

That's true for both `One` and `Range` source selection.

In case selected destination slot does not leave enough room for all selected source slots (`Range` mode), the warning _Some slots will overflow_ is displayed and the "Execute" button is disabled to prevent an invalid copy. Adjust the source range or the destination start slot to resolve the overflow before executing.

![Copy Sample Slots - Range Overflow](/img/screenshots/tools-copy-sample-overflow.png)


---

## Important Notes

- **Automatic Backup:** Before executing, the app automatically backs up `project.work`, `markers.work`, and any destination audio files (`.wav`) that would be overwritten.
    - When using **Move all to Pool**, the source project's `project.work` and audio files are also backed up since both are modified.
    - See [Quick Start](../getting-started/quick-start.md#automatic-backups) for details.
- **Same Set required for Mirror and Move all to Pool:** Both "Mirror locations" and "Move all to Pool" are only available when source and destination projects are in the same Set. If you select a destination project in a different Set, the audio mode auto-switches to "Copy all to project" — the only option that guarantees all files are self-contained in the destination.
- **Shared files on Move all to Pool:** If the same audio file is referenced by both a Static slot and a Flex slot, and you copy only one slot type (e.g., Static only), the original file is kept in the source project directory after the move — deleting it would break the Flex slot that still references it. The success message reports how many files were preserved for this reason.
