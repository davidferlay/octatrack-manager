# Scenes Tab - Manual QA Test Cases

Functional test cases for the Scenes tab: the sixteen scenes each Part holds, what each
one locks, and which two the crossfader sits between. Covers behaviour only, not styling.

A scene is a snapshot the crossfader morphs towards. It holds only the parameters put
into it; every other parameter carries on from the Part. That is why a scene reads as a
list of what it holds rather than as a second set of parameter pages.

Preconditions unless stated otherwise: open a project, go to the Scenes tab, and pick a
bank. A bank whose scenes were built on the device gives the most to look at.

## Reading a Part's scenes

| # | Operation | Test | Steps | Pass Criteria |
|---|-----------|------|-------|---------------|
| SC1 | Grid | Sixteen scenes | Open the Scenes tab | Sixteen cards, numbered 1 to 16 |
| SC2 | Grid | How much each holds | Look at the cards | Each shows how many parameters it holds; one holding nothing shows a dash and is dimmed |
| SC3 | Grid | Counts match the device | Compare a scene's count with the same scene on the device | The same parameters are counted - every track, every page, the track's XLV, and the XDIR AB and XDIR CD of the MIXER |
| SC4 | Grid | Crossfader ends marked | Look for the A and B markers | They sit on the two scenes the crossfader morphs between, matching the fader below |
| SC5 | Grid | Both ends on one scene | Open a Part whose A and B are the same scene | Both markers are on it, and the fader says moving it changes nothing |
| SC6 | Select | Choosing a scene | Click a scene card | Its contents are listed below, and the card is marked as the chosen one |
| SC7 | Select | No reload on select | Click through several scenes | They switch at once - the bank is read once for the whole Part, not once per scene |

## What a scene holds

| # | Operation | Test | Steps | Pass Criteria |
|---|-----------|------|-------|---------------|
| SC8 | Detail | Grouped by track | Choose a scene that locks several tracks | One block per track, each with its track badge and the machine it runs |
| SC9 | Detail | Only the tracks it touches | Choose a scene that locks one track | Only that track is shown, not eight headings with nothing under them |
| SC10 | Detail | Page named per lock | Look at the listed parameters | Each says which page it belongs to - SRC, AMP, LFO, the effect's own short name, or XLV |
| SC11 | Detail | SRC named after the machine | Compare a scene lock on a Flex track with one on a Pickup track | The first position reads PTCH on both, the second STRT on the Flex track and DIR on the Pickup one |
| SC12 | Detail | FX named after the effect | Load a filter in FX1, lock one of its parameters in a scene, then load a reverb | The lock is named after whichever effect is loaded - the same position reads differently |
| SC13 | Detail | Values read as the device shows them | Lock a centred parameter such as AMP VOL | It reads either side of zero, as the Parts pages show it, with the raw byte in the tooltip |
| SC14 | Detail | XVOL has a home here | Lock the AMP page's sixth position in a scene on the device | It is listed as XVOL. This is the only place it appears - the device shows it only while a scene key is held, so the Parts editor offers no knob for it |
| SC15 | Detail | The track's crossfader level | Lock a track's XLV in a scene | It is listed as XLV, separately from the parameter pages it does not belong to |
| SC16 | Detail | An empty scene says so | Choose a scene holding nothing | It says nothing is held and explains that the crossfader leaves everything as the Part sets it |
| SC181 | Detail | The XDIR of the inputs | On the device, open the MIXER, hold a scene key and set XDIR AB to MAX and XDIR CD to MIN, save, then open that scene in the app | A MIXER card follows the tracks, with XDIR AB at MAX and XDIR CD at MIN |
| SC182 | Detail | A scene that holds only XDIR | Open a scene whose only locks are XDIR | It is not shown as empty: its card counts them, and the MIXER card is the only one listed |
| SC183 | Detail | XDIR explained | Hover XDIR AB, then XDIR CD | Each says which inputs it acts on and what MIN and MAX mean |
| SC17 | Detail | Untouched parameters are absent | Compare a scene's list against the device | Only the parameters the scene actually holds are listed - a parameter it leaves alone is not shown at any value |

## Scenes belong to a Part

