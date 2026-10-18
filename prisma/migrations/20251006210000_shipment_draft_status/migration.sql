-- Add DRAFT to shipment lifecycle (existing rows unchanged).
ALTER TYPE "ShipmentStatus" ADD VALUE IF NOT EXISTS 'DRAFT';
