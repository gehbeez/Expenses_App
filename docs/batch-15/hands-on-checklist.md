# Batches 14 and 15: hands-on checklist

**Result (owner, 2026-12-24):** hands-on test done, no findings reported. The boxes below were not ticked one by one.

One pass for both batches (Release 2 plan, D13), on the web app and the Android emulator or a phone, in English and Arabic. Each line says what to do and what you should see. Tick what works; note anything else with the screen and what you did. Screenshots of each screen: docs/design/screenshots/batch-14 and batch-15.

Start from a fresh profile with a wallet of 5,000 in your base currency.

## Batch 14

### Financed asset (EP-117, S15, S33)
- [ ] More, Debts, "Buy in installments": tick "This is an asset", name it Car, price 1,200, down payment 200, a 60 charge added, 4 installments. Save. S15 shows Amount owed 1,060 and names Car.
- [ ] Tap Car: S33 shows price 1,200, down payment 200, financed 1,000, owed 1,060, and cost 1,200.
- [ ] Your wallet fell by 200 only. Home's expenses show the 60 charge, not the 1,200 price.
- [ ] On S33, correct the price to 1,100: owed becomes 960 and cost 1,100; no wallet changes.
- [ ] Pay one installment on S15: the wallet falls by it; S33 shows the lower amount owed.

### S27 Net worth (EP-044)
- [ ] More, Net worth: wallets, assets and what you owe are shown apart, each counted once. With the car above: wallets 4,800, assets 1,200, owed 960, net worth 5,040.
- [ ] Each figure opens the screen it comes from. In a second currency, figures stay per currency; a combined figure shows only with a rate and is labelled an estimate.

### S24 Investment overview (EP-060)
- [ ] With no investments, S24 says so and leads to Investments (S34).
- [ ] Buy gold on S34 and add a price: S24 shows cost, value and unrealized gain. A missing price says "Valuation unavailable", never zero.

### S25 Events overview (EP-061)
- [ ] Make an event with a budget of 100, and two expenses of 60 and 15 linked to it. S25 shows net 75 and 25 left, the categories, and spending by person where an expense has "For" shares.
- [ ] Each figure opens Transactions with exactly the records it counts.

### S26 Price overview (EP-062)
- [ ] Two receipts for Rice in kg at two merchants (35 and 30 a kg): S26 shows one product, latest and lowest 30, and the cheaper merchant first.
- [ ] A product bought in another unit or currency shows on its own row, never converted.

### S08 and S10 on the framework (EP-054, EP-055)
- [ ] S10: choose a period, the trend unit and a custom range; reload the page (web) or leave and come back: your choices stay. Figures are unchanged.
- [ ] S08: move to another month and reload: the same month shows. Budget figures are unchanged.

## Batch 15

### Fact lines and amount fields (EP-074 G1, G2)
- [ ] S05, S15, S33, S34 and the Home cards show "label above value" lines alike.
- [ ] Amount fields across the forms (S01 wallet, adjust balance, budgets, debt payment and charge, installment purchase, split lines, "For" shares) show the currency beside the amount, and accept the same input as before. At large text nothing is cut or pushed sideways. In Arabic the amount stays left to right.

### Settings that sync (EP-103), needs the local cloud stack and two devices
- [ ] Link both to one account. On one, change start of week, budget warning, balance-excluded entries and Hijri dates. After Sync now on both, the other device shows the same four.
- [ ] Change the same setting on both before syncing: the later change wins, with nothing to review.
- [ ] Language, theme and the app lock stay as each device has them.

### Import people from contacts (EP-087), Android only
- [ ] S14, "Import from contacts": the permission is asked only now. Deny it: adding a person by hand still works.
- [ ] Allow it: contacts not yet in People start ticked; untick all but one and import. Only that one is added, with its name and phone. Opening the import again marks it "Already in People", and it is never added twice.
- [ ] Nothing is uploaded unless sync is on.

## After both
- [ ] Home, Transactions, Budgets and Statistics show the same figures as before for records you already had.
- [ ] Arabic: every screen above mirrors, and amounts read correctly.
