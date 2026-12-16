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
| Pattern Settings | | | | |
| PT55 | Pattern settings | Block shows each pattern's own values | Open a bank whose patterns differ in part, scale, length, speed, tempo and per-track settings; look at the Settings block of several patterns | Each pattern's block shows that pattern's values, not pattern 1's; the Settings toggle hides and shows the blocks, on by default |
| PT56 | Pattern settings | Part and scale mode | In Edit mode, set Part 3, then switch Scale mode to PER TRACK and back to NORMAL | The part reads Part 3 with its name; switching the mode changes the labels (Length and Speed become Master length and Master speed) and adds or removes the Len and Speed columns; the other scale values are kept after the round trip |
| PT57 | Pattern settings | Length and master length | In NORMAL set Length 12; in PER TRACK set Master length 1024, then INF, then 2; set a track Len to 2 and to 64 | Each is accepted on Enter or on leaving the field; 1, 65 (track and NORMAL), 1025 and text are refused and the stored value is shown again; INF lights the INF box and the number field reads a dimmed "-" |
| PT58 | Pattern settings | Length change never copies trigs | Take a 32 step pattern with trigs on both pages, shorten it to 16, lengthen it back to 32 | Only the length changes; the trigs of page 2 are still there and no trig or micro-timing is copied onto steps 16, 32 or 48 |
| PT59 | Pattern settings | Speed and master speed | Set each of the seven speeds in NORMAL, then in PER TRACK for the master and for a track | Each choice is kept after the bank is read again |
| PT60 | Pattern settings | Tempo shown cut, not rounded | Set 30.0, 121.5 and 300.0 in a pattern; try 29.9, 300.1 and 121.55; set a tempo on the device that shows a tenth in its menu and open the project | The accepted values are typed and shown with one decimal; the refused ones leave the stored value; the tempo set on the device reads the same tenth in the app, cut, not rounded up |
| PT61 | Pattern settings | Tempo mode switch | In View mode hover a pattern's Tempo and its icon; in Edit mode hover the icon, click it, click it again | PROJECT mode shows a folder icon, PATTERN mode a step grid icon of the same color, in a box of the same size in both modes; the hover says "Project tempo in use" or "Pattern tempo in use" and what that means, and in Edit mode what a click does; in Edit mode the box has an amber border and a click switches the whole project, every pattern's icon follows; in View mode a click does nothing; each switch is one Undo step |
| PT62 | Pattern settings | Chain after | Switch Use prj set to YES and to NO on a pattern, and pick another Chain after value | YES, Chain after reads a dimmed "-"; NO, the pattern holds PLEN, then the picked value; the Chain after badge in the header follows |
| PT63 | Pattern settings | Swing and start silent | Set swing 50, 65 and 80 and Start silent AUTO, NO and YES on several tracks | Swing outside 50-80 is refused; each value is kept after the bank is read again, on its own track and pattern only |
| PT64 | Pattern settings | Plays free and its dimmed cells | With Plays free off look at 1-shot trk, Trig mode and Trig quant; switch it on, set values, switch it off and on again | Off, the three cells show a dimmed "-"; on, they are controls; the values set before switching off are still there |
| PT65 | Pattern settings | Trig mode and trig quant values | Set Trig mode ONE, ONE2 and HOLD, and Trig quant DIRECT, TR.LEN, 1/16 up to 256/16 | Each is kept after the bank is read again |
| PT66 | Pattern settings | PER TRACK columns | Switch a pattern to PER TRACK scale mode | The track table gains Len and Speed columns; in NORMAL they are absent; MIDI tracks show them too |
| PT67 | Pattern settings | Track selector | Pick T3, then a MIDI track, then All Audio Tracks and All MIDI Tracks | The table lists one row per displayed track: the selected one, T1 to T8, or M1 to M8 |
| PT68 | Pattern settings | One write and one Undo step per change | In Edit mode make three changes in different patterns, then press Undo three times and Redo three times | Each change is written at once; each Undo reverts exactly one change and each Redo restores one |
| PT69 | Pattern settings | Backup of another bank on first edit | Enter Edit mode with All banks displayed, edit a pattern of a bank other than the selected one, edit it again | The first edit of that bank creates a backup of it; a second edit of the same bank does not create another |
| PT70 | Pattern settings | A refused change writes nothing | Type an out of range value and press Enter | The save indicator is not shown for a value dropped by the field; the stored value comes back and the Undo list gains no step |
| PT71 | Pattern settings | View mode is read-only | Leave Edit mode with the Settings toggle on | The block shows the same values as text with no controls |
| PT72 | Pattern settings | Hide empty | Turn Hide empty on and look at a bank with empty patterns | A pattern left without a card has no settings block either |
| PT80 | Pattern settings | Switching modes moves nothing | With the Settings toggle on, switch between View and Edit mode on a NORMAL pattern, then on a PER TRACK pattern with Plays free on and master length INF, in a narrow window (table below the pattern row) and a wide one (table beside it, past a divider) | No label, value, column or the tempo icon moves and the block keeps its height; Edit mode only adds an amber border to each control and a caret to each list |
| PT81 | Pattern settings | Wheel and drag | In Edit mode, turn the wheel over Swing, Tempo, a list and a YES/NO box, then drag a Length up and down; turn the wheel quickly over several notches | Each notch steps the value at once, up for more, the tempo by 1.0 BPM; it stops at the ends of the range; the value is written once, half a second after the last notch, and one Undo takes the whole burst back |
| PT73 | Pattern settings | Hardware: START SILENT | Set AUTO, NO and YES on tracks in the app, open the project on the device | The device menu reads the same value for each track |
| PT74 | Pattern settings | Hardware: lengths | Set NORMAL length 12, a track length of 2, a master length of 1024 and INF in the app, open the project on the device | The device reads the same lengths; the total pattern length follows the length |
| PT75 | Pattern settings | Hardware: tempo | Set 30.0, 121.5 and 300.0 on three patterns in the app with the project in PATTERN tempo mode, open the project on the device | Each pattern shows the same tempo on the device and plays at it |
| PT76 | Pattern settings | Hardware: scale mode and speed | Set PER TRACK with a master speed and track speeds in the app, open the project on the device | The scale mode, master speed and every track speed read the same in the SCALE SETUP menu |
| PT77 | Pattern settings | Hardware: swing, plays free, trig mode and trig quant | Set a swing, Plays free, 1-shot trk, Trig mode and Trig quant on a track in the app, open the project on the device | Each value reads the same in the device menu |
| PT78 | Pattern settings | Hardware: part and chain | Set Part 4 and a USE PRJ SET off with CHAIN AFTER 16/16 on a pattern in the app, the same on the pattern the device opens on, and USE PRJ SET on another pattern; open the project on the device | Each pattern is linked to the part set, including the one the device opens on, and the device reads USE PAT SET with the same chain value, or USE PRJ SET checked |
| PT79 | Pattern settings | Hardware: tempo mode | Switch the project to PATTERN tempo mode in the app, open it on the device | The device is in PATTERN tempo mode |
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
