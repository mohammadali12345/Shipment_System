import type { Permission } from './permissions'



export type ModuleAccess = 'none' | 'view' | 'edit'



export interface PermissionModuleRow {

  id: string

  label: string

  read: Permission

  write?: Permission

  export?: Permission

}



export const PERMISSION_MODULES: PermissionModuleRow[] = [

  { id: 'customers', label: 'Customers', read: 'customers:read', write: 'customers:write', export: 'exports:read' },

  { id: 'receiving', label: 'Turkey Receiving', read: 'receiving:read', write: 'receiving:write', export: 'exports:read' },

  { id: 'shipments', label: 'Shipments', read: 'shipments:read', write: 'shipments:write', export: 'exports:read' },

  { id: 'loads', label: 'Loads', read: 'loads:read', write: 'loads:write', export: 'exports:read' },

  { id: 'arrival', label: 'Lebanon Arrival', read: 'arrival:read', write: 'arrival:write' },

  { id: 'drivers', label: 'Drivers', read: 'drivers:read', write: 'drivers:write' },

  { id: 'deliveries', label: 'Deliveries', read: 'deliveries:read', write: 'deliveries:write', export: 'exports:read' },

  { id: 'collections', label: 'Collections', read: 'collections:read', write: 'collections:write' },

  { id: 'accounts', label: 'Accounts / Ledger', read: 'accounts:read', write: 'accounts:write', export: 'exports:read' },

  { id: 'expenses', label: 'Expenses', read: 'expenses:read', write: 'expenses:write', export: 'exports:read' },

  { id: 'handovers', label: 'Driver Hand Overs', read: 'handovers:read', write: 'handovers:write' },
  { id: 'settlements', label: 'Settlements', read: 'settlements:read', write: 'settlements:write' },

  { id: 'merchants', label: 'Merchants', read: 'merchants:read', write: 'merchants:write' },

  { id: 'reports', label: 'Reports', read: 'reports:read', export: 'exports:read' },

  { id: 'imports', label: 'Import Center', read: 'imports:read', write: 'imports:write' },

  { id: 'settings', label: 'Settings', read: 'settings:read', write: 'settings:write' },

]



export const FINANCIAL_EXTRA: { id: string; label: string; permission: Permission }[] = [

  { id: 'finance-sensitive', label: 'Sensitive balances & ledger detail', permission: 'finance:sensitive' },

  { id: 'finance-write', label: 'Financial actions (charges, payments)', permission: 'finance:write' },

  { id: 'customer-override', label: 'Approve exceptions for On Hold / Blocked customers and credit limits', permission: 'customers:override' },
  { id: 'handover-net', label: 'Keep earnings or advances back from a driver hand over', permission: 'handovers:net' },
  { id: 'depot-verify', label: 'Depot supervisor: complete or reopen a load verification', permission: 'depot:verify' },
  { id: 'depot-resolve', label: 'Depot supervisor: resolve depot discrepancies (missing, damaged, extra goods)', permission: 'depot:resolve' },
  { id: 'reports-profit', label: 'Company profit report', permission: 'reports:profit' },

  { id: 'records-archive', label: 'Archive and restore customers, merchants, employees and drivers', permission: 'records:archive' },
  { id: 'deliveries-assign', label: 'Give deliveries to drivers (assign and unassign)', permission: 'deliveries:assign' },
  { id: 'customers-export', label: 'Download the customer list', permission: 'customers:export' },
  { id: 'audit-read', label: 'See the audit log (who did what)', permission: 'audit:read' },
  { id: 'invoices-read', label: 'See, download and print saved customer invoices', permission: 'invoices:read' },
  { id: 'invoices-write', label: 'Create customer invoices', permission: 'invoices:write' },
  { id: 'invoices-void', label: 'Void a customer invoice (with a reason)', permission: 'invoices:void' },
  { id: 'records-delete', label: 'Permanently delete records that have no history', permission: 'records:delete' },
  { id: 'finance-reverse', label: 'Reverse payments, collections, expenses, transfers, hand overs and goods funding (with a reason)', permission: 'finance:reverse' },
  { id: 'finance-approve', label: 'Approve amounts above the approval limit and cash count differences', permission: 'finance:approve' },
  { id: 'cash-write', label: 'Record opening balances, owner or company money put in, and money taken out', permission: 'cash:write' },
  { id: 'cash-count', label: 'Count the cash in a cashbox', permission: 'cash:count' },

]



export function moduleAccessFromPermissions(permissions: Permission[], mod: PermissionModuleRow): ModuleAccess {

  if (!permissions.includes(mod.read)) return 'none'

  if (mod.write && permissions.includes(mod.write)) return 'edit'

  return 'view'

}



export function applyModuleAccess(

  base: Permission[],

  mod: PermissionModuleRow,

  access: ModuleAccess,

): Permission[] {

  const next = new Set(base)

  next.delete(mod.read)

  if (mod.write) next.delete(mod.write)

  if (mod.export) next.delete(mod.export)

  if (access === 'view' || access === 'edit') next.add(mod.read)

  if (access === 'edit' && mod.write) next.add(mod.write)

  if ((access === 'view' || access === 'edit') && mod.export) next.add(mod.export)

  return [...next]

}


