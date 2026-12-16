#!/usr/bin/env node
// Build a ready-to-host package: dist/ats-dashboard-<version>.zip (the static site + a Windows launcher + HOSTING.txt).
// Host it anywhere that serves files (GitLab Pages, IIS, nginx, a shared drive) or just open index.html: no runner/server/build is needed on the receiving side.
//
// The dashboard's own JavaScript (assets/js/*.js) is OBFUSCATED in the package: variable names are shortened and comments/whitespace
// removed, so the shared copy is hard to read and copy. It runs identically. This is deterrence, NOT security: code that a browser
// runs can always be read back by a determined person. Your repository source is never touched — only the dist/ copy is obfuscated.
// Set NO_OBFUSCATE=1 to ship readable JavaScript instead.
//
// usage: node tools/build_package.js [version]    (default: short git sha or "dev")
const fs = require('fs'), path = require('path'), cp = require('child_process');
const root = path.resolve(__dirname, '..');
const OBFUSCATE = process.env.NO_OBFUSCATE !== '1';
const TERSER = 'terser@5.37.0';   // fetched on demand via npx at package time only; not a project dependency

let version = process.argv[2];
if (!version) { try { version = cp.execSync('git rev-parse --short HEAD', { cwd: root }).toString().trim(); } catch (e) { version = 'dev'; } }
version = version.replace(/[^\w.-]/g, '_');
const dist = path.join(root, 'dist'), name = 'ats-dashboard-' + version, dir = path.join(dist, name), zip = path.join(dist, name + '.zip');

fs.rmSync(dist, { recursive: true, force: true });
cp.execFileSync('node', [path.join(__dirname, 'build_pages.js'), dir], { stdio: 'inherit' });

// ---- obfuscate the app's own JavaScript in the package (never the vendored libs in assets/lib, which are already minified) ----
if (OBFUSCATE) {
  const jsDir = path.join(dir, 'assets', 'js');
  const files = fs.existsSync(jsDir) ? fs.readdirSync(jsDir).filter((f) => f.endsWith('.js')) : [];
  if (!files.length) { console.error('no assets/js/*.js found in the build output'); process.exit(1); }
  // Keep toplevel names (these are plain <script> files that talk to each other through window.ATS): mangle only the locals
  // inside each file's IIFE. compress removes dead code / comments; mangle shortens the local names.
  const terserArgs = (inFile, outFile) => [
    '-y', TERSER, inFile,
    '--compress', 'passes=2',
    '--mangle',
    '--comments', 'false',
    '--output', outFile,
  ];
  process.stdout.write(`obfuscating ${files.length} script(s)`);
  for (const f of files) {
    const full = path.join(jsDir, f), tmp = full + '.min';
    try {
      cp.execFileSync('npx', terserArgs(full, tmp), { cwd: root, stdio: ['ignore', 'ignore', 'pipe'] });
    } catch (e) {
      console.error(`\nterser failed on ${f}:\n${(e.stderr || e.message || '').toString()}`);
      console.error('Install Node/npm with network access for the first run, or pass NO_OBFUSCATE=1 to skip obfuscation.');
      process.exit(1);
    }
    if (!fs.existsSync(tmp) || fs.statSync(tmp).size === 0) { console.error(`\nterser produced no output for ${f}`); process.exit(1); }
    fs.renameSync(tmp, full);
    process.stdout.write('.');
  }
  process.stdout.write(' done\n');
}

// ---- Windows launcher: double-click to open the dashboard in the default browser (same as opening index.html) ----
// %~dp0 is the folder this .bat lives in, so it works wherever the folder is unzipped. CRLF line endings for Windows.
const launcher = (target) => ['@echo off', 'rem Opens the ATS Dashboard in your default web browser. Double-click this file.', `start "" "%~dp0${target}"`, ''].join('\r\n');
fs.writeFileSync(path.join(dir, 'Open ATS Dashboard.bat'), launcher('index.html'));

