import { writeFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { app, BrowserWindow, ipcMain, Menu } from 'electron';
import { getLocale, getLocales, onLocaleChange, setLocale } from 'gt-i18n';
import { menuTemplate, startI18n } from './i18n.js';

const savedLocaleFile = path.join(app.getPath('userData'), 'locale.txt');

// setLocale() rejects when a locale's translations cannot be loaded, and the locale stays as it was.
function changeLocale(locale: string) {
  return setLocale(locale).catch((error) => {
    console.error(error);
    // Electron has already checked the menu item that was clicked.
    showMenu();
  });
}

function showMenu() {
  Menu.setApplicationMenu(Menu.buildFromTemplate(menuTemplate(changeLocale)));
}

async function start() {
  // The main process owns the locale: it starts GT, and every window follows it.
  const savedLocale = await readFile(savedLocaleFile, 'utf8').catch(() => '');
  await startI18n(app.getAppPath(), [
    savedLocale,
    ...app.getPreferredSystemLanguages(),
  ]);
  showMenu();

  onLocaleChange((locale) => {
    showMenu();
    for (const browserWindow of BrowserWindow.getAllWindows()) {
      browserWindow.webContents.send('gt:locale-changed', locale);
    }
    // Written before anything else can happen, so the file holds the locale chosen last, also when the app quits next.
    writeFileSync(savedLocaleFile, locale);
  });

  ipcMain.on('gt:get-locale', (event) => {
    event.returnValue = getLocale();
  });
  // The page is another process: an unsupported locale would resolve to the default one.
  ipcMain.handle('gt:set-locale', (_event, locale: unknown) => {
    if (typeof locale === 'string' && getLocales().includes(locale)) {
      return changeLocale(locale);
    }
  });

  const mainWindow = new BrowserWindow({
    width: 720,
    height: 480,
    webPreferences: {
      preload: path.join(import.meta.dirname, 'preload.cjs'),
    },
  });
  await mainWindow.loadFile(
    path.join(app.getAppPath(), 'dist/renderer/index.html')
  );
}

// Electron is ready only once this module has finished loading, so a top-level await of it would never end.
app
  .whenReady()
  .then(start)
  .catch((error) => {
    console.error(error);
    // quit() would end with status 0, as if the app had started.
    app.exit(1);
  });
