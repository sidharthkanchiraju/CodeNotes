# MDCodeNotes

> A focused desktop workspace for writing rich-text notes, browsing local files, and running code snippets.

[![Electron](https://img.shields.io/badge/Electron- desktop%20app-47848F?logo=electron&logoColor=white)](https://www.electronjs.org/)
[![React](https://img.shields.io/badge/React-18-61DAFB?logo=react&logoColor=20232A)](https://react.dev/)
[![Slate](https://img.shields.io/badge/Editor-Slate-2D2D2D)](https://docs.slatejs.org/)
[![Python](https://img.shields.io/badge/Runtime-Python%203-3776AB?logo=python&logoColor=white)](https://www.python.org/)

MDCodeNotes is an Electron and React desktop application designed for developers who want notes and small code experiments in one lightweight workspace. It combines a rich-text editor with a local file explorer, document management controls, and Python code execution.

## Screenshots

Add a screenshot or demo GIF to `docs/screenshot.png` and embed it here:

```markdown
![MDCodeNotes screenshot](./docs/screenshot.png)
```

## Features

- Rich-text editing powered by Slate
- Text formatting for bold, italic, and strikethrough content
- Heading levels and code blocks
- Local file explorer for browsing directories and opening files
- Create, save, and save-as document workflows
- Unsaved-change protection when creating a new document
- Run Python code blocks directly from the editor
- Automatic creation of a `Documents/MDCodeNotes` workspace folder
- Native desktop menus and Electron IPC integration

## Tech Stack

- [Electron](https://www.electronjs.org/) for the desktop application shell
- [React](https://react.dev/) for the user interface
- [Slate](https://docs.slatejs.org/) and [Slate React](https://docs.slatejs.org/libraries/slate-react) for the editor
- [Lucide React](https://lucide.dev/) for interface icons
- Create React App and `react-scripts` for development and production builds

## Project Structure

```text
MDCodeNotes/
└── my-app/
    ├── public/
    │   ├── electron.js       # Electron main process
    │   └── preload.js         # Secure renderer-to-main bridge
    ├── src/
    │   ├── App.js             # Main application layout and editor state
    │   ├── editorChanges.js   # Editor formatting and code execution logic
    │   ├── fileexplorer.js    # Local file explorer
    │   ├── toolbar.js         # Editor toolbar controls
    │   └── index.js           # React entry point
    └── package.json
```

## Requirements

- Node.js and npm
- Python 3, available as `python3` on your system, for running code blocks
- macOS, Windows, or Linux with Electron support

## Installation

Clone the repository and install the application dependencies:

```bash
git clone https://github.com/<your-username>/MDCodeNotes.git
cd MDCodeNotes/my-app
npm install
```

## Development

Run the React development server and Electron together:

```bash
npm run dev
```

The development setup starts the React app on `http://localhost:3000` and opens it in Electron.

You can also run the parts independently:

```bash
npm start
npm run electron
```

## Production Build

Create a production React build with:

```bash
npm run build
```

Packaging the application for distribution is not configured yet. Electron Builder, Electron Forge, or another packaging tool can be added as a future improvement.

## Usage

1. Launch the application with `npm run dev`.
2. Write and format notes in the editor.
3. Use the file explorer to browse local directories and open files.
4. Use the save controls to save a document or choose a new location with Save As.
5. Add a code block, write Python code, and select Run to execute it.

Code execution writes the current code block to `script.py` and runs it with `python3`. Only run code you trust.

## Configuration Notes

The initial file explorer location is currently configured in `src/App.js` and includes a local filesystem path. Before sharing or distributing the app, replace that path with a portable default, a user-selected folder, or an OS-specific application data directory.

The Electron main process creates a `Documents/MDCodeNotes` folder when the application starts. File access and code execution are handled through the preload bridge rather than exposing Node.js APIs directly to the renderer.

## Future Improvements

- Add cross-platform path handling and folder selection
- Add application packaging and release builds
- Support more programming languages and configurable runtimes
- Add Markdown import and export
- Add tabs, search, and document metadata
- Add automated tests for editor behavior and Electron IPC handlers

## License

No license has been specified yet. Add a license file before accepting outside contributions or publishing the project for reuse.
