# BladeVault documentation

**A sharp, local-first knife collection manager.** Catalog your knives, showcase them in Studio, compare them side by side, and keep your collection data under your own control.

![BladeVault collection view with Smart Collections, model-family browsing, and configurable knife cards](images/collection.png)

## Start here

| I want to                                                | Go to                                                                      |
| -------------------------------------------------------- | -------------------------------------------------------------------------- |
| Get running in a few minutes                             | [Quickstart](quickstart.md)                                                |
| Run it as a container                                    | [Docker and Podman](installation/docker.md)                                |
| Run it on Kubernetes                                     | [Kubernetes with Helm](installation/helm.md)                               |
| Use the desktop app                                      | [Desktop app](installation/desktop.md)                                     |
| Build and run from source                                | [Run from source](installation/from-source.md)                             |
| Learn the collection, comparison, and insights workflows | [Organize your collection](guides/collection.md)                           |
| Log cleaning, sharpening, or other care                  | [Maintenance](guides/log-maintenance.md)                                   |
| Log the knives in my pocket every day                    | [Carry](guides/carry.md)                                                   |
| Keep a list of knives to buy and spot deals              | [Wishlist](guides/wishlist.md)                                             |
| Watch store prices and get price-drop alerts             | [Price Drops quickstart](guides/price-drops-quickstart.md)                 |
| Ask questions about my collection and prices             | [Chat](guides/chat.md)                                                     |
| Find gaps or inconsistent values in my records           | [Improve collection data quality](guides/improve-data-quality.md)          |
| Back up the vault or restore a saved copy                | [Back up and restore your vault](guides/back-up-and-restore-your-vault.md) |
| Connect an AI client to my collection                    | [MCP](reference/mcp.md)                                                    |
| Find my data, back it up, or lock the app                | [Your data](reference/data.md)                                             |
| Back up to Google Drive                                  | [Cloud backup](reference/cloud-backup.md)                                  |
| Look up a setting and its default                        | [Settings](reference/settings.md)                                          |
| Fix a problem or find a quick answer                     | [FAQ and troubleshooting](reference/faq.md)                                |

## What it does

- **Catalog** — keep specifications, pricing, provenance, links, and local photos for every knife. Paste a retailer link to import product details, with an interactive browser, the desktop BladeVault browser, or a saved page as fallbacks for bot-protected sites.
- **Take notes** — add dated personal notes to any knife with Markdown formatting; they also appear in the knife's History.
- **Organize** — search, filter, pin, and bulk-edit records; add custom text, number, and date fields, and choose what appears on collection cards and pinned items. Switch between card and table views; in Modern-layout styles, choose, reorder, and resize table columns.
- **Browse** — save filters as Smart Collections that update with your records, or browse variants together in Model families. Global search finds names, brands, steels, and model numbers; `/model A4301` searches only model numbers.
- **Showcase** — open Studio for a photo-first wall of your collection, filtered by folding, fixed, pinned, or any Smart Collection, with search, focus mode, and a self-playing split-flap showcase. Select any knife for a quick look with its full photo gallery.
- **Compare** — create named shortlists, add a knife to several lists, show only the differences, and print or export comparisons as PDF.
- **Wishlist** — keep a list of knives you plan to buy, grouped by deal, with the best store price against the regular price and a 90-day range.
- **Watch prices** — monitor store prices for your Wishlist or the whole collection, with price history per store, gentle per-store pacing, and Inbox alerts for price drops and restocks. Optional AI help reads prices the page parsers miss.
- **Maintain** — log cleaning, lubrication, sharpening, stropping, and disassembly with dated notes, and review it in History.
- **Carry** — log the knives in your pocket each day, several at once, and look back at them day by day.
- **Understand** — explore makers, materials, dimensions, completeness, and activity through collection insights, including a calendar activity map. Modern-layout styles add monthly additions for the last 12 months and blade, overall-length, weight, and thickness distributions.
- **Personalize** — choose one of twelve styles (Classic, Modern, Alloy, Forge, Titanium, Field, Lumen, Espresso, Phosphor, Atrium, Ledger, or Bench), light or dark color mode, metric, imperial, or both measurement units, time format, pinned ordering, and the page BladeVault opens on: Insights, Studio, Collection, Wishlist, or Price Drops.
- **Keep control** — the vault lives in a local SQLite database, ZIP backups are portable, and backup to your own Google Drive is optional.

