# Patterns Tab - Manual QA Test Cases

## Test Cases

| # | Operation | Test | Steps | Pass Criteria |
|---|-----------|------|-------|---------------|
| **Trig Indicators** | | | | |
| PT1 | Indicators | Trigger glyph | Place a normal sample trig on the device, save, open the pattern | Step shows a solid orange circle |
| PT2 | Indicators | One-shot glyph | Place a one-shot trig (no normal trigger on the same step) | Step shows a solid yellow circle, no orange circle, no "1" text |
| PT3 | Indicators | Trigless glyph | Place a trigless trig | Step shows a solid green circle |
| PT4 | Indicators | Trigless lock glyph | Place a trigless lock (lock trig) | Step shows an outlined green circle (previously displayed nothing) |
| PT5 | Indicators | Rec trig glyph and color | Place a recorder trig, open the pattern with Trigs "All" and Rec trigs "Rows" | A red R shows on the thin rec row right above that step, not inside the step |
| PT6 | Indicators | One-shot rec trig differentiated | Place a one-shot recorder trig | The recorder cell shows a yellow R (not red), the legend lists "One-Shot Rec" |
| PT7 | Indicators | SRC3-only rec trig shown | Place a rec trig armed for SRC3 only (INAB/INCD off) | The step's recorder cell still shows the R indicator |
| PT53 | Indicators | Rec trig sources named | Hold a recorder trig and switch INAB and INCD off with [REC1] and [REC2], leaving SRC3 on; open the pattern | That R is followed by a small "SRC3"; its tooltip says "from SRC3 only"; the details panel lists "Rec Sources: SRC3". A rec trig left on all three sources shows a bare R and lists "Rec Sources: INAB, INCD, SRC3" |
| PT8 | Indicators | Slide glyph | Place a slide trig | Step shows a green rising arrow character (same green as swing; the P-lock P stays blue) |
| PT9 | Indicators | Swing shown when amount above 50 | Set track swing amount above 50, place swing trigs | Swing steps show a green wave icon |
| PT10 | Indicators | Swing hidden at default amount | Leave track swing amount at 50, with swing trigs placed | No swing icons are displayed (50 has no audible effect) |
| PT11 | Indicators | Sample lock shows S without P | P-lock only a sample slot on a step (no other locks) | Step shows S but no P |
| PT12 | Indicators | P counts parameter locks | P-lock two or more machine/LFO/amp parameters on one step | Step shows "2P" (or the matching count) |
| PT13 | Indicators | Steps 17-64 match the device | Program distinct trigs on pages 2, 3 and 4, save, compare | Every trig appears on the exact same step as on the device (no half-page swaps) |
| PT42 | Indicators | Swing amount in pattern header | Set a track's swing amount above 50 for one pattern only | That pattern's header shows a "Swing: N%" chip next to Length/Speed; patterns where the amount is 50 show no chip |
| **Step Details** | | | | |
| PT14 | Step Details | Trigless lock named | Click a trigless lock step | Details panel shows "Trig Type: Trigless Lock" |
| PT15 | Step Details | One-shot rec named | Click a one-shot rec trig step | Details panel shows "Recorder Trig: Yes (One-Shot)" |
| PT16 | Step Details | Slice number in slice mode | Track machine has SLIC on and plays a sliced sample; click a step with a STRT lock | Details show "STRT (Slice): N" where N is the slice number shown on the device |
| PT17 | Step Details | Raw start without slice mode | Same STRT lock but SLIC off or sample without slices | Details show "STRT (Start): raw value" |
| PT51 | Step details | Micro timing is named, not approximated | Nudge a trig off the grid on the device, then open that step in the app | The offset reads as the device writes it, such as +1/32, -5/192 or +23/384 - never a placeholder symbol. A trig on the grid shows no offset at all |
| PT52 | Step details | Micro timing is unaffected by trig repeat | Set a trig repeat on a step that also carries a micro-timing offset | The offset still reads the same: the repeat shares the same byte but does not change the timing shown |
| **Indicator Filters** | | | | |
| PT18 | Filters | Global chip hides everywhere | Click an indicator chip in the "Show:" row | That indicator disappears from every pattern grid; chip appears dimmed |
| PT19 | Filters | Global chip restores | Click the dimmed chip again | Indicator reappears in all patterns |
| PT20 | Filters | All / None | Click "None", then "All" | None hides every indicator in all patterns; All restores them |
| PT21 | Filters | Global filter persists | Hide some indicators, close and reopen the app | The same indicators are still hidden |
| PT22 | Filters | Legend badge is per pattern | With All Patterns displayed, click an indicator badge in one pattern's legend | Indicator disappears only in that pattern; other patterns keep it; badge appears dimmed |
| PT23 | Filters | Legend badge restores | Click the dimmed legend badge again | Indicator reappears in that pattern |
| PT24 | Filters | Globally hidden leaves legends | Hide an indicator via the global chip | It is removed from every pattern legend (no dead per-pattern toggle) |
| **Pattern Header** | | | | |
| PT33 | Pattern header | Chain after when the pattern carries its own value | Open the Patterns tab on a bank whose pattern has USE PRJ SET off | The badge reads "Chain after: N (pattern)" with N the pattern's own value, and the tooltip says USE PRJ SET is off and names the project's value too |
| PT34 | Pattern header | Chain after when the pattern follows the project | Look at a pattern with USE PRJ SET on (the device stores 255) | The badge reads "Chain after: X (project)" with X the project's CHAIN AFTER, and the tooltip says USE PRJ SET is on |
| PT48 | Pattern header | The PAT.LEN default is named, not shown as 0 | Open a project whose CHAIN AFTER is at the device default | The badge reads "Chain after: PLEN (project)" - never "0" |
| PT49 | Pattern header | The badge follows the project setting | Change CHAIN AFTER on the device (or open two projects with different values) and compare patterns that follow the project | Each project's patterns show that project's own value, not a fixed word |
| PT50 | Pattern header | Chain after counts sixteenths | Compare the Chain after badge with the CHAIN AFTER setting on the device for several settings | Each reads the same, including the ones past the fourth where the stored number and the step count differ - setting 8 reads 16/16 and the highest reads 256/16 |
| PT54 | Pattern header | Empty patterns named in the Pattern list | Open the Pattern list on a bank holding empty patterns and one with only recorder trigs | Each pattern without a single trig (sample, trigless, lock, one-shot or recorder) within its length reads "(Empty)"; the recorder-only pattern does not. Once an empty pattern is selected, the closed field shows its name without the tag while the open list still tags it |
| **Trig View** | | | | |
| PT35 | Trig View | Rec rows line up with their steps | Open a pattern whose track has both sample trigs and recorder trigs, Trigs "All", Rec trigs "Rows" | One grid: a thin row above each row of 16 steps holds the recorder trigs, each R directly above its step, closer to its own steps than to the row above; no R inside the steps |
| PT36 | Trig View | Track view | Set the Trigs control to "Track" | Only the track trigs are displayed, no rec rows and no R anywhere |
| PT37 | Trig View | Rec view | Set the Trigs control to "Rec" | Only the recorder grid is displayed, with step numbers, even when the track has no recorder trigs (Hide empty off) |
| PT38 | Trig View | Hide empty drops empty rec rows | Enable "Hide empty" on a track with sample trigs but no rec trigs (Trigs set to "All") | The empty rec rows disappear while the steps stay; with "Hide empty" off the rec rows show even when empty; if nothing has content the pattern card is hidden entirely |
| PT39 | Trig View | Step details include the rec trig | In "All", click a step with a recorder trig, then one without; then switch to "Rec" and click a step | In "All" a single panel opens: trig/lock data plus "Recorder Trig: Yes" or "Yes (One-Shot)", and no recorder line for a step without one. In "Rec" the recorder grid's own panel shows "Recorder Trig: Yes", "Yes (One-Shot)" or "No" |
| PT40 | Trig View | Chips gated by Trigs view | Set the Trigs control to "Track", then "Rec" | In Track view the Rec Trig / One-Shot Rec chips are disabled; in Rec view every non-recorder chip is disabled; "All" restores content-based gating |
| PT41 | Trig View | Recorder selection color | Click a recorder cell on a rec row | The recorder cell outline is red (matching the R indicator); the step below it is selected too, in orange |
| PT43 | Trig View | Merged layout | Trigs "All", set Rec trigs to "Merged" | No rec rows; a step with a recorder trig shows its R inside the step, above the track trig indicators; a step holding only a recorder trig has a red border; hovering the step names the recorder trig |
| PT44 | Trig View | Rec trigs control only in All | Switch Trigs between "Track", "All" and "Rec" | The Rec trigs control (Rows / Merged) shows only in "All"; back in "All" the last chosen layout is kept |
| PT45 | Trig View | Short last row | Rows layout on a pattern whose length is not a multiple of 16 (for example 20) | The last rec row and its steps both start at the first column, each R directly above its step |
| PT46 | Trig View | Track with only recorder trigs | "Hide empty" on, a track with recorder trigs but no sample trigs, Trigs "All" | The pattern card stays, with the R on the rec rows above empty steps; with Trigs "Track" the card is hidden |
| PT47 | Trig View | One legend in All | Open a pattern with recorder trigs in "All" | A single legend under the grid lists Recorder / One-Shot Rec next to the track indicators; clicking one hides it in that pattern only |
| **Keyboard Navigation** | | | | |
| PT25 | Keyboard | Left/Right move selection | Click a step, press Right then Left | Details panel follows: next step, then back |
| PT26 | Keyboard | Tab / Shift+Tab move selection | With a step selected, press Tab then Shift+Tab | Same movement as Right / Left |
| PT27 | Keyboard | Up/Down jump a page row | On a 64-step pattern, select step 1, press Down then Up | Selection moves to step 17, then back to step 1 |
| PT28 | Keyboard | Edges clamp vertically | On a 16-step pattern, press Down | Selection does not move |
| PT29 | Keyboard | Escape closes details | With a step selected, press Escape | Details panel closes |
| PT30 | Keyboard | Right past last step jumps pattern | Single-pattern view, select the last step, press Right | Next pattern is selected with step 1 active |
| PT31 | Keyboard | Left before step 1 jumps back | Single-pattern view, select step 1, press Left | Previous pattern is selected with its last step active |
| PT32 | Keyboard | No hijack while typing | Focus a selector or input, press arrow keys | Normal control behavior; step selection does not move |
