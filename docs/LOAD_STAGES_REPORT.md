# Load stages: Unloading and Ready for Delivery

Load steps are now: Preparing → Loading → On the Way → Arrived → **Unloading** → **Ready for Delivery** → Closed.

What did not change: checking a load in at Arrived still creates the deliveries and adds the shipping charge to each customer, exactly once. No existing load was moved to a new step by the update.

What is new:
- Start Unloading and Mark Ready for Delivery (Arrival page, or the load page). Allowed for roles that can check in arrivals (Lebanon office, Owner, Admin). Each step records when it happened.
- A driver cannot be assigned, and a delivery cannot start, while its load is still Arrived or Unloading. The message says: "Load X is not Ready for Delivery yet."
- Finishing or failing a delivery that is already out is never blocked.
- Unloading cannot start before the arrival has been checked in.
- Home shows a warning when loads are checked in but not yet Ready for Delivery.

## Loads that need your manual confirmation (real database, 16/10/2026)
These loads were checked in before the new steps existed. They were left exactly as they were (still "Arrived").

| Load | Status | Deliveries | What it means |
|---|---|---|---|
| SEA-0001 | Arrived | 1 ready, no driver | Cannot be given to a driver until you open the load and press Start Unloading, then Mark Ready for Delivery. |
| AIR-0002 | Arrived | 1 already assigned/out | Already with a driver, so nothing is stranded. Confirm the steps when you are ready so the record is complete. |
| AIR-0003 | Arrived | 1 already assigned/out | Same as AIR-0002. |

Where: People/Shipping → Arrival → Checked In tab → Start Unloading → Mark Ready for Delivery (or on the load page).
