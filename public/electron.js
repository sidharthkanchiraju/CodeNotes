const { app, BrowserWindow, ipcMain } = require('electron')
const path = require('path')
const { exec } = require('child_process')
const fs = require('fs').promises;
const os = require('os');

// async function createDirectory(dirPath) {
//   try {
//     await fs.mkdir(dirPath, { recursive: true });
//     console.log('Directory created or already exists');
//   } catch (error) {
//     console.error('Error creating directory:', error);
//   }
// }

function createWindow() {
  // Preload path - adjust based on your file structure
  const preloadPath = path.join(__dirname, 'preload.js')
  
  console.log('Preload path:', preloadPath)
  console.log('__dirname:', __dirname)
  
  const win = new BrowserWindow({
    width: 1200,
    height: 800,
    webPreferences: {
      preload: preloadPath,
      contextIsolation: true,
      nodeIntegration: false
    }
  })

  // During development: point to React dev server
  // After build: load the built files
  if (!app.isPackaged) {
    win.loadURL('http://localhost:3000')
    win.webContents.openDevTools()
  } else {
    win.loadFile(path.join(__dirname, 'build', 'index.html'))
    win.webContents.openDevTools() // Add this to see errors in production
  }
}

// Handle save file
ipcMain.handle('save-file', async (event, filename, content) => {
  try {
    const filePath = path.join(app.getPath('userData'), filename)
    fs.writeFileSync(filePath, content)
    console.log('File saved to:', filePath)
    return { success: true, path: filePath }  // ← Must return this!
  } catch (error) {
    console.error('Save error:', error)
    return { success: false, error: error.message }  // ← Must return this!
  }
})

// Handle run command
ipcMain.handle('run-command', async (event, command) => {
  return new Promise((resolve, reject) => {
    exec(command, { cwd: app.getPath('userData') }, (err, stdout, stderr) => {
      if (err) {
        console.error('Command error:', stderr)
        resolve({ success: false, stdout: '', stderr: stderr })  // ← Must resolve!
      } else {
        console.log('Command executed:', command)
        console.log('Output:', stdout)
        resolve({ success: true, stdout: stdout, stderr: stderr })  // ← Must resolve!
      }
    })
  })
})

// Your existing handlers...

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
            children: [] // We'll load children on demand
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

ipcMain.handle('read-file', async (event, filePath) => {
  try {
    const content = await fs.readFile(filePath, 'utf-8');
    return { success: true, content };
  } catch (error) {
    return { success: false, error: error.message };
  }
});

ipcMain.handle('write-file', async (event, filePath, content) => {
  try {
    await fs.writeFile(filePath, content, 'utf-8');
    return { success: true, path: filePath };
  } catch (error) {
    return { success: false, error: error.message };
  }
});

app.whenReady().then(async () => {
  await fs.mkdir('/Users/sidharthkanchiraju/Documents/MDCodeNotes/', { recursive: true });
  
  createWindow();
  // ... rest of your app.whenReady code
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit()
  }
})

app.on('activate', () => {
  if (BrowserWindow.getAllWindows().length === 0) {
    createWindow()
  }
})