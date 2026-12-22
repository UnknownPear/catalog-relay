# Catalog Relay

Preview changes from two supplier feeds before updating a storefront. The sample includes a kettle that changed price, a sold-out variant and two suppliers that disagree about the same cup.

![Feed inspector with create, update, skip and review decisions](preview.png)

## Try it

Run `python3 -m http.server 8000 --bind 127.0.0.1` from this directory and open [localhost:8000](http://127.0.0.1:8000). No build or API key is required. Run the unit tests with `node --test relay.test.mjs` on Node 22+.

Start with **Search audit**. A shopper wants an ink-colored item under $65. Expand NOVA. Its glass carafe is in stock and its ink carafe is sold out. A flattened index advertises the family even though no single variant qualifies. Change the color to glass and inspect the winning SKU. The audit overlays accepted writes on the baseline, preserving held records.

1. Select **Review**. Both M-23 rows are held because the suppliers report different stock.
2. Open **Edit feed**, change the studio stock for M-23 from 8 to 3 and run the checks.
3. The two rows now produce one create and one skip. Export the changes to download a JSON array of complete upserts.

## Input contract

Paste a JSON object containing a trusted `current` array and a partial `feed` array. See [sample.mjs](sample.mjs) for a complete fixture. The suppliers are fictional.

| Format | SKU / parent | Display fields | Price in USD | Quantity |
| --- | --- | --- | --- | --- |
| Current | sku / product | title, color | priceCents, integer | stock |
| source = studio | sku / product | title, color | usd, decimal string | stock |
| source = depot | code / family | name, finish | cents, integer | available |

SKUs are case-insensitive within a shared namespace. One product can have many variants. Blank or invalid identifiers are rejected. A bad baseline stops the batch. An invalid feed row with a recognizable SKU blocks all changes to that SKU. An absent SKU never implies deletion.

## Integration boundary

[reconcile](relay.mjs) returns the upserts, per-row decisions and available color counts for the changed variants only. Applying the upserts to a copy of the baseline and replaying the same feed produces no further writes. Prices use integer cents. Quantities are absolute snapshots, never increments.

The UI processes up to 10,000 combined rows in memory and makes no outbound requests. Filtering affects the preview only. A production importer would still need an authenticated write path and a catalog version check before committing the plan.
