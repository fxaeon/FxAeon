import { subscribeStartupMarket } from './fxSaveMarketSubscription';
import { formatVaultUsd } from './formatVaultUsd';

// Only the shadow tree is owned by this element. Its light DOM is React's
// original figure/skeleton, also visible when JavaScript is unavailable.
if (/^\/earn\/?$/.test(location.pathname) && window.customElements && !customElements.get('fx-earn-figure')) {
  class EarnFigure extends HTMLElement {
    private readonly surface = this.attachShadow({ mode: 'open' });
    private readonly fallback = document.createElement('slot');
    private unsubscribe?: () => void;

    connectedCallback() {
      this.unsubscribe = subscribeStartupMarket(quote => {
        const apy = this.getAttribute('data-figure') === 'apy';
        const value = apy ? quote && `${quote.apy.toFixed(2)}%`
          : quote?.tvlUsd !== undefined ? formatVaultUsd(quote.tvlUsd) : null;
        this.surface.replaceChildren(value ?? this.fallback);
      });
    }

    disconnectedCallback() {
      this.unsubscribe?.();
    }
  }
  customElements.define('fx-earn-figure', EarnFigure);
}
