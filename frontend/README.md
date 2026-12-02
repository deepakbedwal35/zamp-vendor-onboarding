# frontend

The React app: the public landing page, the AP queue, the run detail view, the vendor
view, the registers and settings.

Light and dark come from one set of colour tokens in `index.css`, so no component has a
theme variant of its own. Status colour is never the only signal — every badge carries
an icon and words.

```bash
npm run dev     # :5173, proxying /api to :4000
npm run build
npm test
```
