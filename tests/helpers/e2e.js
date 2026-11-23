'use strict';
// Loads the fictional sample portfolios through the app's real folder-upload path (the app has no built-in demo data).
const path = require('path');
const SAMPLE_DIR = path.join(__dirname, '..', '..', 'samples', 'ATS_Program_SAMPLE');

// call before page.goto: removes the native directory picker so the app uses its <input webkitdirectory> fallback, which Playwright can fill
const useFolderInput = (page) => page.addInitScript(() => { delete window.showDirectoryPicker; });

// after page.goto('/index.html'): clicks "Load program folder", hands the sample folder to the file chooser, waits until data is in
async function loadSample(page) {
  await page.waitForSelector('#btn-load-program');
  const chooser = page.waitForEvent('filechooser');
  await page.locator('#btn-load-program').click();
  await (await chooser).setFiles(SAMPLE_DIR);
  await page.waitForFunction(() => window.ATS && ATS.hasData());
}
module.exports = { SAMPLE_DIR, useFolderInput, loadSample };
