# webagent

TypeScript runtime for AI-driven web automation.

```
webagent/
├── dom-agent/      DomAgent — browser-capable agent composing
│                   @sweengineeringlabs/ddas's DefaultDomProcessor
│                   (load DDAS map → discover elements by stable ID →
│                    click / fill / select / check / hover / focus / assert)
└── browser-sdk/    CdpClient, Page, Locator, Element — CDP driver
                    primitives that DomAgent dispatches to
```

`DomAgent` (`dom-agent/src/agent.ts`) drives a real browser via Chrome
DevTools Protocol, resolving elements by the `data-ddas-id` attribute the
`ddas` map declares for them (`@sweengineeringlabs/ddas`).

Imports inside this feature use relative paths between modules. Downstream
consumers can configure path aliases pointing at `dom-agent/src/index.ts`
and `browser-sdk/index.ts`.

## Shadow DOM support

`data-ddas-id` resolution — used by `DomAgent.click/fill/select/check/
assert/hover/focus` and by `Locator.forId` — pierces **open** shadow roots,
at any nesting depth: if a plain query for the id misses, it falls back to
recursing through `element.shadowRoot` on every element in the light DOM
(then repeats inside each shadow root it finds). This lets `DomAgent` act on
elements rendered by a shadow-mode `justweb` component (opt-in via
`dom.customElement.shadowRoot: true`, see justweb ADR-0016) exactly as it
would on a light-DOM element — the `data-ddas-id` stamping is unchanged,
only where it can be found gets fixed.

**Closed-mode shadow roots (`mode: 'closed'`) are not, and cannot be,
supported.** `element.shadowRoot` is `null` for a closed root from outside
JS — there is no platform-level way to reach into one, CDP included. In
practice this is moot: justweb's ADR-0016 only ever emits `mode: 'open'`.

This resolution fallback lives in `browser-sdk/shadow_query.ts`
(`shadowPiercingQueryExpr` / `shadowPiercingQueryAllExpr`) and backs:
- every `Element` (`browser-sdk/element.ts`) action/property method, and
  `CdpClient.getBoundingRect` (so `click`/`hover` work, not just lookups)
- `Page.querySelector` (`browser-sdk/page.ts`), and by extension
  `DomAgent`'s `select`/`check`/`assert`/`scanLiveDomTypes`
- `Locator.resolve()`'s no-filter case and `Locator.count()` — i.e.
  `Locator.forId`, which every DDAS id lookup uses

**Not shadow-aware, by design** — none of these are reachable from
`DomAgent`'s `data-ddas-id` action surface, and each would need a
materially different fix than the query swap above:
- `Locator`'s filtered/complex case (`.filterHasText()`, `.nth()`,
  `.last()`, `.visible()`) — DDAS id lookups never chain filters
- `Page.querySelectorAll` — reconstructs results via `:nth-of-type` on the
  original selector, which can't address a shadow-nested match
- `Element.setInputFiles`'s CDP-native `DOM.setFileInputFiles` path — needs
  `DOM.resolveNode`, not a JS query
- `Page.queryShadow` — a separate, pre-existing opt-in API for callers who
  already know the shadow host path (`'host >>> inner'` syntax); unrelated
  to `data-ddas-id` resolution
