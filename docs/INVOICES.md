# Customer invoices

Where: People > Customer > **Invoices** tab (Admin by default). **New Invoice**: tick the shipments, press **Check Invoice**, then **Save Invoice**.
Who: Owner and Admin. The Admin (the only role that manages permissions) can allow another person in Users & Access (rights "Create customer invoices" and "See, download and print saved customer invoices").

## What an invoice shows
Customer name, code and phone; invoice number (INV-0001, prefix editable in Settings > Numbering) and date; for each shipment: parcels, weight with one decimal (8.0 kg), Air/Sea, rate per kg, goods type, shipping charge, delivery fee, discount; goods bought in Turkey (goods value, what the customer paid the merchant, what we paid for the customer, commission, what the customer owes for goods); totals; payments; remaining to collect.

## Saved copy
Saving stores exactly what was shown. A saved invoice can never be edited or deleted (a database rule enforces it), so every reprint is identical even if a rate, commission or payment changes later. Saving an invoice adds or removes no money. To correct a mistake, save a new invoice.

## Two PDFs from the same saved copy
* **Download PDF**: branded copy for screens and email.
* **Print**: plain copy with no colours or grey text, clear in black and white.

## Payments on the invoice: recorded vs estimated
* **Recorded**: collections a driver recorded against the shipment. Exact.
* **Estimated**: payments recorded on the customer's account (Shipping or Goods) are not tied to one shipment, so for display they are spread oldest receiving first over what the customer owes. This is labelled "Estimated" on the invoice and never changes the ledger. The account statement is the exact record. Older payments with no purpose are not included.

Shipments not yet charged (load has not arrived) are listed and counted in the total but marked "not charged yet". Goods whose payment is not confirmed are shown for information only and are not in the total.
