const { app, BrowserWindow, ipcMain, Menu, dialog } = require('electron')
const path = require('path')
const { exec } = require('child_process')
const fs = require('fs').promises;
const os = require('os');

app.name = "MDCodeNotes";

let win;
let currentFilePath = null;
let saved = true; // Start as saved (empty document)

function createWindow() {
  const preloadPath = path.join(__dirname, 'preload.js')
  
  win = new BrowserWindow({
    width: 1200,
    height: 800,
    webPreferences: {
      preload: preloadPath,
      contextIsolation: true,
      nodeIntegration: false
    }
  })

  if (!app.isPackaged) {
    win.loadURL('http://localhost:3000')
    win.webContents.openDevTools()
  } else {
    win.loadFile(path.join(__dirname, 'build', 'index.html'))
  }
}

// Centralized save logic
async function saveAsFile(content) {
  const defaultDir = path.join(app.getPath('documents'), 'MDCodeNotes');
  const defaultPath = currentFilePath || path.join(defaultDir, 'untitled.json');

  const { canceled, filePath } = await dialog.showSaveDialog({
    defaultPath: defaultPath,
    filters: [
      { name: 'JSON Files', extensions: ['json'] },
      { name: 'All Files', extensions: ['*'] }
    ]
  });

  if (!canceled && filePath) {
    await fs.writeFile(filePath, content, 'utf-8');
    currentFilePath = filePath;
    saved = true;
    return { success: true, path: filePath };
  }
  
  return { success: false };
}

// Handle save file
ipcMain.handle('save-file', async (event, content) => {
  try {
    if (currentFilePath) {
      await fs.writeFile(currentFilePath, content, 'utf-8');
      saved = true;
      return { success: true, path: currentFilePath };
    } else {
      return await saveAsFile(content);
    }
  } catch (error) {
    console.error('Save error:', error);
    return { success: false, error: error.message };
  }
});

// Handle save as
ipcMain.handle('save-file-as', async (event, content) => {
  try {
    return await saveAsFile(content);
  } catch (error) {
    console.error('Save As error:', error);
    return { success: false, error: error.message };
  }
});

// Read file
ipcMain.handle('read-file', async (event, filePath) => {
  try {
    const content = await fs.readFile(filePath, 'utf-8');
    return { success: true, content };
  } catch (error) {
    return { success: false, error: error.message };
  }
});

// Write file
ipcMain.handle('write-file', async (event, filePath, content) => {
  try {
    await fs.writeFile(filePath, content, 'utf-8');
    saved = true;
    return { success: true, path: filePath };
  } catch (error) {
    return { success: false, error: error.message };
  }
});

// Set current file path (when opening a file)
ipcMain.handle('set-current-file-path', async (event, filePath) => {
  currentFilePath = filePath;
  saved = true; // Opening a file means it's saved
  return { success: true, path: currentFilePath };
});

// Get/Set saved status
ipcMain.handle('get-saved', async () => {
  return { success: true, value: saved };
});

ipcMain.handle('set-saved', async (event, value) => {
  saved = value;
  return { success: true };
});

// Directory operations
ipcMain.handle('get-home-path', async () => {
  return os.homedir();
});

ipcMain.handle('read-directory', async (event, dirPath) => {
  try {
    const items = await fs.readdir(dirPath, { withFileTypes: true });
    
    const fileTree = await Promise.all(
      items.map(async (item) => {
        const fullPath = path.join(dirPath, item.name);
        const stats = await fs.stat(fullPath);
        
        if (item.isDirectory()) {
          return {
            name: item.name,
            type: 'folder',
            path: fullPath,
            children: []
          };
        } else {
          return {
            name: item.name,
            type: 'file',
            path: fullPath,
            size: stats.size
          };
        }
      })
    );
    
    return { success: true, files: fileTree };
  } catch (error) {
    return { success: false, error: error.message };
  }
});

// Code execution handlers
ipcMain.handle('save-file-code', async (event, filename, content) => {
  try {
    const filePath = path.join(app.getPath('userData'), filename);
    await fs.writeFile(filePath, content, 'utf-8');
    return { success: true, path: filePath };
  } catch (error) {
    console.error('Save error:', error);
    return { success: false, error: error.message };
  }
});

ipcMain.handle('run-command', async (event, command) => {
  return new Promise((resolve) => {
    exec(command, { cwd: app.getPath('userData') }, (err, stdout, stderr) => {
      if (err) {
        console.error('Command error:', stderr);
        resolve({ success: false, stdout: '', stderr: stderr });
      } else {
        resolve({ success: true, stdout: stdout, stderr: stderr });
      }
    });
  });
});

// Menu actions
const createNewDocument = () => {
  win.webContents.send('request-new-document');
};

app.whenReady().then(async () => {
  createWindow();

  const template = [
    {
      label: "MDCodeNotes",
      submenu: [
        { role: 'about' },
        { type: 'separator' },
        { role: 'services' },
        { type: 'separator' },
        { role: 'hide' },
        { role: 'hideOthers' },
        { role: 'unhide' },
        { type: 'separator' },
        { role: 'quit' }
      ]
    },
    {
      label: 'File',
      submenu: [
        { 
          label: 'New',
          accelerator: 'CmdOrCtrl+N',
          click: createNewDocument
        },
        { role: 'close' },
        {
          label: 'Save',
          accelerator: 'CmdOrCtrl+S',
          click: () => win.webContents.send('request-save')
        },
        {
          label: 'Save As...',
          accelerator: 'CmdOrCtrl+Shift+S',
          click: () => win.webContents.send('request-save-as')
        }
      ]
    },
    {
      label: 'Edit',
      submenu: [
        { role: 'undo' },
        { role: 'redo' },
        { type: 'separator' },
        { role: 'cut' },
        { role: 'copy' },
        { role: 'paste' }
      ]
    }
  ];

  const menu = Menu.buildFromTemplate(template);
  Menu.setApplicationMenu(menu);

  // Create default directory
  await fs.mkdir(
    path.join(app.getPath('documents'), 'MDCodeNotes'), 
    { recursive: true }
  );
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

app.on('activate', () => {
  if (BrowserWindow.getAllWindows().length === 0) {
    createWindow();
  }
});