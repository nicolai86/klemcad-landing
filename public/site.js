// Minimal progressive-enhancement script for KlemCAD responsive navigation
// and accessible scrollspy section highlighting.
// Zero dependencies, zero external requests. Without JS, the navbar stays cleanly
// collapsed with a native Popover API toggle button and native CSS scrollspy
// (:target-current) still highlights active sections where supported.
(() => {
  const header = document.querySelector(".site-header");
  const inner = header?.querySelector(".header-inner");
  const menu = document.getElementById("site-menu");
  if (!header || !inner || !menu) return;

  let lastCollapsedWidth = 0;

  function syncNavLayout(force = false) {
    const wasWide = header.classList.contains("is-wide");
    const currentWidth = header.getBoundingClientRect().width;

    // Avoid thrashing back to inline on every narrow shrink.
    if (!force && !wasWide && currentWidth <= lastCollapsedWidth) {
      return;
    }

    let wasOpen = false;
    if (!wasWide && typeof menu.showPopover === "function") {
      try {
        wasOpen = menu.matches(":popover-open");
      } catch {
        wasOpen = false;
      }
    }

    header.classList.add("is-measuring", "is-wide");
    menu.removeAttribute("popover");

    const fits = inner.scrollWidth <= inner.clientWidth;

    if (fits) {
      lastCollapsedWidth = 0;
    } else {
      header.classList.remove("is-wide");
      menu.setAttribute("popover", "auto");
      lastCollapsedWidth = currentWidth;
      if (wasOpen && typeof menu.showPopover === "function") {
        menu.showPopover();
      }
    }

    requestAnimationFrame(() => header.classList.remove("is-measuring"));
  }

  // Close collapsed popover cleanly when choosing an in-page anchor link.
  menu.addEventListener("click", (event) => {
    const link = event.target.closest("a[href^='#']");
    if (link && !header.classList.contains("is-wide") && typeof menu.hidePopover === "function") {
      try {
        menu.hidePopover();
      } catch {
        // Already closed or Popover API unavailable.
      }
    }
  });

  if (typeof ResizeObserver === "function") {
    const ro = new ResizeObserver(() => syncNavLayout());
    ro.observe(header);
    ro.observe(menu);
  } else {
    window.addEventListener("resize", () => syncNavLayout(true));
  }

  if (document.fonts?.ready) {
    document.fonts.ready.then(() => syncNavLayout(true));
  }

  syncNavLayout(true);

  // Scrollspy: mirror native CSS scroll-target-group (:target-current) to
  // aria-current where supported, and provide an IntersectionObserver fallback
  // for browsers without scroll-target-group (Safari, Firefox).
  const supportsScrollTargetGroup =
    typeof CSS !== "undefined" &&
    typeof CSS.supports === "function" &&
    CSS.supports("scroll-target-group", "auto");

  function attachScrollspy(container, isPopoverMenu = false) {
    if (!container) return;
    const links = Array.from(container.querySelectorAll("a[href^='#']"));
    if (links.length === 0) return;

    let lastAriaLink;
    function syncAriaCurrent(activeLink) {
      if (activeLink === lastAriaLink) return;
      lastAriaLink = activeLink;
      for (const link of links) {
        link.setAttribute("aria-current", link === activeLink ? "true" : "false");
      }
    }

    if (supportsScrollTargetGroup) {
      let ariaRaf = 0;

      const readNativeActive = () => {
        ariaRaf = 0;
        let currentLink = null;
        try {
          currentLink = container.querySelector("a:target-current");
        } catch {
          currentLink = null;
        }
        syncAriaCurrent(currentLink);
      };

      const scheduleNativeAriaSync = () => {
        if (ariaRaf) cancelAnimationFrame(ariaRaf);
        // Wait for post-scroll style recalc so :target-current reflects the final position.
        ariaRaf = requestAnimationFrame(() => {
          ariaRaf = requestAnimationFrame(readNativeActive);
        });
      };

      scheduleNativeAriaSync();
      document.addEventListener("scrollend", scheduleNativeAriaSync, { passive: true });
      window.addEventListener("hashchange", scheduleNativeAriaSync);
      if (isPopoverMenu) {
        container.addEventListener("toggle", scheduleNativeAriaSync);
      }
      return;
    }

    const tracked = links
      .map((link) => {
        const id = link.getAttribute("href")?.slice(1);
        const section = id ? document.getElementById(id) : null;
        return section ? { link, section } : null;
      })
      .filter(Boolean);

    if (tracked.length === 0) return;

    let currentActive;
    let rafPending = false;

    function resolveActiveLink() {
      const headerHeight = header.getBoundingClientRect().height;
      const doc = document.documentElement;

      if (window.scrollY > 0 && window.scrollY + window.innerHeight >= doc.scrollHeight - 4) {
        return tracked[tracked.length - 1].link;
      }

      const threshold = Math.max(headerHeight + 24, window.innerHeight * 0.25);
      let active = null;
      for (const item of tracked) {
        if (item.section.getBoundingClientRect().top <= threshold) {
          active = item.link;
        } else {
          break;
        }
      }
      return active;
    }

    function applyFallbackState() {
      rafPending = false;
      const nextActive = resolveActiveLink();
      if (nextActive === currentActive) return;
      currentActive = nextActive;
      for (const link of links) {
        link.classList.toggle("target-current", link === nextActive);
      }
      syncAriaCurrent(nextActive);
    }

    function scheduleSync() {
      if (rafPending) return;
      rafPending = true;
      requestAnimationFrame(applyFallbackState);
    }

    if (typeof IntersectionObserver === "function") {
      const observer = new IntersectionObserver(scheduleSync, {
        threshold: [0, 0.25, 0.5, 0.75, 1],
      });
      for (const item of tracked) {
        observer.observe(item.section);
      }
    }

    window.addEventListener("scroll", scheduleSync, { passive: true });
    window.addEventListener("resize", scheduleSync, { passive: true });
    window.addEventListener("hashchange", scheduleSync);
    applyFallbackState();
  }

  attachScrollspy(menu, true);
  attachScrollspy(document.querySelector(".tut-toc-list"), false);
})();
