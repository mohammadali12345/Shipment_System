-- Phase 4 (part 1): the new delivery states. Enum values only; they are used by the next migration, which has to
-- be a separate step because a new enum value cannot be used in the transaction that adds it.
ALTER TYPE "DeliveryStatus" ADD VALUE 'DELAYED';
ALTER TYPE "DeliveryStatus" ADD VALUE 'RESCHEDULED';
ALTER TYPE "DeliveryStatus" ADD VALUE 'CANCELLED';
ALTER TYPE "DeliveryStatus" ADD VALUE 'RETURNED';
