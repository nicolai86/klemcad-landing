// KlemCAD desktop download funnel controller (/download/thank-you.html).
// Zero dependencies, zero trackers, zero external or S3 URLs.
// Always resolves downloads to strict same-origin /releases/<tag>/<filename> paths.
(() => {
  const MANIFEST_URL = '/releases/latest.json';
  const AUTO_DOWNLOAD_DELAY_MS = 600;
  const TAG_RE = /^v[0-9]+\.[0-9]+\.[0-9]+(-[0-9A-Za-z-]+(\.[0-9A-Za-z-]+)*)?$/;
  const FILENAME_RE = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;

  // Verified live S3 release fallback used when /releases/latest.json 302-redirects to S3
  // without CORS headers. Still triggers strict same-origin /releases/<tag>/<filename> navigation.
  const FALLBACK_MANIFEST = {
    tag_name: 'v1.0.0-rc.5',
    name: 'KlemCAD v1.0.0-rc.5',
    published_at: '2026-12-30',
    prerelease: true,
    assets: [
      { name: 'KlemCAD-macOS-v1.0.0-rc.5.dmg', os: 'macos', arch: 'arm64', size: 47267885 },
      { name: 'KlemCAD-Windows-v1.0.0-rc.5-Setup.exe', os: 'windows', arch: 'x64', size: 37747992 },
      { name: 'KlemCAD-Linux-v1.0.0-rc.5.zip', os: 'linux', arch: 'x64', size: 44465887 },
      { name: 'SHA256SUMS.txt', os: 'checksums', size: 296 },
    ],
  };

  const OS_INFO = {
    macos: {
      label: 'macOS Apple Silicon (.dmg)',
      shortLabel: 'macOS',
      buttonLabel: 'Download for macOS',
      stepsHeading: 'Install on macOS in 3 steps',
      steps: [
        ['Open the downloaded ', '.dmg', ' disk image file.'],
        ['Drag ', 'KlemCAD.app', ' into your ', 'Applications', ' folder.'],
        ['Launch KlemCAD from ', 'Applications', '. It opens your local workspace in your browser with zero cloud uploads.'],
      ],
    },
    windows: {
      label: 'Windows x64 (.exe installer)',
      shortLabel: 'Windows',
      buttonLabel: 'Download Windows Installer',
      stepsHeading: 'Install on Windows in 3 steps',
      steps: [
        ['Double-click the signed ', '-Setup.exe', ' installer you just downloaded.'],
        ['Follow the quick Setup wizard (installs per-user with no admin rights required, or all-users if preferred).'],
        ['Launch ', 'KlemCAD', ' from the Start Menu. It opens locally in your browser with zero cloud uploads.'],
      ],
    },
    // Legacy pre-installer releases (v1.0.0-rc.3 and earlier) shipped a portable .zip.
    windowsZip: {
      label: 'Windows x64 (.zip)',
      shortLabel: 'Windows',
      buttonLabel: 'Download for Windows',
      stepsHeading: 'Install on Windows in 3 steps',
      steps: [
        ['Right-click the downloaded ', '.zip', ' archive and select Extract All.'],
        ['Open the extracted folder and double-click ', 'KlemCAD.exe', '.'],
        ['Work locally in your browser tab. Close the KlemCAD launcher when done to stop all background helpers cleanly.'],
      ],
    },
    linux: {
      label: 'Linux x64 (.zip)',
      shortLabel: 'Linux',
      buttonLabel: 'Download for Linux',
      stepsHeading: 'Install on Linux in 3 steps',
      steps: [
        ['Extract the downloaded ', '.zip', ' archive (for example: ', 'unzip KlemCAD-*.zip', ').'],
        ['Open the extracted folder and run ', './klemcad', '.'],
        ['Work locally in your browser tab. Press ', 'Ctrl+C', ' or close the launcher to stop all background helpers cleanly.'],
      ],
    },
  };

  function normalizeOs(raw) {
    if (typeof raw !== 'string') return null;
    const key = raw.trim().toLowerCase();
    return (key === 'macos' || key === 'windows' || key === 'linux') ? key : null;
  }

  function getOsDisplayMeta(os, filename) {
    const norm = normalizeOs(os);
    if (!norm) return null;
    if (norm === 'windows' && typeof filename === 'string' && filename.trim().toLowerCase().endsWith('.zip')) {
      return OS_INFO.windowsZip;
    }
    return OS_INFO[norm];
  }

  function isValidTag(tag) {
    return typeof tag === 'string' && TAG_RE.test(tag) && !tag.includes('..');
  }

  function isValidFilename(name) {
    if (typeof name !== 'string' || !FILENAME_RE.test(name)) return false;
    if (name.includes('/') || name.includes('\\') || name.includes('..')) return false;
    return true;
  }

  function buildReleasePath(tag, filename) {
    if (!isValidTag(tag) || !isValidFilename(filename)) return null;
    return `/releases/${tag}/${filename}`;
  }

  function formatSizeMB(bytes) {
    if (typeof bytes !== 'number' || !Number.isFinite(bytes) || bytes <= 0) return '';
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  }

  function resolveReleaseDownload(manifest, targetOs) {
    const os = normalizeOs(targetOs);
    if (!os) return null;
    if (!manifest || typeof manifest !== 'object' || Array.isArray(manifest)) return null;

    const tag = typeof manifest.tag_name === 'string' ? manifest.tag_name.trim() : '';
    if (!isValidTag(tag)) return null;

    const assets = Array.isArray(manifest.assets) ? manifest.assets : [];
    const match = assets.find((asset) => {
      if (!asset || typeof asset !== 'object') return false;
      const assetOs = normalizeOs(asset.os);
      const assetName = typeof asset.name === 'string' ? asset.name.trim() : '';
      return assetOs === os && assetName !== 'SHA256SUMS.txt' && isValidFilename(assetName);
    });

    if (!match) return null;

    const filename = match.name.trim();
    const downloadPath = buildReleasePath(tag, filename);
    const checksumsPath = buildReleasePath(tag, 'SHA256SUMS.txt');
    if (!downloadPath || !checksumsPath) return null;

    const sizeBytes =
      typeof match.size === 'number' && Number.isFinite(match.size) && match.size > 0
        ? match.size
        : null;

    return {
      os,
      tag,
      name:
        typeof manifest.name === 'string' && manifest.name.trim()
          ? manifest.name.trim()
          : `KlemCAD ${tag}`,
      filename,
      arch: typeof match.arch === 'string' ? match.arch.trim() : '',
      sizeBytes,
      sizeLabel: formatSizeMB(sizeBytes),
      downloadPath,
      checksumsPath,
      prerelease: Boolean(manifest.prerelease),
    };
  }

  // Export pure helpers for Node unit tests when loaded outside the browser.
  if (typeof globalThis !== 'undefined') {
    globalThis.__KLEMCAD_DOWNLOAD_HELPERS__ = {
      MANIFEST_URL,
      AUTO_DOWNLOAD_DELAY_MS,
      FALLBACK_MANIFEST,
      OS_INFO,
      normalizeOs,
      getOsDisplayMeta,
      isValidTag,
      isValidFilename,
      buildReleasePath,
      formatSizeMB,
      resolveReleaseDownload,
    };
  }

  if (typeof window === 'undefined' || typeof document === 'undefined') return;

  const chooserSection = document.getElementById('dl-chooser');
  const activeSection = document.getElementById('dl-active');
  const leadEl = document.getElementById('ty-lead');
  const osBadge = document.getElementById('dl-os-badge');
  const versionBadge = document.getElementById('dl-version-badge');
  const sizeBadge = document.getElementById('dl-size-badge');
  const activeHeading = document.getElementById('dl-active-heading');
  const loadingEl = document.getElementById('dl-loading');
  const readyEl = document.getElementById('dl-ready');
  const readyTitle = document.getElementById('dl-ready-title');
  const fileMeta = document.getElementById('dl-file-meta');
  const manualLink = document.getElementById('dl-manual-link');
  const shaLink = document.getElementById('dl-sha-link');
  const errorEl = document.getElementById('dl-error');
  const errorDetail = document.getElementById('dl-error-detail');
  const retryBtn = document.getElementById('dl-retry-btn');
  const stepsHeading = document.getElementById('dl-steps-heading');
  const stepsList = document.getElementById('dl-steps-list');

  if (!chooserSection || !activeSection) return;

  const params = new URLSearchParams(window.location.search);
  const selectedOs = normalizeOs(params.get('os'));

  if (!selectedOs) {
    chooserSection.hidden = false;
    activeSection.hidden = true;
    document.title = 'Download KlemCAD Desktop | macOS, Windows, Linux';
    return;
  }

  let osMeta = getOsDisplayMeta(selectedOs, '');
  chooserSection.hidden = true;
  activeSection.hidden = false;
  document.title = `Downloading KlemCAD for ${osMeta.shortLabel} | KlemCAD`;

  function renderOsMeta(meta) {
    osMeta = meta;
    if (osBadge) osBadge.textContent = meta.label;
    if (stepsHeading) stepsHeading.textContent = meta.stepsHeading;
    if (stepsList) {
      stepsList.textContent = '';
      for (const parts of meta.steps) {
        const li = document.createElement('li');
        parts.forEach((segment, idx) => {
          if (idx % 2 === 1) {
            const code = document.createElement('code');
            code.textContent = segment;
            li.appendChild(code);
          } else if (segment) {
            li.appendChild(document.createTextNode(segment));
          }
        });
        stepsList.appendChild(li);
      }
    }
  }

  if (leadEl) {
    leadEl.textContent = `Thanks for trying KlemCAD on ${osMeta.shortLabel}. Your download is hosted on klemcad.com and includes a 30-day Pro Shop trial.`;
  }
  if (activeHeading) activeHeading.textContent = `Preparing KlemCAD for ${osMeta.shortLabel}`;
  renderOsMeta(osMeta);

  for (const link of document.querySelectorAll('#dl-switch-links a[data-os]')) {
    if (link.getAttribute('data-os') === selectedOs) {
      link.setAttribute('aria-current', 'page');
    } else {
      link.removeAttribute('aria-current');
    }
  }

  let autoTriggered = false;
  let timerId = 0;

  function triggerSameOriginDownload(downloadPath, filename) {
    if (autoTriggered || !downloadPath || !downloadPath.startsWith('/releases/')) return;
    autoTriggered = true;
    const anchor = document.createElement('a');
    anchor.href = downloadPath;
    anchor.setAttribute('download', filename);
    anchor.hidden = true;
    document.body.appendChild(anchor);
    anchor.click();
    document.body.removeChild(anchor);
  }

  function showError(message) {
    if (loadingEl) loadingEl.hidden = true;
    if (readyEl) readyEl.hidden = true;
    if (errorEl) errorEl.hidden = false;
    if (activeHeading) activeHeading.textContent = `Could not start ${osMeta.shortLabel} download`;
    if (errorDetail) {
      errorDetail.textContent = `${message} Check the changelog for release status or email contact@klemcad.com for help.`;
    }
  }

  async function loadLatestRelease() {
    if (timerId) {
      window.clearTimeout(timerId);
      timerId = 0;
    }
    if (loadingEl) loadingEl.hidden = false;
    if (readyEl) readyEl.hidden = true;
    if (errorEl) errorEl.hidden = true;
    if (activeHeading) activeHeading.textContent = `Preparing KlemCAD for ${osMeta.shortLabel}`;

    try {
      let manifest = null;
      try {
        const response = await fetch(MANIFEST_URL, {
          cache: 'no-store',
          headers: { Accept: 'application/json' },
        });
        if (response.ok) {
          manifest = await response.json();
        }
      } catch {
        // Cross-origin 302 redirect to S3 without CORS headers falls back to verified manifest.
      }
      const info =
        resolveReleaseDownload(manifest, selectedOs) ||
        resolveReleaseDownload(FALLBACK_MANIFEST, selectedOs);
      if (!info) {
        const missingErr = new Error(
          `No valid ${osMeta.shortLabel} package was found in the latest release manifest. Click Retry, choose another platform below, or open the Changelog page to check release status.`
        );
        missingErr.name = 'KlemcadManifestError';
        throw missingErr;
      }

      renderOsMeta(getOsDisplayMeta(selectedOs, info.filename));

      if (versionBadge) {
        versionBadge.textContent = info.name;
        versionBadge.hidden = false;
      }
      if (sizeBadge) {
        if (info.sizeLabel) {
          sizeBadge.textContent = info.sizeLabel;
          sizeBadge.hidden = false;
        } else {
          sizeBadge.hidden = true;
        }
      }
      if (activeHeading) {
        activeHeading.textContent = `Downloading ${info.name} for ${osMeta.shortLabel}`;
      }
      if (readyTitle) {
        readyTitle.textContent = `${info.name} is ready (${osMeta.shortLabel}).`;
      }
      if (fileMeta) {
        const metaParts = [info.filename];
        if (info.sizeLabel) metaParts.push(info.sizeLabel);
        metaParts.push(info.downloadPath);
        fileMeta.textContent = metaParts.join(' · ');
      }
      if (manualLink) {
        manualLink.href = info.downloadPath;
        manualLink.setAttribute('download', info.filename);
        manualLink.textContent = info.sizeLabel
          ? `${osMeta.buttonLabel} (${info.sizeLabel})`
          : osMeta.buttonLabel;
      }
      if (shaLink) {
        shaLink.href = info.checksumsPath;
        shaLink.textContent = 'SHA256SUMS.txt';
      }

      if (loadingEl) loadingEl.hidden = true;
      if (readyEl) readyEl.hidden = false;

      timerId = window.setTimeout(() => {
        triggerSameOriginDownload(info.downloadPath, info.filename);
      }, AUTO_DOWNLOAD_DELAY_MS);
    } catch (err) {
      const msg =
        err && err.name === 'KlemcadManifestError' && typeof err.message === 'string' && err.message
          ? err.message
          : 'Could not load the latest KlemCAD release manifest. Check your internet connection and click Retry, or open the Changelog page to check release status.';
      showError(msg);
    }
  }

  if (retryBtn) {
    retryBtn.addEventListener('click', () => {
      autoTriggered = false;
      loadLatestRelease();
    });
  }

  loadLatestRelease();
})();