// ---- single-file build: one self-contained ATS_Dashboard.html (all CSS + JS inlined, app JS already obfuscated above) ----
// This is the closest equivalent to a Java "one .jar + a launcher .bat": a single bundled artifact that double-clicks and runs,
// with nothing beside it. It loads the user's own Excel folder like the multi-file build; the "download sample data" look-around
// link cannot work from a single file (the sample zip, templates and docs are separate files, only in the folder/zip build).
if (process.env.NO_SINGLE_FILE !== '1') {
  let html = fs.readFileSync(path.join(dir, 'index.html'), 'utf8');
  const cssRe = /[ \t]*<link rel="stylesheet" href="([^"]+)">\n?/g, jsRe = /[ \t]*<script src="([^"]+)"><\/script>\n?/g;
  const want = { css: (html.match(cssRe) || []).length, js: (html.match(jsRe) || []).length };   // how many tags to inline, counted on the original
  const guard = (s) => s.replace(/<\/(script|style)/gi, '<\\/$1');   // keep an inlined "</script>"/"</style>" in a string from ending the tag
  const inlineOne = (rel) => guard(fs.readFileSync(path.join(dir, rel), 'utf8'));
  // String.replace does not rescan inserted text, so library/app code that merely contains a tag-like string is never matched.
  let got = { css: 0, js: 0 };
  html = html.replace(cssRe, (m, href) => { got.css++; return `<style>\n${inlineOne(href)}\n</style>\n`; });
  html = html.replace(jsRe, (m, src) => { got.js++; return `<script>\n${inlineOne(src)}\n</script>\n`; });
  if (got.css !== want.css || got.js !== want.js) { console.error(`single-file: inlined ${got.css}/${want.css} styles and ${got.js}/${want.js} scripts`); process.exit(1); }
  const singleHtml = path.join(dist, 'ATS_Dashboard.html');
  fs.writeFileSync(singleHtml, html);
  fs.writeFileSync(path.join(dist, 'Open ATS Dashboard.bat'), launcher('ATS_Dashboard.html'));
  console.log(`single file  ${path.relative(root, singleHtml)} (${(fs.statSync(singleHtml).size / 1024 / 1024).toFixed(1)} MB) + Open ATS Dashboard.bat`);
  // the ready-to-share zip: just the single-file app + its launcher, at the zip root (-j drops the folder paths).
  // It matches dist/*.zip, so the CI "package" job attaches it to the GitHub Release on a version tag; hand this one to end users.
  const offlineZip = path.join(dist, 'ATS_Dashboard_offline.zip');
  fs.rmSync(offlineZip, { force: true });
  cp.execFileSync('zip', ['-qjX', offlineZip, singleHtml, path.join(dist, 'Open ATS Dashboard.bat')]);
  console.log(`offline zip  ${path.relative(root, offlineZip)} (ATS_Dashboard.html + Open ATS Dashboard.bat — share this with end users)`);
}

fs.writeFileSync(path.join(dir, 'HOSTING.txt'), `ATS Dashboard ${version}

This folder is the finished dashboard. It is plain files: no install, no build, no server-side code.
${OBFUSCATE ? '\nThe dashboard\'s JavaScript (assets/js) is obfuscated: it runs normally but is hard to read.\n(This deters casual copying; it is not unbreakable. Keep your readable source in the repository.)\n' : ''}
Quickest (Windows): double-click "Open ATS Dashboard.bat".
Any OS: double-click index.html. Then choose your ATS_Program folder. Works offline.

To host it for a team (the Excel data stays on each person's computer):
  GitLab Pages : copy this folder's contents into a folder called "public" in your GitLab project and commit,
                 with a .gitlab-ci.yml that publishes it (see below), or upload it to any web server.
  IIS / nginx / Apache / SharePoint site / shared drive : copy this folder to the web root. Nothing else is needed.

GitLab Pages job that needs no build step and no Node/Docker (any runner that can run a shell):
  pages:
    stage: deploy
    script: [ "test -s public/index.html" ]
    pages: true
    rules: [ { if: '$CI_COMMIT_BRANCH == $CI_DEFAULT_BRANCH' } ]
    # add  tags: [your-runner-tag]  if your runner is tag-restricted

Excel templates and the filling guide are in templates/ and docs/.
`);

cp.execFileSync('zip', ['-qr', zip, name], { cwd: dist, stdio: 'inherit' });
console.log(`packaged ${path.relative(root, zip)} (${(fs.statSync(zip).size / 1024).toFixed(0)} KB)${OBFUSCATE ? ', JS obfuscated' : ', JS readable (NO_OBFUSCATE=1)'}`);
