#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

const scriptPath = path.resolve(import.meta.dirname, '..', 'public', 'download', 'thank-you.js');
const code = fs.readFileSync(scriptPath, 'utf8');
const sandbox = { globalThis: {} };
sandbox.globalThis = sandbox;
vm.runInNewContext(code, sandbox);

const h = sandbox.__KLEMCAD_DOWNLOAD_HELPERS__;
assert.ok(h, 'expected __KLEMCAD_DOWNLOAD_HELPERS__ to be exported');

// 1. Legacy .zip release keeps .zip instructions and label.
const zipManifest = {
  tag_name: 'v1.0.0-rc.3',
  name: 'KlemCAD v1.0.0-rc.3',
  assets: [
    { name: 'KlemCAD-Windows-v1.0.0-rc.3.zip', os: 'windows', arch: 'x64', size: 37000000 },
  ],
};
const zipInfo = h.resolveReleaseDownload(zipManifest, 'windows');
assert.equal(zipInfo.downloadPath, '/releases/v1.0.0-rc.3/KlemCAD-Windows-v1.0.0-rc.3.zip');
const zipMeta = h.getOsDisplayMeta('windows', zipInfo.filename);
assert.equal(zipMeta.label, 'Windows x64 (.zip)');
assert.equal(zipMeta.buttonLabel, 'Download for Windows');

// 2. Inno Setup .exe release switches dynamically to installer label & steps.
const exeManifest = {
  tag_name: 'v1.0.0',
  name: 'KlemCAD v1.0.0',
  assets: [
    { name: 'KlemCAD-Windows-v1.0.0-Setup.exe', os: 'windows', arch: 'x64', size: 34500000 },
  ],
};
const exeInfo = h.resolveReleaseDownload(exeManifest, 'windows');
assert.equal(exeInfo.downloadPath, '/releases/v1.0.0/KlemCAD-Windows-v1.0.0-Setup.exe');
const exeMeta = h.getOsDisplayMeta('windows', exeInfo.filename);
assert.equal(exeMeta.label, 'Windows x64 (.exe installer)');
assert.equal(exeMeta.buttonLabel, 'Download Windows Installer');
assert.ok(exeMeta.steps.some((parts) => parts.includes('-Setup.exe')), 'expected -Setup.exe step');

// 3. Rejects internal helper key 'windowsExe' as ?os= query param, and handles case/OS edge cases.
assert.equal(h.normalizeOs('windowsExe'), null);
assert.equal(h.normalizeOs('windows'), 'windows');
assert.equal(h.getOsDisplayMeta('windows', ' KlemCAD-Windows-v1.0.0-Setup.EXE ').label, 'Windows x64 (.exe installer)');
assert.equal(h.getOsDisplayMeta('macos', 'KlemCAD-macOS-v1.0.0.exe').label, 'macOS Apple Silicon (.dmg)');
assert.equal(h.getOsDisplayMeta('invalid', 'KlemCAD-Windows-v1.0.0-Setup.exe'), null);

console.log('PASS: test-thank-you.mjs (Windows .zip and Inno Setup .exe)');
