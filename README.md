# LocalVault

LocalVault is a browser-local file manager built with **Angular 21** and the official **Angular Material** component library.

## Features

- Add files using the file picker or drag and drop.
- Keep file data in IndexedDB in the current browser.
- Create folders and move files between folders and My files.
- Search, sort, and switch between grid and list views.
- Browse Recent, Starred, and Trash.
- Preview common image, PDF, text, audio, and video files.
- Download files, restore items from Trash, or permanently delete them.

## Run locally

Requires Node.js 22.12 or newer and npm.

```bash
npm install
npm start
```

Open the local URL printed by Angular CLI.

## GitHub Pages

The workflow in `.github/workflows/deploy.yml` builds the Angular production app and publishes `dist/angular-test/browser` to GitHub Pages whenever `main` is updated. It can also be started manually from the Actions tab.

## How local storage works

Files are saved in IndexedDB for the current browser profile on the current device. They are **not uploaded** to GitHub, a server, or a cloud account, and they do not automatically sync to other browsers or devices. Clearing this site's browser data, using private browsing, or browser storage eviction can remove stored files. Download important files to keep an independent copy.

Browser storage quotas are controlled by the browser and can vary by device and available disk space.
