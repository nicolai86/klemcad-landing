// Minimal progressive-enhancement script for KlemCAD responsive navigation.
// Zero dependencies, zero external requests. Without JS, the navbar stays cleanly
// collapsed with a native Popover API toggle button.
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
})();
