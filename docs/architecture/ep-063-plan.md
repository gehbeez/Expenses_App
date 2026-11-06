# EP-063 implementation plan: refunds

Date: 2026-11-06. Status: **approved by the product owner.** Implements ADR-025, with no ADR change.

**Delivery:** two PRs, one after the other. PR A is the financial core with no screens. PR B adds the screens.

**PR A (merged, PR #33):** `Refund` record, `REFUND` entry and `refund` source type, ledger shape version 3; `refund.record`, `refund.revise`, `refund.void`, `refund.link`, `transfer.voidWithFeeRefunds`; the cap, date, flag and original-protection rules; net expenses in S02, S08, S10, category roll-ups and budgets through one `RefundLine`; migration 9 on SQLite and IndexedDB; `RefundRepository`; application use cases.

**PR B (merged, PR #34):** refund form (a Refund choice on S04, and from S05, as a variant of S04), S05 refund list and refundable amount, link action, S03 and S07 rows with S03 day totals, gross, refund and net display on S02, S08 and S10, the fee-refund void dialog, English and Arabic messages, Maestro flows and an upgrade run.

**Not in EP-063:** cloud tables and the sync review of excess refunds (EP-019 to EP-022); cash-flow classes and the incomplete-report warning (EP-049); allocation splits (EP-048) and the financed-purchase block (EP-038), which add their refund rule when built.