| # | Operation | Test | Steps | Pass Criteria |
|---|-----------|------|-------|---------------|
| SC18 | Part | Switching Part | Switch between the four Part tabs | The scenes change with the Part - each Part has its own sixteen |
| SC19 | Part | The Part follows the Parts tab | Pick a Part on the Parts tab, then open Scenes | The same Part is selected, and the other way round |
| SC20 | Part | Switching bank | Change bank | The scenes are those of the new bank's Part |
| SC21 | Part | Reading the working copy | Edit a scene on the device without saving the Part, then open the project | The edited values are shown - the tab reads the same working copy the Parts editor does, not the device's Reload Part backup |

## Changing what a scene holds

Editing is gated on Edit mode, as everywhere else. Writes go to the working copy of the
bank, the same one the Parts editor uses; the device's own Reload Part backup is never
touched.

| # | Operation | Test | Steps | Pass Criteria |
|---|-----------|------|-------|---------------|
| SC22 | Edit | Read-only in View mode | Look at a scene in View mode | The values cannot be typed into, and there are no Copy, Paste or Clear buttons |
| SC23 | Edit | Change a value | In Edit mode, type a new value into a parameter the scene holds | It is saved against that scene, that Part and that track, and the device plays the new value when the crossfader reaches that scene |
| SC24 | Edit | Values are typed as they read | Change a centred parameter such as AMP VOL to -20 | It is stored as the device would store it, not as the number typed |
| SC25 | Edit | Step with the wheel | Hover a value and turn the wheel | It steps one setting at a time, the same as on the Parts pages |
| SC26 | Edit | Take a parameter out | Click the x beside a parameter the scene holds | It leaves the scene, the count drops by one, and the device goes back to using the Part's own value there |
| SC27 | Edit | Put a parameter in | Turn on "Show all params", then click the dash beside a parameter the scene does not hold | It joins the scene at its default, and the count rises by one |
| SC28 | Edit | Show all params | Turn "Show all params" on and off | On, every parameter the track's machine and effects actually use is listed; off, only the ones the scene holds |
| SC29 | Edit | Positions the machine does not use | With "Show all params" on, look at a Thru or Neighbor track | Only the parameters that machine actually has are offered - a scene can store a byte elsewhere but the device has nothing to apply it to |
| SC30 | Edit | Copy and paste a scene | Copy one scene, select another, press Paste | The second holds exactly what the first did, and the first is unchanged |
| SC31 | Edit | Paste needs a copy first | Before copying anything, look at Paste | It is disabled until a scene has been copied |
| SC32 | Edit | Paste across Parts | Copy a scene, switch Part, then paste | The scene is written to the Part now being shown |
| SC33 | Edit | Empty a scene | Press Clear on a scene that holds something | It holds nothing afterwards, and Clear is then disabled |
| SC179 | Edit | A scene that only locks the crossfader levels | On the device, give a scene XDIR locks (AB or CD) and nothing else, save, then look at Clear in the app; press it | Clear is enabled. Afterwards the scene holds nothing on the device either |
| SC180 | Edit | Copied scenes take the XDIR locks along | Copy a scene with XDIR locks onto another scene, then edit a value of the first one; open the project on the device | Both scenes hold the same XDIR locks, and the edit left them alone |
| SC184 | Edit | Put an XDIR in | In Edit mode, turn on "Show all params", go to the MIXER card after T8 and click the dash beside XDIR CD | It joins the scene at MIN, and the count rises by one |
| SC185 | Edit | Change an XDIR | Type MAX over MIN, or turn the wheel on it | It goes between MIN and MAX, with nothing in between |
| SC186 | Edit | Take an XDIR out | Click the x beside XDIR AB | It leaves the scene, XDIR CD stays, and the tracks are left alone |
| SC187 | Edit | The device agrees on XDIR | Set XDIR AB to MAX and leave XDIR CD out, then open the project on the device, open the MIXER and hold that scene's key | XDIR of inputs A/B reads MAX, and the one of inputs C/D is not locked |
| SC188 | Edit | XDIR in the Matrix | Open the Matrix on a Part where one scene holds an XDIR AB, and click the dash of another scene in that row | The row comes after the tracks, under MIXER. The other scene now holds XDIR AB at MIN |
| SC189 | Edit | XDIR in Compare | Compare a scene that holds an XDIR with one that does not | A MIXER card shows it beside a dash. It has no arrows to copy a track across |
| SC190 | Edit | Track copy leaves XDIR alone | Copy a track of a scene with XDIR locks and paste it into another scene | Only the track's locks are pasted. The MIXER card has no copy or paste button |
| SC191 | Randomize | XDIR is never rerolled | Randomize a scene that holds XDIR and track parameters, then open "Randomize with bounds" on it | XDIR keeps its values and is not in the list of parameters |
| SC192 | Randomize | Nothing but XDIR | Select a scene that holds only XDIR | Randomize is disabled |
| SC193 | Saving | XDIR against the saved copy | Change an XDIR of a Part that has a saved copy, open See diffs, then right-click the value and pin it, and Reload the Part | See diffs lists it as "Scene N MIXER", XDIR AB or XDIR CD, with both values. The pinned one keeps its value on Reload, the other goes back |
| SC194 | Saving | Reload value of an XDIR taken out | Save a Part whose scene holds XDIR CD, take XDIR CD out, turn on "Show all params", then right-click its dash and choose Reload value from Part | XDIR CD is back at its saved value, and XDIR AB is not touched |
| SC195 | Saving | Go to param on an XDIR | With another scene selected, open See diffs, right-click the XDIR line and choose Go to param | The window closes and the scene that holds the XDIR is selected, with its MIXER card |
| SC196 | Undo | XDIR comes back | Change an XDIR, press Undo, then Redo | Undo puts the value back as it was, Redo sets it again |
| SC197 | Edit | XDIR in View mode | Look at the MIXER card in View mode, with "Show all params" on | The values are shown, and can be neither changed, added nor removed |
| SC198 | Actions | XDIR goes to the other end | With the A end on a scene that holds XDIR AB, press "Copy A to B". Then empty the A scene and press "Swap A/B" | The B scene holds the same XDIR AB. After the swap it is in the A scene and gone from the B one |
| SC199 | Actions | XDIR in several scenes | Copy a scene that holds XDIR, open the Matrix, pick three scenes with Shift, press Paste, then Clear | All three hold the XDIR, then none does |
| SC200 | Crossfader | XDIR alone is not empty | Open the A drop-down on a Part where a scene holds only XDIR | That scene is not marked "(empty)" |
| SC201 | Edit | XLV put in and taken out | In Edit mode, take XLV out of a track that also holds AMP VOL, then put it back with "Show all params" on; put it in another scene from the Matrix | The count of each scene goes down or up by one, the other values of the track stay as they were, and XLV comes in at MIN |
| SC34 | Edit | Nothing else is disturbed | Change one scene, then check the other fifteen and the other Parts on the device | Only the scene that was edited changed |
| SC35 | Edit | The device agrees | Make an edit, save, then open the project on the device | The scene holds what the app showed, and the crossfader morphs to it |
| SC36 | Edit | Reload Part still works | Edit a scene in the app, then use Reload Part on the device | The device restores its own backup - the app never wrote to it |

