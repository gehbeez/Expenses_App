# Batches 12 and 13: hands-on checklist

**Result (owner, 2026-12-24):** hands-on test done, no findings reported. The boxes below were not ticked one by one.

One pass for both batches, on the web app and the Android emulator or a phone, in English and Arabic. Each line says what to do and what you should see. Tick what works; note anything else with the screen and what you did. The full suites are in docs/batch-12/verification.md and docs/batch-13/verification.md. Batches 14 and 15 have their own list: docs/batch-15/hands-on-checklist.md.

Start from a fresh profile with a Cash wallet of 5,000 in your base currency (SAR below).

## Batch 12

### Merchants and products (EP-045, S31, S32)
- [ ] More, Shopping, Merchants: add "Market". Adding "market" again gives the same merchant, not a second one. Renaming another merchant to "Market" is refused.
- [ ] Give Market a rating and a note; both stay after leaving and coming back.
- [ ] Add an expense of 70, open it (S05), Add receipt (S18): merchant Market, one item Rice, 2 kg at 35, product Rice. Confirm. Market's spending shows 70 this month; tapping it opens Transactions with exactly that expense.
- [ ] More, Shopping, Products, Rice: the price is 35 a kg, dated the receipt's date, at Market.
- [ ] Refund 20 of that expense: Market's spending falls to 50, and the refund is listed with it.
- [ ] Delete Market: the expense and its receipt stay, with the typed name.

### Assets, part 1 (EP-042, S33)
- [ ] More, Assets and investments, Assets: add Laptop, bought with cash, 3,000 from Cash. Cash falls by 3,000; Home's expenses do not change (a capital movement).
- [ ] Add an asset received with no cash (a gift), value 500: no wallet changes.
- [ ] Add a valuation of 2,500 to Laptop: its value changes; no wallet or report changes.
- [ ] Set your ownership to 50%: the totals card shows the full value and your share apart.
- [ ] Sell Laptop for 2,000 into Cash: Cash rises by 2,000; S33 shows a loss of 1,000, labelled as not counted as income or expense. Reopen it: the sale is undone and kept in its history.
- [ ] Deleting an asset bought with cash is refused (sell or close it instead); the gift can be deleted.
- [ ] On S04, under More details, link a 50 expense to Laptop: S05 names the asset, S33 lists it, nothing posts.

## Batch 13

### Assets, part 2 (EP-042, S33)
- [ ] Add a co-owner with a share; your share and theirs add up to 100%.
- [ ] Add rental income of 300 and a repair cost of 100 linked to Laptop: S33's income and costs card shows both; Home counts them as income and expense as usual.
- [ ] Turn on straight-line depreciation (cost 3,000, 3 years): the value falls month by month; no wallet changes.
- [ ] Record damage and a photo: both show on S33. Sell part of the asset (for example 25%): your share falls by that part.
- [ ] An asset whose cost is unknown shows "Cost basis unavailable", never a gain worked out from zero.

### Assets dashboard (EP-059, S23)
- [ ] More, Assets dashboard: your value first, the full value apart; values by type; linked income and costs; gains on sales in the period.
- [ ] Each figure opens Transactions with exactly the records it counts. Upcoming costs (next 30 days, from recurring rules linked to an asset) are labelled and in no actual figure.
- [ ] Change the period: an asset bought after it, or sold before it, is not counted.

### Gold and investment wallets (EP-043, S34, S07)
- [ ] More, Investments: buy 10 g of 24k gold bars for 2,500 from Cash. Cash falls by 2,500; Home's expenses do not change.
- [ ] Before a price exists the holding says "Valuation unavailable", never 0. Add a price of 260 a gram: value 2,600 and unrealized gain 100. A price older than 8 days says "Estimated valuation" with its age; older than 30 days "Outdated estimate".
- [ ] Sell 4 g for 1,100: realized gain 100 (cost 1,000), 6 g left at a cost of 1,500.
- [ ] Buy in troy ounces or tolas: the weight is shown as entered and counted in grams.
- [ ] Make a USD bank wallet, and on its S07 start investment tracking. Buy (a transfer from Cash) adds cost; the wallet leaves Available cash and shows on the Investment line of Total wallet holdings, never both. Without a USD rate its value says unavailable.
- [ ] Two devices (local cloud stack): sell more than you hold between them while offline. The second sale waits for review; nothing goes below zero.

## This PR: More groups and "Pay card" (F-19.11, F-05.06)
- [ ] More shows seven groups with headings: Money, Assets and investments, Planning and reports, People and events, Shopping, Organize, App. Every screen is still there and opens as before. In Arabic the headings are translated and mirror.
- [ ] Add a credit wallet Visa that owes 300. On its S07, "Pay card" opens Add as a transfer from Cash into Visa. With a statement day set and a purchase on the last statement, the amount is already filled in.
- [ ] Leave without saving: nothing changed. Save it: Visa owes 0, Cash fell by 300, and Home's expenses did not change.
- [ ] An archived credit wallet has no "Pay card".

## After all
- [ ] Home, Transactions, Budgets and Statistics show the same figures as before for records you already had.
- [ ] Arabic: every screen above mirrors, and amounts read correctly.
