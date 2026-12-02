// Inline isolated CSS string mirrored from ./venue-embed.css for Shadow DOM injection.
// Strictly scoped to :host and .ig-embed-* so styles never bleed into or from host pages.

export const VENUE_EMBED_CSS = `
:host {
  display: block;
  position: relative;
  isolation: isolate;
  contain: layout style;
  box-sizing: border-box;
  font-family: system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
  line-height: 1.4;
  color: var(--ig-text, #f5f5f5);
  background: var(--ig-bg, #050505);
}
.ig-embed-root,
.ig-embed-root *,
.ig-embed-root *::before,
.ig-embed-root *::after {
  box-sizing: border-box;
}
.ig-embed-root {
  position: relative;
  width: 100%;
  height: 100%;
  min-height: 280px;
  isolation: isolate;
  contain: layout style;
  overflow: hidden;
  background: var(--ig-bg, #050505);
  color: var(--ig-text, #f5f5f5);
  border: 1px solid var(--ig-border, rgba(163, 163, 163, 0.35));
  border-radius: var(--ig-radius, 2px);
  font-family: system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
  font-size: 12px;
  line-height: 1.4;
}
.ig-embed-canvas {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
}
.ig-embed-toolbar {
  position: absolute;
  top: 8px;
  left: 8px;
  z-index: 3;
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  align-items: center;
}
.ig-embed-btn {
  appearance: none;
  margin: 0;
  padding: 4px 8px;
  font: inherit;
  font-size: 11px;
  font-weight: 600;
  letter-spacing: 0.04em;
  text-transform: uppercase;
  color: var(--ig-text, #f5f5f5);
  background: var(--ig-bg, #050505);
  border: 1px solid var(--ig-border, rgba(163, 163, 163, 0.45));
  border-radius: 2px;
  cursor: pointer;
}
.ig-embed-btn[aria-pressed='true'] {
  background: var(--ig-primary, #f5f5f5);
  color: var(--ig-bg, #050505);
  border-color: var(--ig-primary, #f5f5f5);
}
.ig-embed-legend {
  position: absolute;
  left: 8px;
  bottom: 8px;
  z-index: 2;
  max-width: min(340px, calc(100% - 16px));
  padding: 8px 10px;
  background: rgba(5, 5, 5, 0.92);
  color: var(--ig-text, #f5f5f5);
  border: 1px solid var(--ig-border, rgba(163, 163, 163, 0.35));
  font-size: 12px;
  line-height: 1.4;
}
.ig-embed-credit {
  margin-top: 4px;
  color: var(--ig-muted, #a3a3a3);
  font-size: 11px;
}
.ig-embed-notice {
  display: block;
  margin-bottom: 4px;
  padding: 4px 6px;
  background: rgba(127, 29, 29, 0.88);
  color: #ffffff;
  font-weight: 600;
}
.ig-embed-status {
  padding: 16px;
  color: var(--ig-text, #f5f5f5);
}
`;