## The crossfader

Which two scenes the fader sits between belongs to the Part, not to either scene, so it
is shown and set on its own and never touches what a scene holds.

| # | Operation | Test | Steps | Pass Criteria |
|---|-----------|------|-------|---------------|
| SC37 | Fader | Both ends shown | Look at the fader below the scene list | Scene A at the left end, scene B at the right, with the travel drawn between them |
| SC38 | Fader | An end with nothing to reach | Point an end at a scene that holds nothing | That entry is marked as empty - the fader has nothing to morph towards there |
| SC39 | Fader | Read-only in View mode | Look at the fader in View mode | Neither end can be changed |
| SC40 | Fader | Move an end | In Edit mode, pick another scene for the A end | It is saved against the Part, and nothing a scene holds changes |
| SC41 | Fader | Step with the wheel | Hover an end and turn the wheel | It moves through the scenes one at a time |
| SC42 | Fader | Both ends on one scene | Set both ends to the same scene | A floating note says moving the fader then changes nothing |
| SC43 | Fader | Per Part | Set the ends on one Part, then switch Part | Each Part has its own pair of ends |
| SC44 | Fader | The device agrees | Set the ends, save, then open the project on the device | The crossfader morphs between the scenes that were picked |
| SC45 | Mute | Both ends live | Open Scenes on a project where neither end is muted | The A and B letters are both lit orange |
| SC46 | Mute | Reads the project | Mute scene slot B on the device, save, reopen the project | The B end fades back and its letter is outlined in red; the A end is unchanged |
| SC47 | Mute | Read-only outside Edit mode | Leave Edit mode off and click an end letter | Nothing changes; the letter is not clickable |
| SC48 | Mute | Mute an end | In Edit mode, click the A letter | It turns red and outlined, and the scene beside it fades back |
| SC49 | Mute | Unmute again | Click a red outlined letter | The end comes back to full strength |
| SC50 | Mute | One end at a time | Mute A | B is left alone |
| SC51 | Mute | Belongs to the project | Mute an end, then switch Part | The mute is the same on every Part of the project |
| SC52 | Mute | Nothing else is rewritten | Mute an end, then check the project's sample slots and settings | Every other value in the project file is as it was |
| SC53 | Mute | The device agrees | Mute an end, save, then open the project on the device | That scene slot is muted, as if FUNC + SCENE had been pressed |
| SC54 | Mute | What a mute does | Mute the end a scene full of locks sits on | On the device, that end leaves everything as the Part sets it |
| SC55 | Actions | Show all params stays put | Note where "Show all params" sits, then turn Edit mode on | Copy, Paste and Clear appear to its left and it does not move |
| SC56 | Actions | Show all params reads as on | Turn "Show all params" on | It is highlighted, and every parameter is listed |
| SC57 | Actions | Copy A to B | In Edit mode, with the ends on different scenes, press "Copy A to B" | The B end's scene holds what the A end's scene held, and is the one on show |
| SC58 | Actions | Copy B to A | Press "Copy B to A" | The A end's scene holds what the B end's scene held |
| SC59 | Actions | Copy between the same scene | Set both ends to one scene | Both copy buttons are refused |
| SC60 | Actions | Randomize keeps the shape | Press "Randomize" on a scene holding three parameters | It still holds those three, with new values |
| SC61 | Actions | Randomize stays legal | Randomize a scene holding a parameter with gaps in its range, several times | Every value is one the device's own encoder would produce |
| SC62 | Actions | Randomize on an empty scene | Select a scene holding nothing | "Randomize" is refused |
| SC63 | Actions | Randomize the device agrees | Randomize, save, then open the project on the device | The scene reads back the values the app showed |
| SC64 | Saving | The header matches Parts | Open Scenes | The same bank header as Parts: name, Reload/Save/Save All and the See diffs icon, and the four Part tabs |
| SC65 | Saving | Nothing to save at first | Open Scenes in Edit mode without changing anything | Save and Save All are refused |
| SC66 | Saving | A scene edit marks the Part | Change any scene value | The Part's tab gains its asterisk and Save becomes available |
| SC67 | Saving | Save commits the Part | Press Save | The Part's saved copy is replaced and the asterisk clears |
| SC68 | Saving | Reload discards scene edits | Change a scene, then press Reload | Every scene in the Part goes back to the saved copy |
| SC69 | Saving | Reload needs a saved copy | Open a Part never saved, change a scene | Reload is refused with "No saved state yet" |
| SC70 | Saving | The device agrees | Change a scene, save, open the project on the device | The Part shows no asterisk, and Reload Part restores what was saved |
| SC71 | Saving | A mute is not a Part edit | Mute an end | Save stays refused: the mute is project state, not Part data |
| SC72 | Saving | Writes wait | Turn a scene value quickly with the wheel | The bank is written once the turning stops, not once per notch |
| SC73 | Saving | A change of mind is one write | Mute and unmute an end quickly | One write, of where it ended up |
| SC74 | Track copy | Offered only in Edit mode | Look at a track's heading outside Edit mode | No copy or paste buttons |
| SC75 | Track copy | Nothing to paste at first | Enter Edit mode without copying | Paste is refused on every track |
| SC76 | Track copy | Copy one track | Press copy on a track, pick another scene, press paste on the same track | That scene holds what the first one held for that track |
| SC77 | Track copy | The other tracks are untouched | After the paste above, check the other seven tracks | They hold what they held before |
| SC78 | Track copy | Same track only | Copy track 1, then look at track 2's paste | It is refused: the same byte means a different parameter on another machine |
| SC79 | Track copy | Not back into its own scene | Copy a track and stay on that scene | Paste is refused, saying it is already this scene |
| SC80 | Track copy | Separate from the whole-scene clipboard | Copy a scene, then copy a track | The scene is still there to paste |
| SC81 | Track copy | The device agrees | Copy a track between scenes, save, open the project on the device | That scene holds the copied track's locks |
| SC82 | Loading | All Banks is offered | Open Scenes once the project has loaded | "All Banks" is selectable, not stuck on "(loading...)" |
| SC83 | Loading | All Banks shows every bank | Pick All Banks on Scenes | One Scenes panel per loaded bank |
| SC84 | Loading | Read ahead | Open a project, wait for the banks, then open Scenes | The scenes are already there, with no per-bank wait |
| SC85 | Track copy | Green marks the destination | Copy a track, then pick another scene | That track's paste button is green; the other tracks' are not |
| SC86 | Track copy | The count does not move | Note where a track's parameter count sits, then toggle Edit mode | The buttons appear to its left and the count stays put |
| SC87 | Help | The same help as Parts | Hover a scene row for an AMP or SRC parameter | The same description the Parts page gives for it |
| SC88 | Help | Named by the loaded effect | Hover a scene row for an FX position | It is described as the effect currently loaded in that block |
| SC89 | Help | The scene-only pair | Hover XLV and XVOL | Each says what it does and what MIN and MAX mean, and that one acts before the effects and the other after |
| SC90 | Grid | Wheel through the scenes | Hover the scene grid and turn the wheel | The selection moves one scene at a time, and stops at either end |
| SC91 | Grid | Wheel outside Edit mode | Turn the wheel over the grid without Edit mode | The selection still moves; nothing is written |
| SC92 | Loading | One read per bank | Open a project, wait for the banks, then open Scenes and step through all four Parts | No Part waits on a read: one read of a bank covers all four of its Parts |
| SC93 | Loading | A bank that will not read | Open a project with one damaged bank file, then open Scenes on that bank | The other banks still show their scenes, and that bank reports its own error |
| SC94 | Loading | Another project is read again | Open one project, open Scenes, then open a different project and open Scenes | The second project's own scenes are shown - bank letters repeat between projects, so the first one's must not be reused |
| SC95 | All banks | The same scene in every bank | Pick a scene, then pick All Banks | Every bank shows that same scene number as the chosen one |
| SC96 | All banks | Back to one bank | From All Banks, pick a single bank | Only that bank is shown, and it is the one picked |
| SC97 | All banks | Each bank named | Pick All Banks | Each panel carries its own bank name and letter |
| SC98 | Saving | Each scene is written once | Change a value in one scene, then another in a different scene | Both changes reach the file - the two writes do not collapse into one |
| SC99 | Saving | Moving the fader twice is one write | Move one crossfader end through two scenes quickly | The bank is written once, for where it ended up |
| SC100 | Saving | A refused write says so | Make the card read-only, then change a scene value | The failure is reported, and the Part stays marked as holding changes |
| SC101 | Mute | A freshly copied project | Copy a project folder that has no project.work, open it, and look at the ends | The mutes read as the device left them in the stored project file |
| SC102 | Mute | A project file without the keys | Open a project whose file carries no SCENE_A_MUTE line, mute an end | The mute takes, and the key is added to the project's state rather than lost |
| SC104 | Swap | Swap A/B is offered | Enter Edit mode with the ends on different scenes | "Swap A/B" sits beside the two copy actions |
| SC105 | Swap | Refused on one scene | Put both ends on the same scene | Swap is refused: there is nothing to exchange |
| SC106 | Swap | The two scenes trade contents | Press Swap A/B | Each end's scene now holds what the other held; the ends still point where they pointed |
| SC107 | Swap | The device agrees | Swap, save, open the project on the device | Moving the fader builds towards the other sound |
| SC108 | Matrix | Reading the whole Part | Press the Matrix tab | One row per parameter any scene holds, with a column per scene |
| SC109 | Matrix | A dash means untouched | Look at a row in a scene that does not hold it | A dash, not a zero: the Part's own value applies there |
| SC110 | Matrix | Values read as the device shows them | Compare a matrix cell with the same parameter in the Scene tab | The same reading, not the raw byte |
| SC111 | Matrix | The ends and the chosen scene are marked | Look at the column headings | The A and B columns are marked, and the chosen scene is highlighted |
| SC112 | Matrix | Headings are plain numbers | Look at the column headings | Each is the scene number, centred; the two crossfader ends are coloured rather than labelled |
| SC112b | Matrix | Show all params | Turn on "Show all params" in the Matrix | Every position a scene could hold is listed, including rows no scene holds |
| SC112c | Matrix | Filling an empty row | With Show all params on, press a dash in Edit mode | That parameter goes into that scene at its default |
| SC113 | Matrix | Read-only outside Edit mode | Open the Matrix without Edit mode | Values cannot be changed and nothing is written |
| SC114 | Matrix | Editing in place | In Edit mode, change a value in a matrix cell | That scene's parameter changes, not the selected scene's |
| SC115 | Matrix | Adding from the matrix | In Edit mode, press the dash in a cell | That parameter goes into that scene at its default |
| SC116 | Compare | Opens on the crossfader ends | Press Compare | The two sides are the A and B scenes, marked as such, chosen above the cards |
| SC116b | Compare | A card per track | Compare two scenes that touch several tracks | One card per track, laid out across the width like the scene list, not one long table |
| SC116c | Compare | How far the fader moves it | Find a parameter both sides hold at different values | The difference is shown, green when it rises and red when it falls |
| SC116d | Compare | Nothing to move | Find a parameter only one side holds | No difference is given: there is nothing to travel between |
| SC116e | Compare | Each card counts what moves | Look at a card's heading | It counts the parameters that differ between the two sides |
| SC117 | Compare | Each side picks its own scene | Change either side's drop-down | Only that side changes |
| SC118 | Compare | The grid sets the left side | With Compare open, click a scene card | The left side reads that scene |
| SC119 | Compare | Follows a moved end | Move a crossfader end while Compare is on its defaults | That side re-reads against the new end |
| SC120 | Compare | Only what either holds | Compare two scenes | Rows neither holds are left out; rows both agree on are dimmed |
| SC121 | Compare | Same scene both sides | Set both sides to one scene | Every row reads as agreeing, so nothing differs |
| SC122 | Compare | Nothing to compare | Compare two scenes that both hold nothing | It says so plainly rather than showing an empty table |
| SC122b | Compare | Editing in place | In Edit mode, change a value on either side | That side's scene changes |
| SC122c | Ends | Assign from the grid | Right-click a scene card in Edit mode | A menu offers "Assign to A" and "Assign to B" |
| SC122f | Ends | Compare from the grid | Right-click a card and choose Compare with A, B or selected | The Compare tab opens with that scene against the one chosen |
| SC122g | Ends | Comparing A with itself | Right-click the A end's own scene | "Compare with A" is refused |
| SC122h | Layout | The fader sits with the tabs | Open the Scenes tab | The crossfader is on the same row as the view tabs, not below the list |
| SC122i | Layout | The same operations in every view | Enter Edit mode and step through Scene, Matrix and Compare | Copy, Paste, Clear, Randomize, the three end actions and Show all params are the same in all three |
| SC122j | Layout | Edit mode does not move the rows | In the Matrix, note a row's position, then toggle Edit mode | The rows stay where they are |
| SC122k | Matrix | A column heading sits over its values | Look down a column | The number and the values below it share a centre line |
| SC122d | Ends | The end already there | Right-click the scene an end already points at | That end's entry is refused |
| SC122e | Ends | Read-only outside Edit mode | Right-click a card without Edit mode | Both entries are refused |
| SC123 | Undo | A scene edit can be taken back | Change a scene value, then press Undo in the project header | The value goes back and the scene reads as it did |
| SC124 | Undo | One history for the project | Change a Part, then a scene, then Undo twice | Both go back, newest first, from the same pair of buttons |
| SC125 | Matrix | A heading chooses its scene | Click a column heading | That scene becomes the chosen one, as clicking a card does |
| SC126 | Matrix | Headings step with the wheel | Hover the heading row and turn the wheel | The chosen scene moves one at a time, as over the grid |
| SC127 | Matrix | Taking a value out | In Edit mode, point at a cell and press its cross | That parameter leaves that scene |
| SC128 | Matrix | The cross stays out of the way | Look at the matrix without pointing at a cell | No crosses are shown; sixteen columns of them would be all there is |
| SC129 | Compare | Show all params | Turn it on while comparing | Every position either side could hold is listed, so an empty one can be filled |
| SC130 | Compare | Make one side match the other | In Edit mode, press a card's arrow | That track's whole scene state is copied to the other side |
| SC131 | Compare | Not offered on one scene | Set both sides to the same scene | The arrows are not shown: there is nothing to copy between |
| SC132 | Actions | Every operation says what it did | Use Copy, Paste, Clear or Randomize | A floating badge names what happened, as copying a path on the project list does |
| SC133 | Actions | The badge fades | Wait after an operation | It goes on its own rather than staying put |
| SC134 | Matrix | The chosen column is marked edge to edge | Choose a scene and look at its column | The heading's blue spans the column, flush with the cells below it |
| SC135 | Undo | It leaves your place alone | Open the Matrix on a chosen scene, make a change, then Undo | The Matrix is still open on the same scene, with the same options set |
| SC136 | Undo | A scene edit comes back exactly | Change a scene value, Undo, then re-read the scene | The scene holds what it held before, and the bank file is unchanged |
| SC137 | Matrix | Reading a whole Part | Open the Matrix on a Part whose scenes touch several tracks and pages | Every parameter any scene reaches for has a row, in track then page order |
| SC138 | Matrix | Named by what the track runs | Change a track's machine, then open the Matrix | That track's SRC rows are named for the new machine |
| SC139 | Matrix | Named by the effect loaded | Change a track's FX1, then open the Matrix | That track's FX1 rows are named for the new effect |
| SC140 | Values | Drag a scene value | In Edit mode, drag a scene value up or down | It follows the drag, as the Parts values do |
| SC141 | Grid | A swipe does not change the scene | Drag across the scene grid | The chosen scene stays put; only the wheel moves it |

