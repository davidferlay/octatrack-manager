---
sidebar_position: 1
sidebar_label: Discover Projects
---

# Discover Projects

The Home page is your starting point for browsing and organizing your Octatrack work.

![Project discovery — Home page](/img/screenshots/project-discovery.png)

## Finding Your Projects

There are two ways to find your projects:

### 1. Automatic Scanning
Click Scan for Projects. The app looks in:

- Connected drives: CF cards, USB sticks and external disks
- Your `Documents`, `Music`, `Desktop` and `Downloads` folders
- An `Octatrack` folder in your home folder

It looks up to three folders deep in each of them.

### 2. Manual Browsing
If your projects are stored somewhere else (e.g. a backup or cloud-synced folder):
1. Click Browse...
2. Select the folder
3. The Sets and projects it holds are added to the list

### Refreshing the Results
Inserted a CF card or moved files while the app is open? Click Scan for Projects again.

The Refresh (↻) button only clears the list, which is handy before browsing to another folder.

---

## Navigating the Results

### How Sets and Projects Are Recognized
The app expects the same layout as on your Octatrack's CF card:

```
MY SET
├── AUDIO        the Set's Audio Pool
├── PROJECT 1
└── PROJECT 2
```

- A Set is a folder containing an `AUDIO` folder, written in capitals
- Its projects are the folders next to `AUDIO`
- Projects found outside any Set are listed as Individual Projects
- Sets found in the same folder are grouped under it: that folder is a location

Good to know:
- Folders named `backups` are skipped, as the app uses that name for its own restore points
- For a Set buried more than three folders deep, use Browse... on a folder closer to it

### Set Locations
Each location shows its name, its path, how many Sets it holds and where it was found: CF Card for a connected drive, Local Copy for your home folders and Browse...

Each Set shows how many projects it holds and whether its Audio Pool has samples (✓ Audio Pool) or not (✗ Audio Pool). Expand a Set to see its Audio Pool card, which opens the [Audio Pool](./audio-pool.md), followed by its projects.

![A location with its Local Copy and Sets badges, and an expanded Set with its Audio Pool and project count badges](/img/screenshots/discovery-location-set.png)

### Individual Projects
Projects found outside a Set are listed here, grouped by the folder they are in.

![Individual Projects, grouped by folder](/img/screenshots/discovery-individual-projects.png)

They can be opened and edited like any other, but because they are not part of a Set they have no Audio Pool, so features related to Audio Pool management are not available.

---

## Opening a Project

To open a project and start working:
1. Locate the project name in the expanded list.
2. Click the project card.
3. You will be taken to the [Project Detail](./project-detail.md) page.

---

## Bookmarking Projects

Projects you keep coming back to can be pinned to the top of the page.

![Bookmarked Projects section, each card naming its Set](/img/screenshots/discovery-bookmarks.png)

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
| ✓ Project | The project file (`project.work`) was found |
| ✓ Banks | The bank files (`bank01.work`...) were found |

A ✗ means the file is missing, which can happen when a project is partially copied or moved manually in your computer's file manager.
