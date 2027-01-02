---
title: Side panel
summary: Changes, files, terminals and a browser beside the chat.
description: See what Kemchyk changed, open files and pictures, run a shell and browse with tabs and your own sign-ins, all beside the chat of the desktop app.
tags: desktop, side panel, changes, files, pictures, video, terminal, browser, tabs, cookies
---

<kbd>Ctrl+J</kbd> opens and closes the panel on the right of the desktop app.

Every project has a panel of its own: its tab, the file you look at and the pages
of its browser are there when you come back to the project.

## Changes

With Git you choose what to compare with: the last commit, or what Kemchyk
changed in the open chat. Without Git you see the second one. It lists the files
Kemchyk edited and those that a command wrote and named. Files that a command
changed without naming them are not there.

## Files

Open folders one by one, or type to search from the folder you are in. With the
whole computer open, choose a drive above the list. A search takes a few seconds
at most, so start it from a folder close to the file.

Click a path in the chat and the file opens here, at the line that was named.
Pictures, videos and sound open too, and a click shows a picture in its real
size. A folder opens in your file manager.

The chat itself shows the pictures and videos that Kemchyk makes or names. Those
of this computer are read from the disk as they are. A picture from the web waits
for a click, since loading it tells its site that you read the answer. To load
them at once, change **Pictures from the web** in Settings.

## Terminal

A shell opens as soon as you look at the tab, and <kbd>+</kbd> adds another.
Kemchyk does not see what you type in yours. The terminals that Kemchyk runs are
listed beside them, and you can take over their keyboard.

## Browser

Tabs come back the next time you start Kremo, and load when you look at them.

To be signed in here as well, choose **Import cookies** in the menu of the
browser, then the sites you want. Nothing is chosen for you, and Kemchyk never
sees cookies.

- **Firefox, Zen, LibreWolf, Waterfox, Floorp:** Kremo reads the profile you
  pick.
- **Chrome, Edge, Brave, Opera:** they lock their cookies so that no other
  program can read them, and Kremo does not get around it. Export them there with
  an extension as `cookies.txt` or JSON, and choose **From a file**. Delete the
  file afterwards, as it opens your accounts.

**Delete all cookies** signs you out of every site in this browser. Your own
browsers are not touched.
