# Collection insights

[![Watch the Collection Insights walkthrough on YouTube](https://img.youtube.com/vi/2lhAQx7TqQE/hqdefault.jpg)](https://youtu.be/2lhAQx7TqQE)

![Collection insights: makers, materials, dimensions, and data completeness](../images/insights.png)

Insights summarize your collection: the makers you collect, the materials and sizes represented, gaps in your records, and collection activity over time. Open **Insights** from the navigation to explore them.

## What you can read from it

- **Makers** — how many knives you own from each maker.
- **Materials and dimensions** — blade steels, handle materials, and size ranges across the collection.
- **Data completeness** — missing fields, measurements that cannot be interpreted, and inconsistent labels.
- **Activity** — additions, edits, maintenance, and removals over time. A deleted knife shows by name on the day you deleted it, and its earlier activity stays on its own days as far as History recorded it. Select it to open its entry in History. Planned purchases you delete from the Wishlist are not counted.
- **Carry log** — which knives you carried, day by day.

## Explore an insight

1. Open **Insights** and find the chart or summary you want to investigate.

   ![A distribution chart on the Insights overview](../images/insights-chart.png)

2. Open its detail page for a fuller breakdown. Where a chart offers a selection, choose a value to inspect its matching knives.

   ![A selected value with the matching knives listed beside the chart](../images/insights-drill-results.png)

3. Open a knife from the results to inspect its saved specifications or make an edit.

   ![The knife record opened from the drill-down results](../images/insights-open-record.png)

4. Use **Back to insights** on a detail page to return to the overview.

   ![The Back to insights link on a detail page](../images/insights-back-to-insights.png)

The matching records explain the count or distribution you selected. Missing values and inconsistent labels can affect those summaries, so check the records before drawing conclusions.

## Log what you carry

Open a knife and select **Carry today**. The button changes to **Carrying today**; select it again to undo. The arrow beside it opens a calendar where you can add or remove any past day. You can carry several knives on one day, and each counts once. Sold knives and knives that are only on your Wishlist don't have the button.

Once a day the Inbox also asks what you carry, so you can log it with one tap. See [What are you carrying today?](inbox-and-notifications.md#what-are-you-carrying-today).

The knife's **Identity** details show how many times you carried it and when you last did. In [Studio](studio.md), **Knife of the day** has the same button.

**Carry log** on Insights gives every carried knife its own lane, most recently carried first:

- A bar covers the days you carried the knife in a row. The knife's color comes from its photo; black and steel knives get a quiet color of their own.
- Small marks show care logged for that knife: sharpening, lubrication, cleaning, and repairs or new parts. Point at a mark to read it. On a day you carried the knife, the mark sits on the bar.
- **Carries** counts every logged day. **Since sharpening** counts the carries after the last sharpening. Stropping counts too when it resets the sharpening timer in your maintenance settings. Select either heading to sort by it, and again to go back.
- Select a day on a lane to add or remove a carry, or press and drag to change many days at once. With a keyboard, use the arrow keys and Enter. **Undo** below the lanes takes back the last change.
- Switch to **6 months** for the longer view. Its days are too narrow to edit. Arrows appear beside the switch when the log has older days.

A knife gets its lane with its first **Carry today**.

Carries are part of your vault: backups include them, and deleting a knife deletes its carries. They don't appear in History.

## Improve the underlying records

Open **Data completeness** for three ways to review your catalog:

- Select a missing-field count to browse records with that field unset.
- Review missing or uninterpretable measurements one knife at a time.
- Review label variants before applying a consistent value to several knives.

The completeness score measures populated core fields, not factual accuracy. A blank supplemental field may be appropriate for a particular knife. See [Improve collection data quality](improve-data-quality.md) for the full review workflow.

![Data completeness, with missing fields and measurement review](../images/insights-data-completeness.png)

## Print a report

Use **Print Report** in **Settings → About** to open the Overview for printing or saving as a PDF.

![The Print section in Settings, with Print Report beside the collection report description](../images/insights-print-section.png)

## Related

- [Improve collection data quality](improve-data-quality.md) — missing fields, measurement review, and consistent labels.
- [Review collection activity in History](review-collection-activity.md) — inspect individual events and before-and-after values.
- [Organize your collection](collection.md) — filters, Smart Collections, and model families.
- [MCP](../reference/mcp.md) — use `find_missing_fields` from a connected AI client.