| SC142 | Randomize | One control, two halves | Enter Edit mode and read the actions row | "Randomize" carries a gear at its right edge. At rest the pair reads as one button; hovering shows the divider and highlights whichever half is under the pointer. Neither appears outside Edit mode |
| SC142b | Randomize | The halves do different things | Click the word, then the gear | The word rerolls straight away; the gear opens the modal |
| SC142c | Randomize | The hovered half owns the outline | Hover the word, then the gear | Whichever half is under the pointer is outlined in orange all the way round, the divider between them included |
| SC143 | Randomize | The plain one is unchanged | Press "Randomize" | It rerolls every value the selected scene holds, full range, with no questions asked |
| SC144 | Randomize | A modal opens | Press the gear | A modal titled "Randomize" opens over the page, wider than it is tall, with a close button in its header. Bounds and Scenes sit on the left, the parameter list fills the right |
| SC144b | Randomize | The header reads like the others | Look at the modal header | An orange glyph, the name, then a quiet line saying how many parameters in how many scenes, and the close button at the right - the same shape as the Missing Samples header. No rule under the title |
| SC144c | Randomize | The header count follows the choices | Add scenes or untick parameters | The line beside the title keeps up with what is about to run |
| SC145 | Randomize | Where it starts | Open it | Bounds is on Window at 0% to 100%, Scenes is on "Current Scene" with no grid shown, and every parameter that scene holds is in |
| SC145b | Randomize | The grid is kept out of the way | Press "Selected Scenes", then "Current Scene" again | The sixteen-scene grid appears and disappears with the choice, and the current scene is what gets rerolled while it is hidden |
| SC146 | Randomize | Parameters are grouped by page | Open it on a scene holding several pages | Each page it holds is a heading - SRC, AMP, LFO, the effects named for what is loaded, XLV - with that page's parameters under it, named by track |
| SC147 | Randomize | A window slices each range | Set the window to roughly the top half, run it several times, and read the values | Each value lands in the top half of its own range, whatever that range is: a 0-127 level and a -64-63 LFO speed both move to their own upper halves |
| SC147b | Randomize | The sliders explain themselves | Hover either bounds slider | A tooltip says what that mode does; neither explanation takes up room in the modal |
| SC148 | Randomize | A narrow window | Set both handles together and run it | Every value lands on that one point of its range |
| SC149 | Randomize | The handles cannot cross | Drag the low handle past the high one | It stops at the other handle rather than passing it |
| SC150 | Randomize | Drift moves a value a little | Switch to Drift, set a small amount, and run it | Each value ends near where it was, not somewhere else in its range |
| SC151 | Randomize | Drift of nothing | Set Drift to 0% and run it | Nothing changes |
| SC152 | Randomize | Drift respects the ends | Drift a value that already sits at the top of its range | It stays inside the range; nothing wraps around or is refused |
| SC153 | Randomize | Values stay legal | Randomize a parameter with gaps in its range, in either mode, several times | Every value is one the device's own encoder would produce |
| SC154 | Randomize | Several scenes at once | Press "Selected Scenes", pick 1, 3 and 5, and run it | All three are rerolled, and the badge names how many values across how many scenes |
| SC155 | Randomize | A scene holding nothing | Add an empty scene to the selection and run it | It is left alone and is not counted in the badge |
| SC156 | Randomize | All scenes | Press "Selected Scenes", then All under the grid | Every scene is picked, and the parameter list grows to everything any scene of the Part holds |
| SC157 | Randomize | A whole page off | Untick a page heading and run it | None of that page's values change; the others do |
| SC158 | Randomize | One parameter off | Untick a single parameter and run it | That one keeps its value; the rest are rerolled |
| SC158b | Randomize | In and out are told apart quietly | Look at a list with one parameter unticked | The ones in are plain filled chips; the one out is hollow and dimmed. The list is not a block of orange when everything is in |
| SC158c | Randomize | The list lines up | Read down the parameter list | One left edge runs down the list: every page's tick and every chip box sit on it. Only the page name is indented, past its tick |
| SC159 | Randomize | Part of a page | Untick one parameter of a page | The page heading shows it is partly on, and ticking the heading brings the whole page back |
| SC160 | Randomize | Nothing to run | Untick every parameter, or press None under the scene grid | "Randomize" in the modal is refused, and says why |
| SC161 | Randomize | It closes when it has run | Run it | The modal closes and the badge names what changed |
| SC161b | Randomize | The footer reads like the others | Look at the bottom of the modal | A bordered footer with two full-width buttons: Cancel plain, Randomize the orange primary, as on Create Project |
| SC162 | Randomize | Leaving without running | Press Escape, click the backdrop, press the header's close button, or press Cancel | The modal closes and nothing was written |
| SC163 | Randomize | Which parameters are held does not change | Run it in any configuration | A scene holds exactly the parameters it held before; only values moved |
| SC164 | Randomize | The device agrees | Randomize with bounds, save, then open the project on the device | The scenes read back the values the app showed |
| SC165 | Scope | Audio tracks only | Open the Scenes page on a Part with MIDI tracks in use | Only T1-T8 are listed. The device stores scene data for the 8 audio tracks only, so there is nothing to show or edit for M1-M8 |
| SC166 | Scope | Randomize does not reach MIDI | Open the Randomize modal with every scene and parameter selected | No MIDI track appears in the parameter list, and running it leaves every MIDI track's parameters as they were |
| SC167 | Scope | Copy Scenes does not reach MIDI | Copy scenes between Parts | The destination Part's MIDI tracks are unchanged |
| SC168 | Saving | See diffs lists scene edits | Change a scene lock, press See diffs in the Scenes header | The lock is listed with its scene, track and page, saved against current |
| SC169 | Saving | Scene values marked | On a saved Part, change a scene lock and a crossfader end in Edit mode | Both are marked as changed in the Scene, Matrix and Compare views, the lock with its saved value on hover; the other end is not marked |
| SC170 | Saving | A lock taken out | On a saved Part, take a lock out of a scene, turn on Show all params | Its empty cell is marked in the Scene and Matrix views, hovering it names the saved value, and See diffs lists it with - as the current value |
| SC171 | Saving | Tab menu and D here too | In Edit mode on the Scenes tab, right-click a Part tab, then press D | The menu offers Reload, Save and See diffs for that Part; D opens the diffs of the Part on screen |
| SC172 | Saving | Right-click a scene cell | In Edit mode on a saved Part, right-click a scene lock that differs from the saved copy | Reload value from Part (showing the saved value) and Pin value are offered, as on a Parts field; Escape closes the menu |
| SC173 | Saving | Reload a saved scene lock | Choose Reload value from Part on a changed lock, then on a lock the edits added, then on an empty cell whose lock the edits removed | The first returns to its saved value, the added lock is removed, the removed lock comes back; each no longer differs in See diffs |
| SC174 | Saving | Pin a scene value | Choose Pin value on a changed scene lock, press Reload | The cell shows a small pin in the Scene, Matrix and Compare views; Reload keeps its value and the Reload tooltip names 1 pinned value |
| SC175 | Saving | Menu on a matching cell | Right-click a scene lock that matches the saved copy | Reload value from Part and Pin value are disabled |
| SC176 | Saving | Pinned scene value goes with Save | Pin a changed scene value, then Save the Part | The pin is gone |
| SC177 | Saving | Pinning is not an Undo step | Pin a scene value, then hover Undo | Undo still names the last scene edit, not the pin |
| SC178 | Saving | No menu in View mode | In View mode, right-click a scene value | No menu opens and no pin shows |
