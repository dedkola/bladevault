# Customize cards and collection appearance

[![Watch the Customize Appearance walkthrough on YouTube](https://img.youtube.com/vi/iFuS-uAehS4/hqdefault.jpg)](https://youtu.be/iFuS-uAehS4)

Choose the details you want to see while browsing and adjust BladeVault's style, color mode, measurement units, time format, start page, and pinned ordering. Open **Settings → Appearance** for the preferences that apply across the vault.

## Choose the details on knife cards

1. Open **Settings → Appearance** and find **Card fields**.
2. Select the fields you want to display. The groups cover identity, construction, dimensions, and any custom fields you have defined.
   ![The Card fields section with the groups of fields, and the sample card using example values](../images/customize-appearance-card-fields.png)
3. Use the sample card to review your selection. It uses example values so you can see the layout even when your collection has empty fields.
4. Return to **Collection** and check a knife that has values for the selected fields.

Changes save automatically. Brand and model stay visible. The model number has a dedicated place on the card, so selecting it does not create a second copy in the detail rows. Empty optional values are omitted on real cards.

**Care status** and **Market price** are derived rather than typed in: Care status shows when maintenance is due (with care reminders on), and Market price shows the best current store price and whether it dropped, came back in stock, is out of stock, or is below regular price. See [Watch market prices with Price Drops](price-drops.md#see-market-prices-in-your-collection). Neither is offered for pinned items.

For example, choose **Blade material**, **Handle material**, and **Weight** to see those specifications at a glance. Add a [custom field](custom-fields.md) first if you want to display a detail such as storage location.

## Choose the details for pinned items

Pinned knives in the sidebar keep their own field selection, so the sidebar can stay compact even when your cards show more detail.

1. Open **Settings → Appearance** and find **Pinned item fields**, below **Card fields**.
2. Select the fields you want under pinned knives. **Blade material** (steel) and **Blade length** are selected by default; any structured or custom field can be swapped in.
3. Use the pinned preview to review your selection. It uses example values, just like the card preview.

Changes save automatically. Brand and name stay visible. Every value under the item comes from your selection, so the line shows exactly the fields you checked, in the same order. Model number is available as an option if you want it. Empty optional values are omitted for real knives.

When two variants of the same model would otherwise show an identical line, BladeVault appends a readable value that tells them apart, such as the model number, handle material, blade finish, or hardness. Items stay distinguishable without exposing record IDs.

## Switch between Gallery and Compact views

![The Gallery and Compact view buttons beside the sort control](../images/customize-appearance-view-toggle.png)

Open **Collection** and use the two card-density buttons next to the sort control:

- **Gallery view** gives each card more space for the image and selected details.
  ![The collection in Gallery view](../images/customize-appearance-gallery.png)
- **Compact view** fits more cards on screen. Every selected detail stays visible in Modern, Alloy, and the other non-Classic themes. Classic shows up to two selected detail rows on larger screens and hides those rows on phones.
  ![The same collection in Compact view, fitting more cards](../images/customize-appearance-compact.png)

Changing density does not change the saved specifications or your card-field selection. A variant summary may appear in place of the selected detail rows when you browse variants within a model family. Open the knife to see its full record.

Card density is a control on the Collection page. It is separate from the appearance preferences saved in Settings.

## Choose measurement units

Open **Settings → Appearance → Measurement units** and choose **Metric** (mm, g), **Imperial** (in, oz), or **Both**. The preference applies to displayed lengths, thicknesses, and weights, Insights charts, and measurement fields in Add, Edit, and bulk editing. Existing inch/mm preferences automatically use ounces/grams for weight.

Choose **Both** to see separate metric and imperial inputs for overall length, blade length, blade thickness, handle length, and weight. Lengths use mm/in and weights use g/oz. Enter a value in either field and BladeVault calculates the other. Imported values containing both units populate their matching fields; when only one unit is available, BladeVault converts the missing counterpart.

The preference saves automatically. Changing it does not rewrite saved measurements: existing records and imported measurement text remain compatible.

## Keep pinned knives first

1. Open **Settings → Appearance**.
2. Enable **Keep pinned knives first**.
   ![The Appearance panel in Settings, where the pinned ordering is enabled](../images/customize-appearance-panel.png)
3. Return to Insights, Collection, or Compare to see pinned knives before other items.

Disable the preference to follow each view's normal order. This changes ordering; it does not remove any pins. To pin or unpin a knife, use its pin control, or use [bulk actions](bulk-actions.md) for several records.

## Choose a style, color mode, and time format

In **Settings → Appearance → Theme**:

1. Under **Style**, pick one of twelve styles. Each one has a preview swatch and a short note.
2. Under **Color mode**, choose **Light** or **Dark**. A few styles have a single color mode, and Settings says so.
3. Under **Preferences → Time format**, choose **12-hour** or **24-hour**.
   ![The Theme, Color mode, and Time format controls in Settings → Appearance](../images/customize-appearance-theme-time.png)

| Style        | Look                    | Layout                                                                                                              |
| ------------ | ----------------------- | ------------------------------------------------------------------------------------------------------------------- |
| **Classic**  | Warm gold (the default) | Card gallery with the pinned sidebar.                                                                               |
| **Modern**   | Cool graphite           | Compact table with a docked inspector; Insights becomes the **Collection pulse** dashboard.                         |
| **Alloy**    | Black and gold          | A neutral photo stage that lets knife photos stand out.                                                             |
| **Forge**    | Graphite and ember      | Modern layout.                                                                                                      |
| **Titanium** | Anodized gradient       | Modern layout.                                                                                                      |
| **Field**    | Stone and acid lime     | Modern layout.                                                                                                      |
| **Lumen**    | White and orange        | Modern layout, light only.                                                                                          |
| **Espresso** | Cream and dark roast    | Modern layout, light only.                                                                                          |
| **Phosphor** | Amber terminal          | Modern layout, dark only.                                                                                           |
| **Atrium**   | Gallery and dock        | Its own photo gallery with a dock, light only. **j**/**k** step through knives and **←**/**→** through photos.      |
| **Ledger**   | Green-bar ledger        | A list with a document pane, driven by the keyboard (see [Keyboard shortcuts](../reference/keyboard-shortcuts.md)). |
| **Bench**    | Knife beside market     | Three columns on one screen, light only: a search list of every knife, the open knife, and its market.              |

In Bench the list on the left stays on every page. Pick a knife to open it next to **Market**, **Maintenance**, and **History**; close it to see the latest price changes. Drag the divider between the knife and its market to give either one more room, or focus it and press **←**/**→**; double-click it to go back to the default. The browser remembers the width. On narrow windows the two columns stack.

To try styles quickly, use the theme button in the footer: it lists every style and switches at once.

All preferences save automatically. Styles change how BladeVault looks and how the collection is laid out; they never change your data. The time format controls how times are displayed, including activity and backup timestamps; it does not change the dates stored in your records.

## Choose the start page

**Settings → Appearance → Preferences → Start page** sets the page BladeVault opens on: **Insights** (the default), **Studio**, **Collection**, **Wishlist**, or **Price Drops**. Wishlist and Price Drops need the BladeVault server, so the static web app does not offer them.

## Choose how notifications arrive

Under **Settings → Appearance → Notifications**, choose **Inbox + pop-up** (the default) to see new messages slide in at the top right, or **Inbox only** to keep the page clear. See [In-app pop-ups](inbox-and-notifications.md#in-app-pop-ups).

## Related

- [Add and manage custom fields](custom-fields.md) — create extra details for cards and records.
- [Browse model families and variants](model-families.md) — switch between individual knives and grouped models.
- [Search, filter, and sort your collection](search-and-filter.md) — choose which knives to display and how to order them.
- [Show off your collection in Studio](studio.md) — a photo-first wall that works in every style.
