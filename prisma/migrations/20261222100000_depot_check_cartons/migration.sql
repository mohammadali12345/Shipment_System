-- The carton numbers the depot ticked when counting. Empty = only the number of cartons was recorded (all counts before this).
ALTER TABLE "depot_checks" ADD COLUMN "received_cartons" INTEGER[] NOT NULL DEFAULT ARRAY[]::INTEGER[];
