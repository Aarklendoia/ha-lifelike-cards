import { css } from "lit";

/** Look shared by all cards: same buttons, same chips, same headings. */
export const baseStyles = css`
  :host {
    --mc-accent: var(--primary-color, #03a9f4);
    --mc-soft: color-mix(in srgb, var(--primary-text-color, #212121) 6%, transparent);
    --mc-line: var(--divider-color, rgba(0, 0, 0, 0.12));
    --mc-ok: var(--success-color, #43a047);
    --mc-warn: var(--warning-color, #f0a030);
    --mc-err: var(--error-color, #e53935);
    --mc-radius: 14px;
    display: block;
  }
  ha-card { padding: 16px; container-type: inline-size; overflow: hidden; }
  button, select { font: inherit; color: inherit; }
  button:focus-visible, select:focus-visible, summary:focus-visible { outline: 2px solid var(--mc-accent); outline-offset: 2px; }
  .btn {
    display: inline-flex; align-items: center; justify-content: center; gap: 8px;
    min-height: 44px; padding: 0 16px; box-sizing: border-box;
    border: 0; border-radius: 12px; background: var(--mc-soft); font-weight: 500; cursor: pointer;
  }
  .btn:hover { background: color-mix(in srgb, var(--primary-text-color, #212121) 11%, transparent); }
  .btn.primary { background: var(--mc-accent); color: var(--text-primary-color, #fff); }
  .btn.primary:hover { filter: brightness(1.07); }
  .btn[disabled] { opacity: 0.45; cursor: default; }
  .btn.icon { width: 44px; padding: 0; flex: none; }
  .btn.on { color: var(--mc-accent); background: color-mix(in srgb, var(--mc-accent) 16%, transparent); }
  .seg { display: flex; background: var(--mc-soft); border-radius: 12px; padding: 3px; gap: 2px; }
  .seg button {
    flex: 1; min-height: 38px; padding: 0 12px; border: 0; border-radius: 9px; background: none; cursor: pointer;
    display: inline-flex; align-items: center; justify-content: center; gap: 6px; white-space: nowrap;
  }
  .seg button[aria-pressed="true"] { background: var(--card-background-color, #fff); color: var(--mc-accent); font-weight: 600; box-shadow: 0 1px 3px rgba(0, 0, 0, 0.18); }
  .chip {
    display: inline-flex; align-items: center; gap: 6px; padding: 5px 12px 5px 8px; border: 0; border-radius: 999px;
    background: var(--mc-soft); font-size: 14px; cursor: pointer;
  }
  .chip ha-icon { --mdc-icon-size: 18px; }
  .chip.warn { background: color-mix(in srgb, var(--mc-warn) 20%, transparent); }
  .chip.warn ha-icon { color: var(--mc-warn); }
  .chip.err { background: color-mix(in srgb, var(--mc-err) 18%, transparent); }
  .chip.err ha-icon { color: var(--mc-err); }
  h3 { margin: 0 0 8px; font-size: 15px; font-weight: 600; }
  .muted { color: var(--secondary-text-color, #727272); }
`;
