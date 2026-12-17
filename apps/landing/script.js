(() => {
  const root = document.documentElement;
  root.dataset.js = "true";
  try {
    localStorage.removeItem("fxaeon-theme");
    localStorage.removeItem("fxaeon-motion");
  } catch {
    /* Storage is optional. */
  }
  const menu = document.querySelector(".site-menu");
  const opener = document.querySelector(".menu-toggle");
  opener.addEventListener("click", () => {
    menu.showModal();
    document.body.classList.add("menu-open");
    opener.setAttribute("aria-expanded", "true");
  });
  const close = () => menu.close();
  menu.querySelector(".menu-close").addEventListener("click", close);
  menu
    .querySelectorAll("a")
    .forEach((link) => link.addEventListener("click", close));
  menu.addEventListener("close", () => {
    document.body.classList.remove("menu-open");
    opener.setAttribute("aria-expanded", "false");
  });
  // A modal opened on a phone must not obscure the desktop navigation after
  // rotating a tablet, zooming out, or widening a browser window.
  const mobileNavigation = window.matchMedia("(max-width: 760px)");
  mobileNavigation.addEventListener("change", () => {
    if (!mobileNavigation.matches && menu.open) {
      close();
      document.querySelector(".nav-links a").focus({ preventScroll: true });
    }
  });
  document.getElementById("year").textContent = String(
    new Date().getFullYear(),
  );
  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
  const rail = document.querySelector('.product-grid');
  let revealObserver;
  const showImmediately = (element) => {
    revealObserver?.unobserve(element);
    delete element.dataset.reveal;
  };
  const applyMotion = () => {
    root.dataset.motion = reducedMotion.matches ? "off" : "on";
    if (reducedMotion.matches) {
      revealObserver?.disconnect();
      document.querySelectorAll('[data-reveal]').forEach(showImmediately);
      if (rail.scrollLeft) rail.scrollTo({ left: rail.scrollLeft, behavior: 'instant' });
    }
  };
  applyMotion();
  reducedMotion.addEventListener("change", applyMotion);

  // Content starts visible. Motion is an enhancement, never a loading gate.
  if (!reducedMotion.matches && typeof IntersectionObserver === "function") {
    revealObserver = new IntersectionObserver((entries) => {
      for (const { target, isIntersecting } of entries) {
        if (!isIntersecting || target.dataset.reveal !== 'waiting') continue;
        revealObserver.unobserve(target);
        target.dataset.reveal = 'entered';
      }
    }, { threshold: 0.06 });
    const sections = document.querySelectorAll('.section-head, .product-grid, .calculator-controls, .outcome-frame, .telegram-copy, .telegram-visual');
    const belowFold = [...sections].filter(element => element.getBoundingClientRect().top >= innerHeight);
    for (const element of belowFold) {
      revealObserver.observe(element);
      element.dataset.reveal = "waiting";
    }
    document.addEventListener("focusin", (event) => {
      const section = event.target.closest?.('[data-reveal]');
      if (section) showImmediately(section);
    });
    document.addEventListener("animationend", (event) => {
      if (event.animationName === "enter") showImmediately(event.target);
    });
  }

  const cards = rail.querySelectorAll('.product-card');
  const choices = document.querySelectorAll('[data-product]');
  let current = 0;
  let scrollFrame = 0;
  // The snap distance is constant during a swipe. Measure once per width.
  let snapDistance;
  const step = () => snapDistance ??= cards[1].offsetLeft - cards[0].offsetLeft;
  const syncProduct = () => {
    scrollFrame = 0;
    if (!mobileNavigation.matches) return;
    const nearest = Math.max(0, Math.min(cards.length - 1, Math.round(rail.scrollLeft / step())));
    if (current === nearest) return;
    choices[current].setAttribute('aria-pressed', 'false');
    choices[nearest].setAttribute('aria-pressed', 'true');
    current = nearest;
  };
  const queueProductSync = () => { if (!scrollFrame) scrollFrame = requestAnimationFrame(syncProduct); };
  rail.addEventListener('scroll', queueProductSync, { passive: true });
  window.addEventListener('resize', () => {
    snapDistance = undefined;
    queueProductSync();
  }, { passive: true });
  choices.forEach((button, index) => button.addEventListener('click', () => {
    rail.scrollTo({ left: step() * index, behavior: reducedMotion.matches ? 'instant' : 'smooth' });
  }));
  if (mobileNavigation.matches && rail.scrollLeft) syncProduct();
})();
