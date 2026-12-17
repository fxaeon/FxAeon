import { LANDING_MARKET_DATA_EVENT, startLandingMarketData } from './market-data-client.mjs';

/* Illustrative USD scenarios only. No wallet requests or executable quotes. */
(() => {
  const MAX_AGE_MS = 5 * 60_000;
  const METRICS = ['fxSaveTvlUsd', 'fxSaveApy', 'ethUsd'];
  const dollars = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const amounts = new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 });
  const ethAmounts = new Intl.NumberFormat('en-US', { maximumFractionDigits: 6 });
  const compactDollars = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', notation: 'compact', maximumFractionDigits: 2 });
  const clock = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'UTC' });
  const money = value => !Number.isFinite(value) ? '—' : dollars.format(value);
  const compactMoney = value => value < 10_000 ? money(value) : compactDollars.format(value);
  const validAmount = text => {
    const value = text.trim();
    if (!/^(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d{0,2})?$/.test(value)) return null;
    const number = Number(value.replaceAll(',', ''));
    return Number.isFinite(number) && number >= 1 && number <= 1_000_000 ? number : null;
  };
  const freshMetric = (metric, key, now) => {
    if (!metric || metric.status !== 'fresh' || !Number.isFinite(metric.value)) return null;
    if (key === 'ethUsd' ? metric.value <= 0 : metric.value < 0) return null;
    // Every source here, prices included, is as current as its fetch.
    const observedAt = metric.fetchedAt;
    if (!Number.isFinite(observedAt) || observedAt <= 0 || observedAt > now + 120_000 || now - observedAt >= MAX_AGE_MS) return null;
    return metric.value;
  };

  const input = document.getElementById('dollar-amount');
  const calculator = document.querySelector('[data-dollar-calculator]');
  const leverageInput = document.getElementById('example-leverage');
  if (!input || !calculator || !leverageInput) return;
  let snapshot;
  let selected = 'earn';
  let refreshingData = false;
  let expiryTimer;
  const refreshButton = document.querySelector('[data-market-refresh]');
  const tabs = Array.from(document.querySelectorAll('[data-outcome-tab]'));
  const tabList = document.querySelector('.outcome-tabs');
  const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)');
  let frameAnimation = null;
  let panelAnimation = null;
  const cancelMotion = () => {
    frameAnimation?.cancel();
    panelAnimation?.cancel();
    frameAnimation = null;
    panelAnimation = null;
  };
  reducedMotion?.addEventListener?.('change', event => { if (event.matches) cancelMotion(); });
  const presets = Array.from(document.querySelectorAll('[data-dollar-preset]'));
  const setText = (node, value) => {
    if (node.textContent !== value) node.textContent = value;
  };
  const marketLabels = document.querySelectorAll('[data-market-value]');
  const earnResults = calculator.querySelectorAll('[data-earn-result], [data-earn-projection], [data-earn-caption]');
  const availability = calculator.querySelector('[data-earn-availability]');
  const earnProjection = calculator.querySelector('[data-earn-projection]');
  const earnGain = calculator.querySelector('[data-earn-gain]');
  const earnStatus = availability.querySelector('[data-earn-status]');
  const earnDeposit = calculator.querySelector('[data-earn-deposit]');
  const borrowCollateral = calculator.querySelector('[data-borrow-collateral]');
  const borrowOutput = calculator.querySelector('[data-borrow-output]');
  const earnCaption = calculator.querySelector('[data-earn-caption]');
  const apyChecked = calculator.querySelector('[data-earn-checked]');
  const checked = calculator.querySelector('[data-trade-checked]');
  const conversion = calculator.querySelector('[data-trade-units]');
  const leverageValue = document.getElementById('leverage-value');
  const amountError = document.getElementById('amount-error');
  const exposureValue = calculator.querySelector('[data-trade-exposure]');
  const gain = calculator.querySelector('[data-trade-up]');
  const loss = calculator.querySelector('[data-trade-down]');
  const gainPercent = calculator.querySelector('[data-trade-up-percent]');
  const lossPercent = calculator.querySelector('[data-trade-down-percent]');
  const values = {};
  let amount;

  // A slider drag only changes exposure, its ETH equivalent and the two scenarios.
  const renderTrade = () => {
    const leverage = leverageInput.valueAsNumber;
    const multiple = amounts.format(leverage);
    const leverageLabel = multiple + '×';
    const exposure = amount === null ? null : amount * leverage;
    const effect = exposure === null ? null : exposure * .1;
    const percent = amounts.format(leverage * 10) + '% of starting value';
    const units = exposure !== null && values.ethUsd !== null ? exposure / values.ethUsd : null;
    const waiting = snapshot?.ethUsd?.status === 'loading';

    setText(leverageValue, leverageLabel);
    leverageInput.setAttribute('aria-valuetext', multiple + ' times leverage');
    leverageInput.style.setProperty('--range-fill', ((leverage - 1.1) / (5 - 1.1) * 100) + '%');
    setText(exposureValue, money(exposure));
    const change = money(effect);
    setText(gain, effect === null ? '—' : '+' + change);
    setText(loss, effect === null ? '—' : '−' + change);
    setText(gainPercent, '+' + percent);
    setText(lossPercent, '−' + percent);

    checked.toggleAttribute('hidden', units === null);
    checked.parentElement.toggleAttribute('hidden', units === null);
    conversion.toggleAttribute('data-missing', amount !== null && waiting);
    if (amount !== null && units === null && !waiting) {
      const calculation = leverageLabel + ' on ' + money(amount);
      setText(conversion, calculation);
      conversion.setAttribute('aria-label', calculation + ' · fresh ETH price unavailable');
      return;
    }
    conversion.removeAttribute('aria-label');
    if (amount === null) setText(conversion, 'Enter an amount');
    else if (waiting) setText(conversion, 'ETH price loading');
    else setText(conversion, '≈ ' + ethAmounts.format(units) + ' ETH at ' + money(values.ethUsd) + ' / ETH');
  };

  const renderEarn = () => {
    const apy = values.fxSaveApy;
    // Round the earnings once so the displayed deposit and gain add up to the total.
    const depositCents = amount === null ? null : Math.round(amount * 100);
    const gainCents = depositCents === null || apy === null ? null : Math.round(depositCents * apy / 100);
    const projection = gainCents === null ? null : (depositCents + gainCents) / 100;
    const waiting = snapshot?.fxSaveApy?.status === 'loading';
    const missingRate = amount !== null && !waiting && projection === null;
    const showResults = projection !== null || missingRate;
    setText(earnProjection, money(projection));
    setText(earnGain, gainCents === null ? '—' : '+' + money(gainCents / 100));
    if (missingRate) earnProjection.setAttribute('aria-label', 'Live APY unavailable');
    else earnProjection.removeAttribute('aria-label');
    earnResults.forEach(node => node.toggleAttribute('hidden', !showResults));
    availability.toggleAttribute('hidden', showResults);
    availability.toggleAttribute('data-missing', amount !== null && waiting);
    if (!showResults) setText(earnStatus, amount === null ? 'Enter a starting value' : 'Loading current APY…');
  };

  const renderAmount = () => {
    amount = validAmount(input.value);
    const incomplete = document.activeElement === input && /^0*\.?$/.test(input.value.trim());
    const showError = amount === null && !incomplete;
    input.setAttribute('aria-invalid', String(showError));
    input.setAttribute('aria-describedby', showError ? 'amount-context amount-error' : 'amount-context');
    amountError.hidden = !showError;
    presets.forEach(button => button.setAttribute('aria-pressed', String(amount === Number(button.dataset.dollarPreset))));
    const deposit = money(amount);
    setText(earnDeposit, deposit);
    setText(borrowCollateral, deposit);
    setText(borrowOutput, money(amount === null ? null : amount * .5));
    renderEarn();
    renderTrade();
  };

  const renderRefresh = () => {
    const checkingData = refreshingData || snapshot?.status === 'loading';
    const unavailable = METRICS.some(key => values[key] === null && snapshot?.[key]?.status !== 'loading');
    refreshButton.hidden = !unavailable && !refreshingData;
    refreshButton.disabled = checkingData;
    refreshButton.setAttribute('aria-busy', String(checkingData));
    setText(refreshButton, checkingData ? 'Checking live data…' : 'Retry live data');
  };

  // Recheck the feed on publication and at the first expiry, independent of form edits.
  const renderMarket = () => {
    const now = Date.now();
    let expiresAt = Infinity;
    for (const key of METRICS) {
      values[key] = freshMetric(snapshot?.[key], key, now);
      if (values[key] !== null) expiresAt = Math.min(expiresAt, snapshot[key].fetchedAt + MAX_AGE_MS);
    }
    clearTimeout(expiryTimer);
    if (Number.isFinite(expiresAt)) expiryTimer = setTimeout(renderMarket, expiresAt - now);
    renderRefresh();
    for (const node of marketLabels) {
      const key = node.dataset.marketValue;
      const value = values[key];
      const metric = snapshot?.[key];
      const source = metric?.source === 'aladdin' ? 'Aladdin' : null;
      const timestamp = value === null ? null : clock.format(metric.fetchedAt) + ' UTC';
      node.title = [source, timestamp && 'Checked ' + timestamp].filter(Boolean).join(' · ');
      setText(node, value === null ? '—' : key === 'fxSaveApy' ? amounts.format(value) + '%' : compactMoney(value));
    }
    const apy = values.fxSaveApy;
    apyChecked.hidden = apy === null;
    setText(apyChecked, apy === null ? '' : 'APY checked ' + clock.format(snapshot.fxSaveApy.fetchedAt) + ' UTC');
    setText(earnCaption, apy === null ? '' : 'At ' + amounts.format(apy) + '% APY, unchanged for 1 year');
    setText(checked, values.ethUsd === null ? '' : 'Checked ' + clock.format(snapshot.ethUsd.fetchedAt) + ' UTC');
    renderAmount();
  };
  const selectTab = (name, focus = false) => {
    if (selected === name) {
      if (focus) tabs.find(tab => tab.dataset.outcomeTab === name)?.focus();
      return;
    }
    const previous = selected;
    const animate = !reducedMotion?.matches && typeof calculator.animate === 'function';
    // Capture the current animated height before interrupting a previous switch.
    const fromHeight = animate ? getComputedStyle(calculator).height : null;
    cancelMotion();
    selected = name;
    tabList.dataset.active = selected;
    let activePanel = null;
    tabs.forEach(tab => {
      const active = tab.dataset.outcomeTab === selected;
      tab.setAttribute('aria-selected', String(active));
      tab.tabIndex = active ? 0 : -1;
      const panel = document.getElementById(tab.getAttribute('aria-controls'));
      if (panel) {
        panel.hidden = !active;
        if (active) activePanel = panel;
      }
      if (active && focus) tab.focus();
    });
    if (animate) {
      const toHeight = getComputedStyle(calculator).height;
      frameAnimation = calculator.animate([{ height: fromHeight }, { height: toHeight }], { duration: 260, easing: 'ease-out' });
      frameAnimation.onfinish = () => { frameAnimation = null; };
      if (activePanel && typeof activePanel.animate === 'function') {
        const direction = tabs.findIndex(tab => tab.dataset.outcomeTab === name) > tabs.findIndex(tab => tab.dataset.outcomeTab === previous) ? 1 : -1;
        panelAnimation = activePanel.animate(
          [{ opacity: 0, transform: `translateX(${direction * 12}px)` }, { opacity: 1, transform: 'translateX(0)' }],
          { duration: 180, easing: 'ease-out' }
        );
        panelAnimation.onfinish = () => { panelAnimation = null; };
      }
    }
  };
  tabs.forEach((tab, index) => {
    tab.addEventListener('click', () => selectTab(tab.dataset.outcomeTab));
    tab.addEventListener('keydown', event => {
      if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
      event.preventDefault();
      const next = event.key === 'Home' ? 0 : event.key === 'End' ? tabs.length - 1 : (index + (event.key === 'ArrowLeft' ? -1 : 1) + tabs.length) % tabs.length;
      selectTab(tabs[next].dataset.outcomeTab, true);
    });
  });
  input.addEventListener('beforeinput', () => {
    // Grouping is for display. Keep the selection anchored to the same digits while editing.
    const text = input.value;
    if (input.selectionStart === 0 && input.selectionEnd === text.length) return;
    if (text.includes(',') && validAmount(text) !== null) {
      const offset = end => text.slice(0, end).replaceAll(',', '').length;
      const start = offset(input.selectionStart);
      const end = offset(input.selectionEnd);
      input.value = text.replaceAll(',', '');
      input.setSelectionRange(start, end);
    }
  });
  input.addEventListener('input', renderAmount);
  input.addEventListener('blur', () => {
    const value = validAmount(input.value);
    if (value !== null) input.value = amounts.format(value);
    renderAmount();
  });
  presets.forEach(button => button.addEventListener('click', () => {
    input.value = amounts.format(Number(button.dataset.dollarPreset));
    renderAmount();
  }));
  leverageInput.addEventListener('input', renderTrade);
  window.addEventListener(LANDING_MARKET_DATA_EVENT, event => {
    snapshot = event.detail;
    renderMarket();
  });
  window.addEventListener('pageshow', event => {
    if (event.persisted) renderMarket();
  });
  // The client publishes loading synchronously, then handles retries, timeout and tab resume.
  const marketData = startLandingMarketData();
  refreshButton.addEventListener('click', async () => {
    if (refreshingData) return;
    refreshingData = true;
    renderRefresh();
    try {
      await marketData.refresh();
    } finally {
      refreshingData = false;
      renderRefresh();
    }
  });
})();
