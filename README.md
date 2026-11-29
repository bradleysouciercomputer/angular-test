# LocalVault

LocalVault is a minimal, browser-local file storage app with two interface choices:

- **Angular Material** — the original version, built with Angular and the official Angular Material components.
- **MUI** — a separate React version built with the official MUI Material UI components.

Choose your preferred interface from the [LocalVault home page](https://bradleysouciercomputer.github.io/angular-test/).

## Shared local files

Both versions use the same IndexedDB database on the same browser origin. Files added, edited, deleted, backed up, or restored in one interface are available in the other. The theme preference is shared too.

Files are kept in the current browser and device. They are not uploaded or synchronized. Clearing the site's browser data can remove them.

## Run locally

Install the dependencies:

```bash
npm install
```

Run the original Angular app:

```bash
npm start
```

Run the MUI app:

```bash
npm run start:mui
```

Build all three published pages:

```bash
npm run build
```

GitHub Pages deploys the style chooser, Angular app, and MUI app automatically from `main`.
