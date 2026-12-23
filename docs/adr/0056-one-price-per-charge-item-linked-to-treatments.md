# A Charge Item Has One Price and May Price Treatments

A Charge Item used to hold a Standard Price, an optional Cash Price and an optional Insurance Contract Price. The Insurance Contract Price was never used, and every Patient was charged `cashPrice ?? unitPrice`, so staff kept three numbers to set one. The hospital bills Patients directly and does not want insurance-based tariffs, so a Charge Item now has one price, `unitPrice`.

Migration 0096 copies the Cash Price into `unit_price` wherever one was set, so Patients are charged what they were charged before. **Where the two differed, the old Standard Price is overwritten.** The `cash_price` and `insurance_contract_price` columns stay in the table, unread and unwritten, so those values are not lost; a later migration may drop them.

**A Treatment points to its Charge Item** through a nullable `treatment.charge_item_id`. Several Treatments may share one price, such as variants imported from the old system, and a Treatment has at most one, so the suggested price is never ambiguous. The link is edited from the Charge Item, because there is no Treatment management screen and updating a Treatment needs session details that imported Treatments lack. It only suggests: Check-in and the Invoice composer offer the linked Charge Item, and the cashier can change the item or the amount. Invoice Lines still snapshot their price (ADR 0038). Deleting a Charge Item releases its Treatments.

**Import creates; it never updates.** `POST /api/v1/charge-items/import` checks every row with the same rules as a single create, and saves all rows or none. The screen sends a dry run first and shows each error and duplicate, then submits only the rows that passed. An imported Procedure is linked to unpriced Treatments with the same code. Changing existing prices in bulk is left out, because a wrong file would silently reprice the catalogue.

Payer classes, insurer price lists and prices scheduled by date were considered and left out.
