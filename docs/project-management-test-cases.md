# Project Management - Manual QA Test Cases

## Test Cases

| # | Operation | Test | Steps | Pass Criteria |
|---|-----------|------|-------|---------------|
| **Context Menu** | | | | |
| PM1 | Context Menu | Right-click project card | Right-click on any project card | Context menu appears with: Copy, Rename, Open in File Manager, Copy path to clipboard, Delete |
| PM2 | Context Menu | Right-click set header | Right-click on a Set header area | Context menu appears with: Copy Set, Rename Set, New Project, Open in File Manager, Copy path to clipboard, Delete Set |
| PM3 | Context Menu | Right-click set area | Right-click on the Set card background (not on a project card) | Context menu appears with: Copy Set, Rename Set, New Project, Open in File Manager, Copy path to clipboard, Delete Set |
| PM4 | Context Menu | Right-click grid background | Right-click on the projects-grid background (between cards) | Context menu appears with: Copy Set, Rename Set, New Project, Open in File Manager, Copy path to clipboard, Delete Set |
| PM176 | Context Menu | Right-click "New project" card | Right-click on the "New Project" card inside a set | Set context menu appears (Copy Set, Rename Set, New Project, ...), same as right-clicking the set background |
| PM5 | Context Menu | Paste project appears after copy | Copy a project, then right-click set header | "Paste Project" option appears alongside other Set actions |
| PM6 | Context Menu | No paste on project card | Copy a project, then right-click another project card | No "Paste Project" option in the menu |
| PM7 | Context Menu | Right-click location header | Right-click on a location header | Context menu appears with: New Set, Open in File Manager |
| PM8 | Context Menu | Paste set appears after copy | Copy a Set, then right-click location header | "Paste Set" option appears alongside "New Set" |
| PM9 | Context Menu | Escape closes menu | Open context menu, press Escape | Menu disappears |
| PM10 | Context Menu | Click outside closes menu | Open context menu, click elsewhere | Menu disappears |
| PM11 | Context Menu | No native browser menu | Right-click anywhere on the home page | Native Tauri WebView context menu (Back/Forward/Reload) never appears |
| **Create Project** | | | | |
| PM12 | Create | Via + card | Click the "+" New Project card in a Set | Create Project modal opens with empty input, focus on text field |
| PM13 | Create | Via context menu | Right-click Set header → New Project | Create Project modal opens |
| PM14 | Create | Valid name | Type "MYPROJECT" and click Create | Project card appears in the Set grid |
| PM15 | Create | Max 32 chars | Type 35 characters | Only first 32 characters accepted; counter shows "32 / 32" in white |
| PM16 | Create | Invalid char silently filtered | Type "TEST€NAME" | Input shows "TESTNAME" (€ silently removed), field shakes briefly |
| PM17 | Create | FS-forbidden char filtered | Type "A/B" | Input shows "AB" (/ silently removed), field shakes |
| PM18 | Create | Duplicate name error | Type a name that already exists in the Set | Error message "already exists" shown, Create button disabled |
| PM19 | Create | Empty name disabled | Open modal without typing | Create button is disabled |
| PM20 | Create | Enter submits | Type valid name, press Enter | Project is created (same as clicking Create) |
| PM21 | Create | Escape cancels | Open modal, press Escape | Modal closes, no project created |
| PM22 | Create | Charset info icon | Hover the ⓘ icon inside the name field | Tooltip displays full list of allowed characters |
| PM23 | Create | Files created on disk | Create project, then open in file manager | Folder contains project.work, bank01.work through bank16.work, arr01.work through arr08.work, and markers.work |
| PM23b | Create | Signed TRIGQUANTIZATION | Create a project, open its project.work | Every TRIGQUANTIZATION value is `-1` (the signed DIRECT form the hardware writes), never `255` |
| **Copy Project** | | | | |
| PM24 | Copy | Via context menu | Right-click project → Copy | Green-bordered toast appears briefly: "Copied 'PROJECT_NAME'" |
| PM25 | Copy | Via Ctrl+C | Focus a project card, press Ctrl+C | Same green toast confirmation appears |
| PM26 | Copy | Toast disappears | Copy a project | Toast fades out automatically after ~1.5 seconds |
| PM27 | Copy | Paste same set | Copy project, right-click same Set area → Paste Project | Progress modal appears; copy appears with "_2" suffix after completion |
| PM28 | Copy | Paste different set | Copy project in SetA, right-click SetB area → Paste Project | Progress modal appears; copy appears in SetB with original name |
| PM29 | Copy | Paste duplicate name | Copy "PROJ_A" to a Set that already has "PROJ_A" | Pasted project gets "_2" suffix; "_3" if "_2" also exists |
| PM30 | Copy | Paste via Ctrl+V | Copy with Ctrl+C, focus a card in another Set, press Ctrl+V | Project is pasted into that Set |
| PM31 | Copy | Name truncation | Copy a project with a long name to a Set where it already exists | Suffix "_2" applied; name truncated to fit 32-char limit |
| PM32 | Copy | Progress modal shows progress and size | Paste a project with many samples | Progress bar advances from 0% to 100%; size shown (e.g. "52 MB / 523 MB"); label shows current operation |
| PM33 | Copy | Cancel copy | Click Cancel during copy progress | Copy operation stops, partial files cleaned up, modal closes |
| **Rename Project** | | | | |
| PM34 | Rename | Via context menu | Right-click project → Rename | Rename modal opens with current name pre-filled and selected |
| PM35 | Rename | Via F2 | Focus project card, press F2 | Rename modal opens |
| PM36 | Rename | Valid rename | Change name to "NEWNAME", click Rename | Card updates to show new name |
| PM37 | Rename | Unchanged name disabled | Open rename modal without changing the name | Rename button is disabled, "Name is unchanged" shown |
| PM38 | Rename | Invalid char filtered | Type invalid character in rename field | Character silently rejected, field shakes |
| PM39 | Rename | Max length enforced | Try to type beyond 32 characters | Input capped at 32; counter shows "32 / 32" in white |
| PM40 | Rename | Enter submits | Type valid new name, press Enter | Project is renamed |
| PM41 | Rename | Escape cancels | Press Escape in rename modal | Modal closes, name unchanged |
| PM42 | Rename | Charset info icon | Hover ⓘ icon in rename field | Same charset tooltip as in Create modal |
| **Move Project** | | | | |
| PM43 | Move | Drag to another set | Drag a project card to a different Set's drop zone | Progress modal appears; project moves to the target Set, disappears from source |
| PM44 | Move | Same-set drag ignored | Drag a project card within the same Set | Nothing happens (no error, no move) |
| PM45 | Move | Cross-disk move safety | Move project between Sets on different disks | Progress bar shows copy advancement; source removed only after verification |
| PM45b | Move | Drag overlay follows cursor | Drag a project card | Compact card-sized overlay follows cursor closely |
| PM45c | Move | Cancel move in progress | Click Cancel during a cross-disk project move | Operation stops, "Cancelling..." shown on button, partial copy cleaned up |
| **Move Set** | | | | |
| PM45d | Move | Drag set to another location | Drag a Set header to a different Location | Progress modal appears; Set moves to the target Location |
| PM45e | Move | Same-location drag ignored | Drag a Set header within the same Location | Nothing happens |
| PM45f | Move | Sets not highlighted during set drag | Drag a Set header over other Sets | Other Sets do NOT highlight as drop targets; only Locations highlight |
| PM45g | Move | Location highlights on set hover | Drag a Set header over a Location (including over its child Sets) | Location card highlights with orange border |
| PM45h | Move | Cross-disk set move | Move Set between Locations on different disks | Progress bar shows advancement; source removed after verification |
| PM45i | Move | Drag overlay for set | Drag a Set header | Same compact card-sized overlay as project drag |
| **Delete Project** | | | | |
| PM46 | Delete | Via context menu | Right-click project → Delete | Confirmation dialog appears with project name and Set name |
| PM47 | Delete | Via Delete key | Focus project card, press Delete | Same confirmation dialog appears |
| PM48 | Delete | Confirm delete | Click Delete in confirmation dialog | Project card disappears, folder removed from disk |
| PM49 | Delete | Cancel delete | Click Cancel in confirmation dialog | Dialog closes, project remains |
| PM50 | Delete | Cancel is default focus | Open delete confirmation | Cancel button has focus; pressing Enter does NOT delete |
| PM51 | Delete | Enter on Delete button | Tab to Delete button, press Enter | Project is deleted |
| PM52 | Delete | Escape cancels | Press Escape on confirmation dialog | Dialog closes, project remains |
| **Set Operations** | | | | |
| PM53 | Create Set | Via location context menu | Right-click location header → New Set | Create Set modal opens with empty input |
| PM54 | Create Set | Via + button | Click the "+" button in a location header | Create Set modal opens with empty input |
| PM55 | Create Set | Valid name | Type "MYSET" and click Create | Set card appears in the location with empty project grid |
| PM56 | Create Set | AUDIO folder created | Create Set, open in file manager | Set folder contains an AUDIO subfolder |
| PM57 | Create Set | Duplicate name error | Type a Set name that already exists in the location | Error message shown, Create button disabled |
| PM58 | Create Set | Naming rules apply | Type invalid characters or exceed 32 chars | Same filtering and shake behavior as project create |
| PM59 | Copy Set | Via context menu | Right-click Set header → Copy Set | Toast appears: "Copied set 'SET_NAME'" |
| PM60 | Copy Set | Paste via location menu | Copy Set, right-click location header → Paste Set | Progress modal appears; Set copy with all projects appears after completion |
| PM61 | Copy Set | Duplicate name suffix | Paste Set in same location | Pasted Set gets "_2" suffix |
| PM62 | Copy Set | Progress and cancel | Paste a Set with many projects/samples | Progress bar shows advancement with size info; Cancel stops operation and cleans up |
| PM63 | Rename Set | Via context menu | Right-click Set header → Rename Set | Rename modal opens with current Set name |
| PM64 | Rename Set | Valid rename | Change name to "NEWSET", click Rename | Set header updates to show new name |
| PM65 | Rename Set | Naming rules apply | Type invalid characters or exceed 32 chars | Same filtering and limits as project rename |
| PM66 | Delete Set | Via context menu | Right-click Set header → Delete Set | Confirmation dialog appears mentioning the Set name |
| PM67 | Delete Set | Confirm delete | Click Delete in confirmation dialog | Set card disappears, all projects and folder removed |
| PM68 | Delete Set | Cancel delete | Click Cancel in confirmation dialog | Dialog closes, Set remains |
| **Keyboard Navigation** | | | | |
| PM69 | Navigation | Tab navigates cards | Press Tab repeatedly on the projects page | Focus moves between project cards with visible orange border |
| PM70 | Navigation | Shift+Tab reverse | Press Shift+Tab | Focus moves backward through cards |
| PM71 | Navigation | Arrow keys within grid | Focus a card, press arrow keys | Focus moves to adjacent card in the expected direction |
| PM72 | Navigation | Enter opens project | Focus a project card, press Enter | Navigates to the project detail page |
| PM73 | Navigation | Focus style visible | Tab to a project card | Orange border and subtle lift effect visible on focused card |
| **Open in File Manager** | | | | |
| PM74 | File Manager | Via context menu on project | Right-click project → Open in File Manager | System file manager opens showing the project folder |
| PM75 | File Manager | Via context menu on set | Right-click Set header → Open in File Manager | System file manager opens showing the Set folder |
| PM76 | File Manager | Via context menu on location | Right-click location header → Open in File Manager | System file manager opens showing the location folder |
| **Loading States** | | | | |
| PM77 | Loading | Delete spinner | Delete a project on a slow disk | "Deleting..." spinner shown, both buttons disabled until complete |
| PM78 | Loading | Delete double-click prevented | Click Delete twice quickly in confirmation dialog | Only one delete operation runs; second click is ignored |
| PM79 | Loading | Create spinner | Create a project on a slow disk | "Creating..." spinner shown, input and buttons disabled until complete |
| PM80 | Loading | Rename spinner | Rename a project on a slow disk | "Renaming..." spinner shown, input and buttons disabled until complete |
| PM81 | Loading | Overlay click blocked during operation | While any modal shows a spinner, click the overlay background | Modal stays open (click is ignored) |
| **Copy Progress Size** | | | | |
| PM82 | Copy | Size displayed in progress modal | Paste a project with sample files | Progress modal shows copied/total size (e.g. "52 MB / 523 MB") on the left, percentage on the right |
| PM83 | Copy Set | Size displayed in progress modal | Paste a Set with multiple projects | Progress modal shows copied/total size alongside percentage |
| **Set Detection** | | | | |
| PM84 | Discovery | Empty set detected on scan | Create a folder with only an AUDIO/ subfolder, scan that directory | Empty Set appears in the location with 0 projects |
| PM85 | Discovery | Empty set persists after rescan | Create an empty Set via the app, click Refresh | Empty Set still appears after rescan |
| **Flex RAM Display** | | | | |
| PM86 | Flex RAM | FREE MEM shown on Flex tab | Open a project with Flex samples loaded, go to Flex tab | "FREE MEM: XX.X MB" badge shown in toolbar, value accounts for loaded samples |
| PM87 | Flex RAM | FREE MEM matches Octatrack | Compare FREE MEM value with Octatrack's Flex slot list menu | Same figure on both, whatever the memory settings and the number of samples |
| PM88 | Flex RAM | FREE MEM not shown on Static tab | Open a project, go to Static tab | No FREE MEM badge displayed |
| PM89 | Flex RAM | FREE MEM reflects recorder settings | Open projects with different recorder buffer settings | FREE MEM value differs according to reserved recorder count and length |
| PM90 | Flex RAM | Truncation display ≥10 MiB | Open a project where free RAM is ≥10 MiB | Value shown with 1 decimal place, truncated (floor), e.g. 72.04→72.0 |
| PM91 | Flex RAM | Truncation display <10 MiB | Open a project where free RAM is <10 MiB | Value shown with 2 decimal places, truncated (floor), e.g. 9.997→9.99 |
| PM92 | Flex RAM | Empty project shows 85.5 | Open a project with no flex samples and no reserved recorders | FREE MEM shows exactly 85.5 MB (total OT RAM) |
| PM93 | Flex RAM | 16-bit recorders reduce RAM | Open project with 8×16-bit recorders at 30s | FREE MEM shows 45.1 MB (formula: 8×30×44100×2×2 bytes reserved) |
| PM94 | Flex RAM | 24-bit recorders reduce RAM more | Open project with 8×24-bit recorders at 30s | FREE MEM shows 24.9 MB (formula: 8×30×44100×2×3 bytes reserved) |
| PM163 | Flex RAM | Many small samples | Load the 128 Flex slots with very short samples, 8 recorders of 16 s in 16-bit | FREE MEM shows 63.2 MB, as the Octatrack does |
| PM164 | Flex RAM | Two long recorders | No Flex sample, 2 recorders of 100 s in 16-bit, then 5 recorders of 30 s in 24-bit | 51.9 MB, then 47.7 MB, as the Octatrack does |
| **Memory Settings (Edit Mode)** | | | | |
| PM95 | Memory Edit | Settings editable in Edit mode | Toggle Edit mode on Overview tab | Memory fields (Flex Format, Dynamic Recorders, Recorder Format, Reserve Recordings, Reserve Length) become editable dropdowns/inputs |
| PM96 | Memory Edit | Settings read-only in View mode | Toggle Edit mode off on Overview tab | Memory fields revert to read-only labels |
| PM97 | Memory Edit | Changing recorder count updates FREE MEM | In Edit mode, change Reserve Recordings from "None" to "R1-R8" | FREE MEM badge on Flex tab updates to reflect new recorder allocation |
| PM98 | Memory Edit | Reserve Length disabled when None | Set Reserve Recordings to "None" in Edit mode | Reserve Length input is disabled/greyed out |
| PM99 | Memory Edit | Reserve Length clamped to max | Set Reserve Recordings to "R1-R8" with 16-bit recorder format | Reserve Length max is clamped to 63, as on the device |
| PM171 | Memory Edit | Longest Reserve Length, 24-bit recorders | Set the recorder format to 24-bit and try the highest Reserve Length for R1, R1-R2, ... R1-R8 | It stops at 339, 169, 113, 84, 67, 56, 48 and 42 seconds, as on the device |
| PM175 | Memory Edit | Reserve Length follows the recorder format | Set Reserve Recordings to "R1-R8", Reserve Length to 60 in 16-bit, then switch Recorder Format to 24-bit | Reserve Length drops to 42 |
| PM100 | Memory Edit | Changes saved with debounce | Change a memory setting in Edit mode | "Writing..." status appears briefly, then "Saved" — changes persist after page reload |
| PM101 | Memory Edit | Reserve Length empty when zero | Enter Edit mode with Reserve Length = 0 | Field shows empty (placeholder "0"), not the character "0"; typing "10" shows "10" (not "010") |
| PM102 | Memory Edit | Reserve Length rejects letters | Focus Reserve Length field, press letter keys (e.g. "e", "a") | No effect on field — letters are not accepted; "e" key propagates to toggle Edit mode off |
| PM103 | Memory Edit | Reserve Length only digits | Attempt to type "1e5" or "abc" in Reserve Length | Only digit characters accepted; non-digits silently rejected |
| PM104 | Memory Edit | "e" toggles edit mode from selects | Focus any Memory dropdown (Flex Format, Reserve Recordings, etc.), press "e" | Edit mode toggles off — "e" is not consumed by the select |
| PM105 | Memory Edit | Reserve Length "s" suffix in edit mode | Enter Edit mode, set Reserve Length to any value (e.g. 16) | "s" unit label displayed inside the field next to digits, at same position as in view mode |
| PM106 | Memory Edit | No vertical layout shift on toggle | Toggle Edit mode on and off on Overview tab | Reserve Length field does not shift vertically between edit and view modes |
| **Copy path to clipboard** | | | | |
| PM107 | Clipboard | Copy project path | Right-click a project → Copy path to clipboard | The project's absolute folder path is placed on the system clipboard |
| PM108 | Clipboard | Copy set path | Right-click a Set header → Copy path to clipboard | The Set's absolute folder path is placed on the system clipboard |
| **Pattern Detail / Overview** | | | | |
| PM109 | Pattern Detail | A trig without a sample lock plays the track's slot | Open a pattern, select a step that has a normal sample trig (Trigger) on a Flex or Static track | Step details show "Sample lock: TRK DEFAULT" |
| PM110 | Pattern Detail | Sample lock names its slot | Select a step with a sample lock | "Sample lock:" shows the number of the locked slot and its file name |
| PM111 | Overview | Tempo shows one decimal | Open the Overview tab | Tempo displays with one decimal place (e.g. "120.0 BPM", "143.5 BPM") |
| PM165 | Overview | Tempo with decimals | On the device set the project tempo to 120.7, save, open the Overview tab | Tempo shows 120.7 BPM, as on the device |
| PM166 | Overview | Program change channels | On the device set the channel program changes are sent on to 2 and the one they are received on to AUTO, save, open the Overview tab | PC TX reads Ch 2 and PC RX reads Auto |
| PM167 | Overview | Missing .work files | In a copy of a project saved on the device, delete `bank03.work` and `markers.work` and keep their `.strd`, then open it in the app | A Missing files badge shows in the header; clicking it lists Bank C and Sample slot markers |
| PM168 | Overview | Leave the missing files alone | In that window press Cancel, then open it again and press Escape | It closes, nothing is written, the badge stays |
| PM169 | Overview | Recover the missing files | In that window press Recover, then open the project on the Octatrack | The badge goes away, both `.work` files are back and no other file changed. The Octatrack opens the project with no FILE NOT FOUND, with the content of its last save |
| PM170 | Overview | Nothing to recover from | Delete both `bank03.work` and `bank03.strd` | No Missing files badge for that bank |
| PM172 | Overview | Names of the missing files | In a copy of a project saved on the device, delete `bank16.work` and `arr01.work` and keep their `.strd`, then open it in the app and click the Missing files badge | The window lists Bank P and Arrangement 1, each with its file name |
| PM173 | Overview | Missing file and unsupported bank | In a project with a bank the app cannot read, delete the `.work` of another bank and keep its `.strd`, then open the project. Press Recover, go back to the project list and open the project again | One badge at a time: Missing files first, then Unsupported banks once nothing is missing |
| PM174 | Overview | Recovery that fails | Make the project folder read-only, then press Recover | The header shows an error naming the file that could not be made, and the Missing files badge stays |
| PM112 | Overview | Soloed audio tracks listed | On the device, solo one or more audio tracks, save project, open Overview tab | Audio Mode section shows a "Soloed" row listing the soloed tracks as badges (like Muted and Cued); "—" when none |
| PM113 | Overview | Soloed MIDI tracks listed | Solo one or more MIDI tracks on the device, save, open Overview tab | MIDI Mode section shows a "Soloed" row with the soloed MIDI track badges; "—" when none |
| PM114 | Overview | Mute and solo shown independently | On the device, mute a track AND solo the same track, save, open Overview tab | The track appears in both the Muted and Soloed rows (independent masks in project.work, not mutually exclusive) |
| **Home Page Scroll Position** | | | | |
| PM115 | Navigation | Scroll survives a project round trip | On the home page, scroll down far enough that the top of the grid is off-screen, open any project, then click "Back" | The home page reopens scrolled to the same position (not jumped back to the top) |
| PM116 | Navigation | Scroll survives an Audio Pool round trip | Scroll down on the home page, click a Set's Audio Pool card, then click "Back" on the Audio Pool page | The home page reopens at the same scroll position |
| PM-BK1 | Project list | Backups are not listed as projects | Use a folder containing projects that have a `backups/` directory created by the app (Fix Missing Samples, Copy Bank, Purge, ...) | The "Individual Projects" section lists only the real projects. No `<timestamp>_<operation>` backup restore point appears, even though each contains a `project.work` |
| PM-BK2 | Project list | Individual Projects groups ordered by size | Scan a location holding several directories that each contain multiple projects | Groups are listed biggest first (project count descending), not in path order. Groups with the same count fall back to the displayed directory name |
| PM117 | Bookmarks | Bookmark a project from the context menu | Right-click any project card and choose "Bookmark" | A "Bookmarked Projects" section appears above the scan results with a card for that project. The card names the Set it belongs to |
| PM118 | Bookmarks | Unbookmark from either card | Right-click the bookmarked card (or the project's card in its Set) and choose "Unbookmark" | The bookmark is removed; when it was the only one, the whole section disappears |
| PM119 | Bookmarks | Menu item reflects current state | Right-click a project that is bookmarked, then one that is not | The bookmarked one offers "Unbookmark", the other "Bookmark". Never both |
| PM120 | Bookmarks | Bookmarks survive a relaunch, before any scan | Bookmark a project, quit and reopen the app | The Bookmarked Projects section is on screen at startup, without pressing Scan |
| PM121 | Bookmarks | Opening from a bookmark | Click a bookmarked card | The project opens, exactly as clicking its card inside its Set would |
| PM122 | Bookmarks | Search filters bookmarks too | Bookmark two projects with different names, then type one of the names in the search box | Only the matching bookmark stays in the section, alongside the filtered scan results |
| PM136 | Bookmarks | Show original project | Right-click a bookmarked card and choose "Show original project" | The page scrolls to that project's own card where it sits in its Set, and the card flashes for a moment so it can be followed |
| PM137 | Bookmarks | It opens whatever the project is closed inside | Collapse the Set the project lives in, then use "Show original project" on its bookmark | The Location and the Set are expanded first, then the card is scrolled to and flashed |
| PM138 | Bookmarks | Only bookmarks offer it | Right-click the project's own card in its Set | There is no "Show original project" entry - the card is already where the project lives |
| PM139 | Bookmarks | A standalone project too | Bookmark a project outside any scanned Location, then use "Show original project" | The Individual Projects section is expanded and the card is scrolled to and flashed |
| PM140 | Bookmarks | Nothing to show before a scan | Relaunch the app and, without scanning, use "Show original project" on a bookmark | A blue tip says to scan first; nothing scrolls, and the page is left as it was |
| PM141 | Bookmarks | Nothing to show outside the scan | Scan one location, then use "Show original project" on a bookmark that lives somewhere else | A blue tip says the project sits outside the locations scanned |
| PM123 | Bookmarks | Renamed project keeps its bookmark | Bookmark a project, rename it, rescan | The bookmark stays and shows the new name - no need to re-bookmark |
| PM124 | Bookmarks | Bookmark whose project is gone is discarded | Bookmark a project, then move or delete its directory outside the app, and relaunch | The bookmark is dropped automatically - no card that opens nothing. A bookmark whose project is still on disk is untouched |
| PM125 | Bookmarks | Sets and locations cannot be bookmarked | Right-click a Set header, a location header, and the Individual Projects group | None of them offers Bookmark or Unbookmark - it is a project-level action |
| PM126 | Bookmarks | Corrupt stored bookmarks are survivable | With the app closed, put invalid JSON in the `otm.project-bookmarks` local-storage key, then launch | The home page loads normally with no bookmarks, instead of failing to render |
| PM127 | Bookmarks | Rename carries the bookmark | Bookmark a project, then rename it (from either its own card or the bookmarked one) | The bookmarked card shows the new name, and after relaunch the bookmark is still there - it points at the renamed directory, not the old one |
| PM128 | Bookmarks | Delete removes the bookmark | Bookmark a project, then delete it | The bookmark disappears with it, in the same action - no stale card left behind |
| PM129 | Bookmarks | Moving to another Set carries the bookmark | Bookmark a project, then drag it onto a different Set | The bookmarked card names the new Set, and reopens the project at its new path after relaunch |
| PM130 | Bookmarks | Renaming a Set carries its bookmarks | Bookmark two projects of one Set, then rename that Set | Both bookmarks name the renamed Set and open correctly. Bookmarks of other Sets are untouched |
| PM131 | Bookmarks | Deleting a Set removes its bookmarks | Bookmark a project, then delete the Set holding it | That bookmark is removed; bookmarks in other Sets remain |
| PM132 | Bookmarks | A Set whose name is a prefix of another | Bookmark a project in "SET1" and one in "SET10", then delete "SET1" | Only the SET1 bookmark goes - SET10's is not caught by the shared prefix |
| PM133 | Bookmarks | An unreadable drive does not lose bookmarks | Bookmark a project, then make the existence check fail (for example a drive that errors rather than reporting absence) | The bookmark is kept - an error is not proof the project is gone |
| PM160 | Bookmarks | Collapse and expand the section | Bookmark a project, click the Bookmarked Projects header, then click it again | The first click hides the bookmarked cards, the second shows them again. The header's bookmark icon is outlined while collapsed and filled while open, and the header has no arrow |
| PM161 | Bookmarks | Collapsed stays collapsed | Collapse the section, open a project, go back to the projects list, then reload the window | The section is still collapsed each time |
| PM162 | Bookmarks | A search opens it for the time of the search | Collapse the section, type a bookmarked project's name in the search box, then clear the box | While searching, the section is open and shows the matching bookmark; once the box is cleared it is collapsed again |

| PM134 | Project opening | A sample filename containing "=" does not truncate the project | Open a project whose Audio Pool holds a file with "=" in its name (for example `bass=sub.wav`), assigned to a slot | The project opens, its name and metadata read correctly, and the slot shows the full filename - nothing is cut at the "=" |
| PM135 | Project opening | A project whose settings block is incomplete still opens | Open a project saved by an older OS whose [SETTINGS] block is missing keys | The project opens with defaults for the absent keys instead of refusing to load |
| PM142 | Rename | The list follows the rename | Rename a project, then open it | It opens: the entry points at where the project now is, not where it was |
| PM143 | Rename | A project outside a Set | Rename a project that is not inside a Set, then open it | It opens; renaming does not depend on the parent being a Set |
| PM144 | Rename | A name the device allows | Rename a project to end in "=", then open it | It opens, and the name reads as typed |
| PM145 | Rename | The bookmark follows too | Bookmark a project, rename it, then open the bookmark | It opens at the new location |
| PM146 | Window | Opens sized for the display | On Linux with a desktop text scaling above 100% (for example Xft.dpi 144 on a 4K monitor), start the app | The window opens large enough that the home page and a project page show no horizontal scrollbar (1950x1245 on a 4K monitor at Xft.dpi 144) |
| PM147 | Window | Plain displays keep the usual size | Start the app on a 1080p monitor at 100% scaling | The window opens at 1300x830, as before |
| PM148 | Window | Never larger than the screen | Start the app where the scaled size would not fit (for example 1080p at Xft.dpi 144) | The window opens at most 90% of the usable screen in each direction, fully on screen |
| PM149 | Window | Zoom in and out | Press Ctrl and + several times, then Ctrl and - | The whole interface grows, then shrinks, a step at a time (110%, 125%, 150%...); a badge shows each level for a moment |
| PM150 | Window | Zoom limits | Keep pressing Ctrl and + past 200%, then Ctrl and - past 50% | The zoom stops at 200% and at 50% |
| PM151 | Window | Back to 100% | After zooming, press Ctrl and 0 (on AZERTY, the 0/à key) | The interface returns to 100% |
| PM152 | Window | Zoom is kept | Zoom to 125%, close the app and start it again | It opens at 125%, in a window large enough for the layout at that zoom |
| PM153 | Window | Typing is not zooming | Type -, = and 0 in a search box or name field | The characters are typed; nothing zooms |
| PM154 | Shortcuts | Header icon | Look at the top right of the home page, a project page and the Audio Pool page | Each has an accessibility icon (a figure with open arms) next to the version; hovering it says Shortcuts & zoom |
| PM155 | Shortcuts | Shortcuts of the page on screen | Open the window from the home page, then from a project's Parts, Flex and Tools tabs, then from the Audio Pool page | Each lists its own shortcuts first (Projects list; Parts; Sample slots and Sample preview; Tools; Audio Pool), then Project on project tabs, then Everywhere |
| PM156 | Shortcuts | ? opens and closes it | Press ? with nothing focused, then ? again; click a Parts or Scenes value and press ?; then type ? in a search box | The window opens and closes, also with a value field focused (the value is not changed); typed in a search box, ? is just typed |
| PM157 | Shortcuts | Zoom from the window | Open the window; press - and +; scroll the wheel and drag over the value; press the reset button | The interface zooms a step at a time and the value follows; the wheel and a drag over the value change nothing; reset returns to 100% and is disabled at 100%; a zoom made with Ctrl + while it is open shows in it too |
| PM158 | Shortcuts | Closing | Press Escape, or click the cross, or click outside the window | It closes and the page stays as it was (Escape does not leave the project) |
| PM159 | Header | Mode toggle moves nothing | On a project page, note where the tabs (OVERVIEW...), the buttons and the version sit, then switch between View and Edit mode, also with the window made narrow | Nothing moves; in View mode the Undo and Redo place stays empty; the version stays fully visible in both modes |
