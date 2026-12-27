// KlemCAD Stripe Checkout & Offline License Claim modal controller.
// Zero dependencies, zero tracking. Dynamically switches between the production
// worker (https://license.klemcad.com) and the Cloudflare test worker
// (https://license-test.klemcad.com) whenever ?stripe_env=test is in the URL.
(() => {
  const PROD_API_BASE = 'https://license.klemcad.com';
  const TEST_API_BASE = 'https://license-test.klemcad.com';
  // Live Stripe Checkout against https://license.klemcad.com is enabled.
  // Passing ?stripe_env=test routes to https://license-test.klemcad.com for isolated test payments.
  const CHECKOUT_LIVE_ENABLED = true;

  function resolveLicenseEnv(search, overrideBase) {
    const params = new URLSearchParams(search || '');
    const isTest = (params.get('stripe_env') || '').trim().toLowerCase() === 'test';
    const checkoutEnabled = CHECKOUT_LIVE_ENABLED || isTest;
    const apiBase =
      typeof overrideBase === 'string' && overrideBase.trim()
        ? overrideBase.trim().replace(/\/+$/, '')
        : isTest
          ? TEST_API_BASE
          : PROD_API_BASE;
    return { isTest, checkoutEnabled, apiBase, params };
  }

  function buildCheckoutUrls(origin, pathname, isTest) {
    const pageBase = `${origin}${pathname}`;
    const successQuery = isTest
      ? '?stripe_env=test&claim_session_id={CHECKOUT_SESSION_ID}'
      : '?claim_session_id={CHECKOUT_SESSION_ID}';
    const cancelQuery = isTest ? '?stripe_env=test' : '';
    return {
      successUrl: `${pageBase}${successQuery}#pricing`,
      cancelUrl: `${pageBase}${cancelQuery}#pricing`,
    };
  }

  function decodeKlemcadLicensePayload(rawToken) {
    if (!rawToken || typeof rawToken !== 'string') return null;
    const parts = rawToken.trim().split('.');
    if (parts.length !== 3 || parts[0] !== 'KLC1' || !parts[1] || !parts[2]) return null;
    try {
      let b64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
      while (b64.length % 4 !== 0) b64 += '=';
      const bin = atob(b64);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      const jsonStr = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
      const parsed = JSON.parse(jsonStr);
      if (!parsed || typeof parsed !== 'object' || parsed.schema_version !== 1) return null;
      return parsed;
    } catch {
      return null;
    }
  }

  // Export pure helpers for Node unit tests when imported outside the browser.
  if (typeof globalThis !== 'undefined') {
    globalThis.__KLEMCAD_CHECKOUT_HELPERS__ = {
      PROD_API_BASE,
      TEST_API_BASE,
      resolveLicenseEnv,
      buildCheckoutUrls,
      decodeKlemcadLicensePayload,
    };
  }

  if (typeof window === 'undefined' || typeof document === 'undefined') return;

  const {
    isTest: isTestStripeEnv,
    checkoutEnabled,
    apiBase: LICENSE_API_BASE,
  } = resolveLicenseEnv(window.location.search, window.KLEMCAD_LICENSE_API_BASE);

  // When public checkout is hidden and ?stripe_env=test is not active, leave pricing
  // buttons as plain anchor links to #early-access and do not expose any checkout UI.
  if (!checkoutEnabled) return;

  const PLANS = {
    maker: {
      sku: 'maker',
      tier: 'maker',
      action: 'buy',
      priceLabel: '$49 USD',
      title: 'KlemCAD Maker Perpetual License (Founding Launch)',
      desc: 'Founding Launch pricing ($50 off the $99 v1.0 price). One-time offline license (1 schematic sheet, up to 60 components, 1 cabinet) with 6 months of free upgrades.',
      cta: 'Continue to Stripe Checkout ($49 USD)',
      stampTier: 'Maker',
      needsExisting: false,
    },
    pro: {
      sku: 'pro',
      tier: 'pro',
      action: 'buy',
      priceLabel: '$399 USD',
      title: 'KlemCAD Pro Shop Perpetual License (Founding Launch)',
      desc: 'Founding Launch pricing ($100 off the $499 v1.0 price). Unlimited multi-cabinet projects, sheets, and parts + Smart Mode Auto-Manage, EMI crosstalk, airflow/fan sizing, creepage/safety/arc-flash/labor quoting, Komax/Perforex/ECLASS/PLC sync, AI / MCP automation (73 tools), and 6 months of free upgrades.',
      cta: 'Continue to Stripe Checkout ($399 USD)',
      stampTier: 'Pro Shop',
      needsExisting: false,
    },
    team: {
      sku: 'team',
      tier: 'pro',
      action: 'buy',
      priceLabel: '$1,999 USD',
      title: 'KlemCAD Shop Team (5+ Seats) Perpetual License',
      desc: 'One-time perpetual offline team license for 5+ engineers with everything in Pro Shop, 1 full year of free upgrades, and direct phone support.',
      cta: 'Continue to Stripe Checkout ($1,999 USD)',
      stampTier: 'Shop Team (5+ Seats)',
      needsExisting: false,
    },
    upgrade_pro: {
      sku: 'upgrade_pro',
      tier: 'pro',
      action: 'upgrade',
      priceLabel: '$350 USD',
      title: 'Upgrade Maker to Pro Shop Perpetual License (Founding Launch)',
      desc: 'Pay only the $350 USD Founding Launch difference to unlock unlimited sheets, components, multi-cabinet routing, Pro physics, macros, PLC sync, and CNC/Komax exports.',
      cta: 'Continue to Upgrade Checkout ($350 USD)',
      stampTier: 'Pro Shop',
      needsExisting: true,
    },
    renew_maker: {
      sku: 'renew_maker',
      tier: 'maker',
      action: 'renew',
      priceLabel: '$49 USD',
      title: 'KlemCAD Maker: +6 Months of Upgrades',
      desc: 'Adds 6 more months of new KlemCAD Maker releases anytime, regardless of when you bought or if your prior window expired.',
      cta: 'Continue to Renewal Checkout ($49 USD)',
      stampTier: 'Maker',
      needsExisting: true,
    },
    renew_pro: {
      sku: 'renew_pro',
      tier: 'pro',
      action: 'renew',
      priceLabel: '$299 USD',
      title: 'KlemCAD Pro Shop: +6 Months of Upgrades',
      desc: 'Adds 6 more months of new KlemCAD Pro Shop releases anytime, regardless of when you bought or if your prior window expired.',
      cta: 'Continue to Renewal Checkout ($299 USD)',
      stampTier: 'Pro Shop',
      needsExisting: true,
    },
  };

  let activePlanKey = 'pro';
  let claimedTokenValue = '';

  const modal = document.getElementById('license-modal');
  if (!modal) return;

  const modalTitle = document.getElementById('lic-modal-title');
  const testBanner = document.getElementById('lic-test-banner');
  const pageTestBanner = document.getElementById('stripe-test-mode-banner');
  const subactionsBar = document.getElementById('pricing-checkout-subactions');
  const checkoutView = document.getElementById('lic-checkout-view');
  const claimView = document.getElementById('lic-claim-view');
  const closeBtn = document.getElementById('lic-modal-close');
  const form = document.getElementById('lic-checkout-form');
  const shopInput = document.getElementById('lic-shop-name');
  const emailInput = document.getElementById('lic-email');
  const acceptTermsInput = document.getElementById('lic-accept-terms');
  const existingGroup = document.getElementById('lic-existing-group');
  const existingInput = document.getElementById('lic-existing-token');
  const fileInput = document.getElementById('lic-file-input');
  const detectedEl = document.getElementById('lic-token-detected');
  const stampPreview = document.getElementById('lic-stamp-preview');
  const statusBox = document.getElementById('lic-checkout-status');
  const submitBtn = document.getElementById('lic-submit-btn');
  const renewSubtoggle = document.getElementById('lic-renew-subtoggle');

  if (subactionsBar) subactionsBar.hidden = false;

  if (isTestStripeEnv) {
    if (testBanner) testBanner.hidden = false;
    if (pageTestBanner) pageTestBanner.hidden = false;
    for (const trigger of document.querySelectorAll('[data-checkout-test-label]')) {
      trigger.textContent = trigger.getAttribute('data-checkout-test-label');
    }
  }

  function escapeHtml(str) {
    return String(str || '').replace(/[&<>"']/g, (ch) => {
      switch (ch) {
        case '&':
          return '&amp;';
        case '<':
          return '&lt;';
        case '>':
          return '&gt;';
        case '"':
          return '&quot;';
        case "'":
          return '&#39;';
        default:
          return ch;
      }
    });
  }

  function setStatus(el, kind, text) {
    if (!el) return;
    el.className = `lic-status ${kind ? `is-${kind}` : ''}`.trim();
    el.hidden = !text;
    el.textContent = text || '';
    if (!text && acceptTermsInput && acceptTermsInput.getAttribute('aria-describedby') === el.id) {
      acceptTermsInput.removeAttribute('aria-describedby');
    }
  }

  function updateStampPreview() {
    if (!stampPreview) return;
    const meta = PLANS[activePlanKey] || PLANS.pro;
    const holder = shopInput && shopInput.value.trim() ? shopInput.value.trim() : 'Your Shop Name';
    stampPreview.textContent = `${holder} · ${meta.stampTier}`;
  }

  function selectPlan(planKey) {
    activePlanKey = PLANS[planKey] ? planKey : 'pro';
    const meta = PLANS[activePlanKey];

    for (const tab of modal.querySelectorAll('.lic-tab')) {
      const tabSku = tab.getAttribute('data-plan');
      const isRenewTab =
        tabSku === 'renew_pro' && (activePlanKey === 'renew_maker' || activePlanKey === 'renew_pro');
      const active = tabSku === activePlanKey || isRenewTab;
      tab.classList.toggle('is-active', active);
      tab.setAttribute('aria-pressed', active ? 'true' : 'false');
    }

    if (renewSubtoggle) {
      const isRenew = activePlanKey === 'renew_maker' || activePlanKey === 'renew_pro';
      renewSubtoggle.hidden = !isRenew;
      for (const chip of renewSubtoggle.querySelectorAll('[data-plan]')) {
        const active = chip.getAttribute('data-plan') === activePlanKey;
        chip.classList.toggle('is-active', active);
        chip.setAttribute('aria-pressed', active ? 'true' : 'false');
      }
    }

    const titleEl = document.getElementById('lic-summary-title');
    const descEl = document.getElementById('lic-summary-desc');
    const priceEl = document.getElementById('lic-summary-price');
    if (titleEl) titleEl.textContent = meta.title;
    if (descEl) descEl.textContent = meta.desc;
    if (priceEl) priceEl.textContent = meta.priceLabel;
    if (existingGroup) existingGroup.hidden = !meta.needsExisting;
    if (submitBtn && !submitBtn.disabled) {
      submitBtn.textContent = isTestStripeEnv ? `${meta.cta} (Test Mode)` : meta.cta;
    }
    setStatus(statusBox, '', '');
    updateStampPreview();
  }

  function openCheckout(planKey) {
    if (modalTitle) {
      modalTitle.textContent = isTestStripeEnv
        ? 'Test Stripe Checkout (license-test.klemcad.com)'
        : 'Get Your Perpetual Offline License';
    }
    if (checkoutView) checkoutView.hidden = false;
    if (claimView) claimView.hidden = true;
    selectPlan(planKey || 'pro');
    if (!modal.open && typeof modal.showModal === 'function') {
      modal.showModal();
    }
    if (PLANS[activePlanKey]?.needsExisting) {
      existingInput?.focus();
    } else {
      shopInput?.focus();
    }
  }

  // Progressive-enhancement fallback for <dialog closedby="any"> (Safari)
  if (!('closedBy' in HTMLDialogElement.prototype)) {
    const isOutside = (e, dlg) => {
      const r = dlg.getBoundingClientRect();
      return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
    };
    let pressedOutside = false;
    modal.addEventListener('pointerdown', (e) => {
      pressedOutside = isOutside(e, modal);
    });
    modal.addEventListener('pointerup', (e) => {
      if (pressedOutside && isOutside(e, modal)) modal.close();
    });
  }

  closeBtn?.addEventListener('click', () => modal.close());

  modal.addEventListener('close', () => {
    modal.returnValue = '';
    const url = new URL(window.location.href);
    if (url.searchParams.has('claim_session_id') || url.searchParams.has('session_id')) {
      url.searchParams.delete('claim_session_id');
      url.searchParams.delete('session_id');
      // Preserves ?stripe_env=test when present.
      window.history.replaceState(null, '', url.pathname + url.search + url.hash);
    }
  });

  // Wire pricing buttons & upgrade/renewal links
  for (const trigger of document.querySelectorAll('[data-checkout-sku]')) {
    trigger.addEventListener('click', (e) => {
      e.preventDefault();
      openCheckout(trigger.getAttribute('data-checkout-sku') || 'pro');
    });
  }

  for (const tab of modal.querySelectorAll('[data-plan]')) {
    tab.addEventListener('click', () => {
      selectPlan(tab.getAttribute('data-plan') || 'pro');
    });
  }

  shopInput?.addEventListener('input', updateStampPreview);

  function handleExistingTokenInput() {
    if (!existingInput || !detectedEl) return;
    const parsed = decodeKlemcadLicensePayload(existingInput.value);
    if (parsed) {
      detectedEl.hidden = false;
      const tierLabel = String(parsed.tier || 'offline').toUpperCase();
      detectedEl.textContent = `Key read: ${parsed.holder_name || parsed.holder_email || 'Licensed Holder'} (${tierLabel}, upgrades through ${parsed.upgrade_until || 'n/a'})`;
      if (shopInput && !shopInput.value.trim() && parsed.holder_name) {
        shopInput.value = parsed.holder_name;
        updateStampPreview();
      }
      if (emailInput && !emailInput.value.trim() && parsed.holder_email) {
        emailInput.value = parsed.holder_email;
      }
    } else {
      detectedEl.hidden = true;
      detectedEl.textContent = '';
    }
  }

  existingInput?.addEventListener('input', handleExistingTokenInput);

  acceptTermsInput?.addEventListener('change', () => {
    if (acceptTermsInput.checked) {
      acceptTermsInput.setAttribute('aria-invalid', 'false');
      acceptTermsInput.removeAttribute('aria-describedby');
      if (statusBox && !statusBox.hidden && statusBox.classList.contains('is-error')) {
        setStatus(statusBox, '', '');
      }
    }
  });

  fileInput?.addEventListener('change', (e) => {
    const file = e.target.files && e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (existingInput) {
        existingInput.value = String(reader.result || '').trim();
        handleExistingTokenInput();
      }
    };
    reader.readAsText(file);
  });

  form?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const meta = PLANS[activePlanKey] || PLANS.pro;
    const shopName = (shopInput?.value || '').trim();
    const email = (emailInput?.value || '').trim();
    const existingLic = (existingInput?.value || '').trim();

    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      setStatus(statusBox, 'error', 'Enter a valid email address so we can send your receipt and backup klemcad.lic file.');
      emailInput?.focus();
      return;
    }

    if (meta.needsExisting && !existingLic) {
      setStatus(statusBox, 'error', 'Paste or upload your existing klemcad.lic key to upgrade or extend upgrades.');
      existingInput?.focus();
      return;
    }

    if (acceptTermsInput && !acceptTermsInput.checked) {
      acceptTermsInput.setAttribute('aria-invalid', 'true');
      acceptTermsInput.setAttribute('aria-describedby', 'lic-checkout-status');
      setStatus(
        statusBox,
        'error',
        'Please agree to the Terms & EULA and confirm you understand KlemCAD is a design verification aid before continuing to Stripe Checkout.'
      );
      acceptTermsInput.focus();
      return;
    }

    setStatus(statusBox, '', '');
    submitBtn.disabled = true;
    submitBtn.textContent = isTestStripeEnv
      ? 'Connecting to Stripe Test Checkout...'
      : 'Connecting to Stripe Checkout...';

    const { successUrl, cancelUrl } = buildCheckoutUrls(
      window.location.origin,
      window.location.pathname,
      isTestStripeEnv
    );

    const payload = {
      sku: meta.sku,
      plan: meta.sku,
      name: shopName,
      shopName,
      email,
      existingLicenseToken: meta.needsExisting ? existingLic : undefined,
      successUrl,
      cancelUrl,
    };

    try {
      const res = await fetch(`${LICENSE_API_BASE}/checkout`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify(payload),
      });

      const data = await res.json().catch(() => null);
      const redirectUrl = data && (data.checkoutUrl || data.url);
      if (res.ok && redirectUrl) {
        window.location.assign(redirectUrl);
        return;
      }

      if (res.status >= 400 && res.status < 500 && res.status !== 404 && data?.error) {
        setStatus(statusBox, 'error', data.error);
      } else {
        throw new Error(data?.error || `HTTP ${res.status}`);
      }
    } catch (err) {
      const subject = `KlemCAD License (${meta.title} ${meta.priceLabel})`;
      const mailHref = `mailto:contact@klemcad.com?subject=${encodeURIComponent(subject)}`;
      statusBox.className = 'lic-status is-warn';
      statusBox.hidden = false;
      statusBox.innerHTML =
        `<strong>Checkout worker (${escapeHtml(LICENSE_API_BASE)}) is not reachable right now.</strong> ` +
        `(${escapeHtml(err?.message || 'network error')}) Email <a href="${escapeHtml(mailHref)}">contact@klemcad.com</a> to request a direct checkout link.`;
    } finally {
      submitBtn.disabled = false;
      submitBtn.textContent = isTestStripeEnv ? `${meta.cta} (Test Mode)` : meta.cta;
    }
  });

  document.getElementById('lic-download-btn')?.addEventListener('click', () => {
    if (!claimedTokenValue) return;
    const blob = new Blob([`${claimedTokenValue.trim()}\n`], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'klemcad.lic';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1500);
  });

  document.getElementById('lic-copy-btn')?.addEventListener('click', function () {
    if (!claimedTokenValue) return;
    const btn = this;
    navigator.clipboard.writeText(claimedTokenValue.trim()).then(() => {
      const prev = btn.textContent;
      btn.textContent = 'Copied klemcad.lic';
      setTimeout(() => {
        btn.textContent = prev;
      }, 2500);
    });
  });

  async function runClaimFlow(sessionId) {
    if (!sessionId) return;
    if (modalTitle) {
      modalTitle.textContent = isTestStripeEnv
        ? 'Download Test Offline License (1-Hour Expiry)'
        : 'Download Your Offline License';
    }
    if (checkoutView) checkoutView.hidden = true;
    if (claimView) claimView.hidden = false;

    const loadingEl = document.getElementById('lic-claim-loading');
    const readyEl = document.getElementById('lic-claim-ready');
    const errorEl = document.getElementById('lic-claim-error');
    if (loadingEl) loadingEl.hidden = false;
    if (readyEl) readyEl.hidden = true;
    if (errorEl) errorEl.hidden = true;

    if (!modal.open && typeof modal.showModal === 'function') {
      modal.showModal();
    }

    let lastErr = '';
    for (let attempt = 0; attempt < 4; attempt++) {
      try {
        const res = await fetch(
          `${LICENSE_API_BASE}/claim?session_id=${encodeURIComponent(sessionId)}`,
          { method: 'GET', headers: { Accept: 'application/json, text/plain;q=0.9' } }
        );

        if (res.status === 202 && attempt < 3) {
          await new Promise((r) => setTimeout(r, 1500));
          continue;
        }

        const ctype = (res.headers.get('content-type') || '').toLowerCase();
        let token = '';
        let data = null;

        if (ctype.includes('application/json')) {
          data = await res.json();
          if (data?.status === 'pending' && attempt < 3) {
            await new Promise((r) => setTimeout(r, 1500));
            continue;
          }
          token = data?.token || data?.licenseKey || '';
        } else if (res.ok) {
          token = (await res.text()).trim();
        }

        if (res.ok && token) {
          claimedTokenValue = token.trim();
          const parsed = data?.payload || decodeKlemcadLicensePayload(claimedTokenValue) || {};
          const tierLabel = String(parsed.tier || 'pro').toUpperCase();
          const holder = parsed.holder_name || parsed.holder_email || '';
          const upgradeUntil = parsed.upgrade_until || '';
          const expiresNote = parsed.expires_at
            ? ` Test key expires at ${parsed.expires_at}.`
            : '';

          const headline = document.getElementById('lic-claim-headline');
          const metaEl = document.getElementById('lic-claim-meta');
          const tokenBox = document.getElementById('lic-claim-token-text');
          if (headline) {
            headline.textContent = holder
              ? `${tierLabel} license ready for ${holder}`
              : `Your ${tierLabel} offline license is ready`;
          }
          if (metaEl) {
            metaEl.textContent = upgradeUntil
              ? `Includes free upgrades through ${upgradeUntil} and perpetual fallback forever.${expiresNote}`
              : `Save klemcad.lic alongside your shop backups.${expiresNote}`;
          }
          if (tokenBox) tokenBox.textContent = claimedTokenValue;
          if (loadingEl) loadingEl.hidden = true;
          if (readyEl) readyEl.hidden = false;
          return;
        }

        lastErr = data?.error || `HTTP ${res.status}`;
        break;
      } catch (err) {
        lastErr = err?.message || 'Network unreachable';
        break;
      }
    }

    if (loadingEl) loadingEl.hidden = true;
    if (errorEl) {
      errorEl.hidden = false;
      errorEl.className = 'lic-status is-warn';
      const mailHref = `mailto:contact@klemcad.com?subject=${encodeURIComponent(`Claim klemcad.lic: ${sessionId}`)}`;
      errorEl.innerHTML =
        `<strong>Could not claim session <code>${escapeHtml(sessionId)}</code> from ${escapeHtml(LICENSE_API_BASE)}.</strong> ` +
        `(${escapeHtml(lastErr)}) Retry below or email <a href="${escapeHtml(mailHref)}">contact@klemcad.com</a>.` +
        `<div style="margin-block-start: 0.75rem;"><button type="button" class="btn btn-primary" id="lic-claim-retry-btn">Retry Claim</button></div>`;
      document.getElementById('lic-claim-retry-btn')?.addEventListener('click', () => runClaimFlow(sessionId));
    }
  }

  window.openKlemcadCheckout = openCheckout;

  const HASH_TO_PLAN = {
    '#buy-maker': 'maker',
    '#buy-pro': 'pro',
    '#buy-team': 'team',
    '#buy-upgrade': 'upgrade_pro',
  };

  function openCheckoutFromHash() {
    const plan = HASH_TO_PLAN[(window.location.hash || '').toLowerCase()];
    if (plan) openCheckout(plan);
  }

  const params = new URLSearchParams(window.location.search);
  const claimId =
    params.get('claim_session_id') ||
    (params.get('session_id')?.startsWith('cs_') ? params.get('session_id') : null);
  if (claimId) {
    runClaimFlow(claimId.trim());
  } else {
    openCheckoutFromHash();
  }
  window.addEventListener('hashchange', openCheckoutFromHash);
})();
