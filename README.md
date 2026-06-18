# webagent

TypeScript runtime for AI-driven web automation, paired with the `webschema`
contract crate.

```
webagent/
├── dom-address/    DomAgent — typed, map-validated interaction protocol
│                   (load DDAS map → discover elements by stable ID →
│                    click / fill / select / check / wait)
└── browser-sdk/    CdpClient, Page, Locator, Element — CDP driver
                    primitives that DomAgent dispatches to
```

`webagent` consumes the address contract defined in `webschema`
(`address.schema.json`, `ElementAddress`, `SlotAddress`, `AddressLayer`),
then drives a real browser via Chrome DevTools Protocol.

Imports inside this feature use relative paths between modules. Downstream
consumers can configure path aliases pointing at `dom-address/src/index.ts`
and `browser-sdk/index.ts`.
