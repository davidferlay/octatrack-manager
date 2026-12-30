---
sidebar_position: 15
sidebar_label: Fix Incompatible Samples
---

# Fix Incompatible Samples

The Octatrack hardware is very specific about the audio it can play: only WAV or AIFF, at 44.1 kHz, in 16- or 24-bit. Anything else is unsupported by the Octatrack.

This feature finds any incompatible files and converts them in place, wherever they live:
- in **Audio Pool**
- in individual **project's own directory**

The tool is called **Fix Incompatible Samples** in both places; where it is opened from decides what it scans:

| Opened from | What it scans |
|-------------|---------------|
| [Audio Pool](audio-pool.md)'s **Tools** tab | The Set's shared `AUDIO/` pool, optionally every project's own directory too |
| A project's [**Tools**](navigation.md) tab | This project's own directory, plus any pool file its slots reference |

---

## What gets flagged

The scan checks whether a file conforms to Elektron's specification, not whether the Octatrack happens to cope with it. A file is listed when any of these is true:

| Reason | Compat badge | Plays on the device? |
|--------|--------------|----------------------|
| Sample rate is not 44.1 kHz | straight face | Yes, at the wrong speed and pitch |
| Bit depth is not 16 or 24 | sad face | 8-bit and 32-bit integer do, 32-bit float does not |
| More than two channels | sad face | No |
| A format the Octatrack cannot read (MP3, FLAC, OGG, M4A, AAC) | `??` | No |
| A WAV or AIFF whose header cannot be parsed | `??` | Often yes |

The review screen carries the same information per file in a Reason column.

<img src={require('@site/static/img/screenshots/audio-pool-compat-badges.png').default} alt="Compat badges in the Audio Pool" style={{width: '80%', display: 'block', margin: '0 auto'}} />

---

## Health Indicators

Both scopes are scanned automatically in the background, when opening either:

- **Audio Pool page:** in the toolbar above the file list, next to the file count.
- **Project's Flex/Static tabs:** in the toolbar above the slot table, next to the slot count.

Once the scan is complete, a health glyph appears. It can either indicate:
- The number of incompatible files found
    - Click it to go to **Fix Incompatible Samples** for that scope
- Or a green check if all audio files are playable by the Octatrack

<img src={require('@site/static/img/screenshots/audio-pool-health-incompatible.png').default} alt="Health glyph with 4 incompatible files" style={{width: '65%', display: 'block', margin: '0 auto'}} />

<img src={require('@site/static/img/screenshots/audio-pool-health-ok.png').default} alt="Health glyph when every file is playable" style={{width: '38%', display: 'block', margin: '0 auto'}} />


Rescanning can be re-triggered fresh by clicking on:
- **Refresh file lists** in top right corner of Audio Pool page
- **Refresh project** (in top right corner of project page)

---

## Fixing a single file

Specific audio files can be converted specifically using the right-click contextual menu operation "*Convert to Octatrack format*":
- **In the Audio Pool** (pane or page): Right-click a file whose **Compat** badge isn't a happy smiley.
- **On a sample slot** (Flex/Static tab): Toggle on Edit mode and right-click a slot referencing an incompatible file.

Either way, conversion starts immediately in place and a progress throbber is displayed.

Every slot reference across all projects of Set is updated to reference the new converted file automatically.

When a file is resampled to 44.1 kHz, every slot playing it gets its trim points, loop point and slices moved to the new sample positions (slots count positions in samples, so they would otherwise point past where they should), and a `.ot` next to the file is rescaled and renamed with it. `markers.work` is backed up first.

---

## Fixing all files in bulk

Opened from the **Audio Pool**:

- Option "**Include all projects of Set**" can be enabled to include incompatible files found in any project's own directory, not just Audio Pool.

![Fix Incompatible Samples - Audio Pool](/img/screenshots/tools-fix-incompatible-pool.png)

Opened from a **project**:

- Option "**Include un-referenced samples of project**" can be enabled to also include files found in the project's own directory that aren't assigned to any Sample Slot.

![Fix Incompatible Samples - project with nothing to fix](/img/screenshots/tools-fix-incompatible-project.png)

### Reviewing and applying

With Review before applying changes checked, Execute opens the list of planned changes: one row per file, with its Reason and the conversion it gets. Apply Changes starts the conversion.

![Fix Incompatible Samples - Review planned changes](/img/screenshots/tools-fix-incompatible-review.png)

Right-click a row to open the file's folder or copy its path:

<img src={require('@site/static/img/screenshots/tools-fix-incompatible-row-menu.png').default} alt="Review row menu" style={{width: '65%', display: 'block', margin: '0 auto'}} />

When the run ends, a summary gives the number of files converted, and the Status panel comes back with a green 0:

<img src={require('@site/static/img/screenshots/tools-fix-incompatible-done.png').default} alt="Files converted" style={{width: '66%', display: 'block', margin: '0 auto'}} />

<img src={require('@site/static/img/screenshots/tools-fix-incompatible-ok.png').default} alt="Nothing left to fix" style={{width: '61%', display: 'block', margin: '0 auto'}} />

---

## Stopping and resuming

A large pool can take a while to convert. The run can be stopped at any point with the Cancel button, and it stops at a file boundary, so no file is left half-converted.

Everything converted before the stop is kept, and Sample Slots references are repointed for those files as usual, so no project is left pointing at a name that no longer exists.

Nothing needs to be resumed later. Re-opening the tool runs a fresh scan: files converted earlier now conform and no longer show up, so what comes back is exactly what is left to do. Files added, removed or edited in the meantime are picked up by that same scan.

---

## Compatibility fix

- Each file is converted to **44.1 kHz 16/24-bit WAV** — the same high-quality conversion used during import into the pool.
- The **original file is replaced**: `loop.mp3` becomes `loop.wav` (a numbered suffix like `loop-1.wav` is used if that name is already taken); a 48 kHz `snare.wav` keeps its exact name.
- **Sample Slots references are updated automatically:** every project of Set that referenced an incompatible file is updated to use converted one if needed.

:::info
Each modified project file is backed up first (under that project's `backups/` directory)
:::

---

## See also

- [Manage Audio Pool](audio-pool.md) — browsing, importing and organizing the shared pool.
- [View & Manage Sample Slots](sample-slots.md) — the Audio Pool pane and per-slot Usage/Compat columns.
- [Fix Missing Samples](fix-missing-samples.md) — for slots pointing at a file that no longer exists at all, rather than one that exists but won't play.
