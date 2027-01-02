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

// 3. Rejects internal helper keys 'windowsExe' / 'windowsZip' as ?os= query params, and handles case/OS edge cases.
assert.equal(h.normalizeOs('windowsExe'), null);
assert.equal(h.normalizeOs('windowsZip'), null);
assert.equal(h.normalizeOs('windows'), 'windows');
assert.equal(h.getOsDisplayMeta('windows', ' KlemCAD-Windows-v1.0.0-Setup.EXE ').label, 'Windows x64 (.exe installer)');
assert.equal(h.getOsDisplayMeta('macos', 'KlemCAD-macOS-v1.0.0.exe').label, 'macOS Apple Silicon (.dmg)');
assert.equal(h.getOsDisplayMeta('invalid', 'KlemCAD-Windows-v1.0.0-Setup.exe'), null);

// 4. Before the manifest resolves (no filename yet) and on manifest errors, Windows must describe the
//    Inno Setup installer that current releases ship -- never the legacy portable .zip.
const defaultMeta = h.getOsDisplayMeta('windows', '');
assert.equal(defaultMeta.label, 'Windows x64 (.exe installer)');
assert.equal(defaultMeta.buttonLabel, 'Download Windows Installer');
assert.ok(defaultMeta.steps.some((parts) => parts.includes('-Setup.exe')), 'default Windows steps must reference -Setup.exe');
assert.ok(!defaultMeta.steps.some((parts) => parts.includes('.zip') || parts.includes('KlemCAD.exe')), 'default Windows steps must not mention the legacy zip');

// 5. The verified fallback manifest resolves cleanly for all 3 OSes and ships the Windows Inno Setup installer.
assert.ok(h.FALLBACK_MANIFEST, 'expected FALLBACK_MANIFEST to be exported');
const fbMac = h.resolveReleaseDownload(h.FALLBACK_MANIFEST, 'macos');
const fbWin = h.resolveReleaseDownload(h.FALLBACK_MANIFEST, 'windows');
const fbLinux = h.resolveReleaseDownload(h.FALLBACK_MANIFEST, 'linux');
assert.ok(fbMac && fbMac.downloadPath.endsWith('.dmg'), 'fallback macos must resolve to .dmg');
assert.ok(fbWin && fbWin.downloadPath.endsWith('-Setup.exe'), 'fallback windows must resolve to -Setup.exe');
assert.ok(fbLinux && fbLinux.downloadPath.endsWith('.zip'), 'fallback linux must resolve to .zip');
assert.equal(h.getOsDisplayMeta('windows', fbWin.filename).label, 'Windows x64 (.exe installer)');
assert.equal(h.getOsDisplayMeta('macos', fbMac.filename).label, 'macOS Apple Silicon (.dmg)');
assert.equal(h.getOsDisplayMeta('linux', fbLinux.filename).label, 'Linux x64 (.zip)');

// 6. Adversarial input rejection: traversal, slashes, schemes, and malformed manifests.
assert.equal(h.isValidTag('v1.0.0-..'), false);
assert.equal(h.isValidTag('v1.0.0-.'), false);
assert.equal(h.isValidTag('../v1.0.0'), false);
assert.equal(h.isValidTag('javascript:alert(1)'), false);
assert.equal(h.isValidFilename('../evil.exe'), false);
assert.equal(h.isValidFilename('sub/KlemCAD.exe'), false);
assert.equal(h.isValidFilename('sub\\KlemCAD.exe'), false);
assert.equal(h.isValidFilename('javascript:alert(1)'), false);
assert.equal(h.buildReleasePath('v1.0.0-..', 'KlemCAD.exe'), null);
assert.equal(h.resolveReleaseDownload({ tag_name: 'v1.0.0-..', assets: [{ name: 'KlemCAD.exe', os: 'windows' }] }, 'windows'), null);
assert.equal(h.resolveReleaseDownload({ tag_name: 'v1.0.0', assets: [{ name: '../evil.exe', os: 'windows' }] }, 'windows'), null);
assert.equal(h.resolveReleaseDownload(null, 'windows'), null);
assert.equal(h.resolveReleaseDownload([], 'windows'), null);

console.log('PASS: test-thank-you.mjs (Windows Inno Setup default, legacy .zip, fallback manifest, adversarial inputs)');