## Feature guides

| Task                                          | Guide                                                                       |
| --------------------------------------------- | --------------------------------------------------------------------------- |
| Import a product page                         | [Add a knife from a product URL](guides/add-knife-to-collection.md)         |
| Import several product pages                  | [Add several knives at once](guides/add-several-knives.md)                  |
| Enter a knife without a product page          | [Add a knife manually](guides/add-knife-in-manual-mode.md)                  |
| Correct a saved record or mark it as sold     | [Update a saved knife](guides/update-a-saved-knife.md)                      |
| Find records and narrow the collection        | [Search, filter, and sort your collection](guides/search-and-filter.md)     |
| Save a filter for later                       | [Create and manage Smart Collections](guides/smart-collections.md)          |
| Update or pin a selection of records          | [Edit and pin several knives at once](guides/bulk-actions.md)               |
| Store additional information                  | [Add and manage custom fields](guides/custom-fields.md)                     |
| Group and inspect model variants              | [Browse model families and variants](guides/model-families.md)              |
| Change card details, style, units, or time    | [Customize cards and collection appearance](guides/customize-appearance.md) |
| Show the collection as a photo wall           | [Show off your collection in Studio](guides/studio.md)                      |
| Keep dated notes with photos                  | [Keep notes on a knife](guides/notes.md)                                    |
| Build and export a shortlist                  | [Compare knives](guides/compare.md)                                         |
| Record cleaning, sharpening, and other care   | [Log maintenance and sharpening](guides/log-maintenance.md)                 |
| Log the knives you carry each day             | [Log what you carry](guides/carry.md)                                       |
| Plan purchases and spot deals                 | [Plan purchases with the Wishlist](guides/wishlist.md)                      |
| Set up price monitoring in a few minutes      | [Price Drops quickstart](guides/price-drops-quickstart.md)                  |
| Track store prices, drops, and restocks       | [Watch market prices with Price Drops](guides/price-drops.md)               |
| Choose which alerts reach you                 | [Inbox and notifications](guides/inbox-and-notifications.md)                |
| Connect an AI model for Chat and prices       | [Set up AI](guides/ai-setup.md)                                             |
| Ask about the collection in plain language    | [Ask about your vault in Chat](guides/chat.md)                              |
| Understand collection patterns                | [Collection insights](guides/insights.md)                                   |
| Review missing data, measurements, and labels | [Improve collection data quality](guides/improve-data-quality.md)           |
| See what changed and when                     | [Review collection activity in History](guides/review-collection-activity.md) |
| Preserve a copy of a source page              | [Capture source pages](guides/capture-sources.md)                           |
| Save or restore a full-vault archive          | [Back up and restore your vault](guides/back-up-and-restore-your-vault.md)  |

## Choose a setup

| Option           | Best for                                     | Start here                                     |
| ---------------- | -------------------------------------------- | ---------------------------------------------- |
| Desktop app      | A native macOS, Windows, or Linux experience | [Desktop app](installation/desktop.md)         |
| Docker or Podman | A self-hosted local instance                 | [Docker and Podman](installation/docker.md)    |
| Kubernetes       | k3s or another Kubernetes cluster            | [Kubernetes with Helm](installation/helm.md)   |
| Source           | Development and customization                | [Run from source](installation/from-source.md) |

## Requirements

- **Node.js 26 LTS** only if you run from source; the repository pins `26.13.0` in `.nvmrc`.
- A container runtime (Docker or Podman), or a Kubernetes cluster with a `LoadBalancer` implementation such as MetalLB for the Helm path.
- **Chromium** if you want URL import and webpage capture from a source checkout (`npx playwright install chromium`).

## Links

- [Download the latest release](https://github.com/dedkola/bladevault/releases/latest) · [full release history](https://github.com/dedkola/bladevault/releases) · [demo video](https://youtu.be/yurbpv0JY80)
- [Source code](https://github.com/dedkola/bladevault) · [contributing guide](https://github.com/dedkola/bladevault/blob/main/CONTRIBUTING.md) · [code of conduct](https://github.com/dedkola/bladevault/blob/main/CODE_OF_CONDUCT.md)
- BladeVault is released under the [MIT License](https://github.com/dedkola/bladevault/blob/main/LICENSE).
