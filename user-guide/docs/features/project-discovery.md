---
sidebar_position: 1
sidebar_label: Discover Projects
---

# Discover Projects

The Home page is your starting point for browsing and organizing your Octatrack work.

![Project discovery — Home page](/img/screenshots/project-discovery.png)

## Finding Your Projects

When you open Octatrack Manager, the first step is to locate your projects. You can do this in two ways:

### 1. Automatic Scanning
Click Scan for Projects to search your system. The app searches:

- Drives: every mounted drive except the system one, so CF cards in a reader, USB sticks and external disks. System mount points (`/`, `/home`, `/boot`, `/usr`, `/var`, `/System`, `/Library`...) and, on Windows, the system drive (usually `C:`) are skipped
- Home folders: `Documents`, `Music`, `Desktop` and `Downloads` in your home folder
- Octatrack folders: a folder named `octatrack`, `Octatrack` or `OCTATRACK` directly in your home folder

Each of these is searched up to three folder levels down: see [How Sets and Projects Are Recognized](#how-sets-and-projects-are-recognized).

### 2. Manual Browsing
If your projects are stored somewhere else (e.g. a backup folder or a cloud-synced folder):
1. Click Browse...
2. Select the folder you want to scan
3. The app searches that folder up to three levels down and adds the Sets and projects it finds to the list. A location already in the list is kept as it is

### Refreshing the Results
If you insert a CF card or move files while the app is open, click Scan for Projects again: a new scan replaces the list.

The Refresh (↻) button in the header clears the list, along with the sample usage the app had cached for each Audio Pool, but does not scan again by itself. Use it before Browse..., which adds to the list rather than replacing it. Bookmarked projects stay.

---

## Navigating the Results

Results come in two sections: Locations, holding your Sets and their projects, and Individual Projects, for projects that are not part of a Set.

### How Sets and Projects Are Recognized

The scan goes by folder and file names only: it never opens a project file.

- Set: a folder holding a subfolder named exactly `AUDIO`, in capitals. `Audio` or `audio` does not count, even on macOS and Windows where the file system ignores case. A Set with no project yet (e.g. freshly created) is still listed
- Project in a Set: a folder directly inside the Set, other than `AUDIO`, holding at least one `.work` file. A project inside a subfolder of the Set is not listed
- Individual project: a folder holding at least one `.work` file that is not inside a Set
- Location: the folder holding one or more Sets. Sets that share a parent folder are listed together under it, named after that folder. On a CF card whose Sets sit at the top level, the location is the card itself
- Scan depth: a Set or project folder is found up to three levels below the folder searched, e.g. `Documents/Octatrack/2024/MY SET`. For anything deeper, use Browse... on a folder closer to it
- Skipped folders: a folder named `backups` is never searched, as that is where the app keeps the restore points it saves before changing a project. Give your own backup folders another name (e.g. `OT Backups`)

### Set Locations
Each location card shows the folder name and path, the device type and how many Sets it holds:
- Device type: CF Card for anything found on a scanned drive (CF card, USB stick, external disk), Local Copy for anything found in your home folders or through Browse...
- Each Set under a location (its ▼/▶ arrow collapses or expands the list) shows:
  - ✓ Audio Pool when its `AUDIO` folder holds at least one `.wav`, `.aif` or `.aiff` file, directly or in a subfolder one level down. ✗ Audio Pool when it holds none (deeper subfolders are not looked at for this marker)
  - How many projects it holds
- Expand a Set to see its Audio Pool card, which opens the [Audio Pool](./audio-pool.md), followed by its projects

### Individual Projects
Projects that are not inside a Set are listed in the Individual Projects section. Projects sharing a parent folder are grouped under that folder's name, biggest group first; a project alone in its folder goes under Other Locations.

These projects can be opened and edited like any other, but because they are not part of a Set they have no Audio Pool, so features related to Audio Pool management are not available.

---

## Opening a Project

To open a project and start working:
1. Locate the project name in the expanded list.
2. Click the project card.
3. You will be taken to the [Project Detail](./project-detail.md) page.

---

## Bookmarking Projects

Projects you keep coming back to can be pinned to the top of the page.

- Right-click a project card and choose **Bookmark**. A **Bookmarked Projects** section appears above the scan results, with a card per bookmark naming the Set it belongs to.
- Right-click a bookmarked card and choose **Unbookmark** to remove it.
- Click the **Bookmarked Projects** header to collapse or expand the section, as with Individual Projects.
- Bookmarks are remembered between launches, and the section is there before you scan - so a project is one click away on startup.
- A bookmarked card opens its project just like any other card, and the search box filters bookmarks alongside everything else.
- Operations follow the bookmark. Rename a bookmarked project, move it to another Set, or rename the Set around it, and the bookmark points at the new location with the new name. Delete the project - or the Set holding it - and its bookmark goes with it.
- A bookmark whose project is no longer on disk is discarded on the next launch. That covers projects moved or deleted outside the app, and means a bookmarked card always opens something.

---

## Project Status Indicators

Inside each project card, you will see two status markers:

| Marker | What it means |
|--------|----------------|
| ✓ Project | The main project file, `project.work`, is in the project folder |
| ✓ Banks | The first bank file, `bank01.work`, is in the project folder |

A ✗ means that file is missing, which can happen when a project is partially copied or moved manually in your computer's file manager. The markers only check that the files are there: they do not open them.
