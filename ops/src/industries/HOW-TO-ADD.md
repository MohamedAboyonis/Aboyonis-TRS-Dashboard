# Industry packs: how to add a field of work

An industry pack is one JSON file in this folder. The app has one shared core; a pack only changes:

- **words** (e.g. Rig → Site, WBS → Project code, Job → Work order), in Arabic and English, in the office app and the technician app;
- **menu pages** shown by default (the server's permissions never depend on the pack);
- **starting lists** for a new company (skills, certificate types, toolbox-talk templates, size / priority values);
- **fictional demo data** (company, site names, equipment, notes) for the "Show demo data for this field" button and for screenshots.

No code change is needed to add a field: `node ops/build.mjs` inlines every `*.json` file here into `ops/ops.html`.

## Steps

1. Copy `generic.json` to `<id>.json`. The `id` must match the file name: lower case, digits and `-` (e.g. `logistics`).
2. Fill in `name`, `desc` (two short lines) and `tagline`, each with `en` and `ar`; pick an `icon` (one emoji) and an `order`.
3. List the menu pages in `modules`. Allowed: `dashboard smart notif wbs pob timesheet approvals summary analytics people crew clients finance payroll whatsapp io equipment workshop hse settings`. Dashboard, notifications and settings are always shown.
4. Set `terms`: the words that replace the app's own words. The keys are `rig`, `wbs`, `pob`, `job`, `crew` and `client`. Each key takes `one` and `many` per language:
   ```json
   "terms": { "rig": { "en": { "one": "Site", "many": "Sites" }, "ar": { "one": "موقع", "many": "مواقع" } } }
   ```
   - English matches whole words (Rig, rigs, WBS…) and keeps the capital letter.
   - Arabic matches the stem with ال / لل / بال / وال and the plural ات (حفار، الحفار، الحفارات، للحفار).
   - Keep Arabic words of the **same gender** as the original (حفار and موقع are both masculine): adjectives in the sentences are not changed.
   - Leave Arabic `job` and `crew` alone unless you check the sentences: مهمة / طاقم fit most fields.
5. Use `strings` for single sentences that read badly after a word swap, or that are specific to oil & gas: `strings.ui` uses keys from `I18N` in `ops/src/core.js`, `strings.field` uses keys from `ops/src/field-i18n.json`. Keep every `{placeholder}` of the original sentence. The tests check this.
6. Fill in `defaults` (lists added to a new company) and `subIndustries` (optional specialities, each may add `skills`).
7. Mark anything that a person from the field has not checked yet:
   - `"review": "needs-domain-expert"` on a speciality;
   - `defaults.review` with one note per list.

   The app then shows "Starting lists for this field are a draft" in Settings.
8. Add `demo` with **fictional** names only: no real companies, people, logos or places that identify a real customer.
9. Run `npm run test:ops`. `ops/tests/industry.test.mjs` checks every pack. It looks for missing translations, unknown pages or string keys, lost placeholders, leftover rig / WBS / POB words, doubled words and real company names.

## Rules that keep existing companies safe

- A company with no `industry` is Oil & Gas, and the Oil & Gas pack has no word changes. Companies saved before packs see exactly the same app.
- Applying or changing a pack only **adds** to lists. A stock list is replaced only for a brand-new, empty company. Jobs, people, timesheets and records are never touched.
- Only an admin changes the field (`company/save` is admin-only on the server). The cloud stores it in `ops_companies.industry` / `sub_industry` (migration `20261226120000_ops_industry.sql`, default `oil-gas`).

## Fields in a pack file

| Field | Required | Meaning |
|---|---|---|
| `id`, `version`, `order`, `icon` | yes | identity; `order` sorts the onboarding cards |
| `name`, `desc`, `tagline` | yes | `{ "en": "", "ar": "" }` |
| `subIndustries` | no | `[{ "id", "name": {en, ar}, "skills": [], "review"? }]` |
| `modules` | yes | menu pages shown by default |
| `terms` | no | word swaps (see step 4) |
| `strings` | no | `{ "ui": { key: {en, ar} }, "field": { key: {en, ar} } }` |
| `defaults` | no | `sizes`, `skills`, `crewCertKinds`, `tbmTemplates`, `review` |
| `kpis`, `compliance`, `reports` | no | notes for the product page and review; not used by the app yet |
| `demo` | no | `company`, `sites[{code,en,ar}]`, `positions`, `equipment`, `notes`, `safety` |
