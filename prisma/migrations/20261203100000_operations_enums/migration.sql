-- Operations (3 Dec 2026), part 1: new enum value for road transport. Additive.
ALTER TYPE "ShipmentMethod" ADD VALUE IF NOT EXISTS 'LAND';
