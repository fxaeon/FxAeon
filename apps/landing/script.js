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
  const resetMenu = () => {
    document.body.classList.remove("menu-open");
    opener.setAttribute("aria-expanded", "false");
  };
  const close = () => {
    menu.close();
    resetMenu();
  };
  menu.querySelector(".menu-close").addEventListener("click", close);
  menu
    .querySelectorAll("a")
    .forEach((link) => link.addEventListener("click", close));
  menu.addEventListener("close", () => {
    // Native dismissal also queues a close event, possibly after a new open.
    if (!menu.open) resetMenu();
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
  const cards = rail.querySelectorAll('.product-card');
  const choices = document.querySelectorAll('[data-product]');
  let current = 0;
  let productFrame = 0;
  let snapDistance;
  const step = () => snapDistance ??= cards[1].offsetLeft - cards[0].offsetLeft;
  const setProduct = index => {
    if (index === current) return;
    choices[current].setAttribute('aria-pressed', 'false');
    choices[index].setAttribute('aria-pressed', 'true');
    current = index;
  };
  const syncProduct = () => {
    // Intermediate cards must not replace a selection made with the buttons.
    if (productFrame || !mobileNavigation.matches) return;
    const nearest = Math.round(rail.scrollLeft / step());
    setProduct(Math.max(0, Math.min(cards.length - 1, nearest)));
  };
  const stopProductScroll = () => {
    cancelAnimationFrame(productFrame);
    productFrame = 0;
    delete rail.dataset.selecting;
  };
  const interruptProductScroll = () => {
    if (!productFrame) return;
    stopProductScroll();
    syncProduct();
  };
  const selectProduct = index => {
    if (!mobileNavigation.matches || (productFrame && current === index)) return;
    const from = rail.scrollLeft;
    const to = step() * index;
    setProduct(index);
    if (reducedMotion.matches || Math.abs(to - from) < 1) {
      stopProductScroll();
      rail.scrollTo({ left: to, behavior: 'instant' });
      return;
    }

    // Suspend snapping only while driving the rail. A new tap starts from
    // the current offset, and native gestures take over without a queued move.
    cancelAnimationFrame(productFrame);
    rail.dataset.selecting = '';
    const start = performance.now();
    const move = now => {
      const progress = Math.min(1, Math.max(0, (now - start) / 220));
      rail.scrollLeft = from + (to - from) * (1 - (1 - progress) ** 3);
      if (progress < 1) productFrame = requestAnimationFrame(move);
      else stopProductScroll();
    };
    productFrame = requestAnimationFrame(move);
  };
  choices.forEach((button, index) => button.addEventListener('click', () => selectProduct(index)));
  rail.addEventListener('scroll', syncProduct, { passive: true });
  for (const event of ['pointerdown', 'touchstart', 'wheel', 'keydown', 'focusin']) {
    rail.addEventListener(event, interruptProductScroll, { passive: true });
  }
  window.addEventListener('resize', () => {
    snapDistance = undefined;
    stopProductScroll();
    syncProduct();
  }, { passive: true });
  syncProduct();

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
      if (productFrame) {
        stopProductScroll();
        rail.scrollTo({ left: step() * current, behavior: 'instant' });
      }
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

})();
