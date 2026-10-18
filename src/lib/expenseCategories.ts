export const EXPENSE_CATEGORIES = [
  { value: 'INTERNATIONAL_FREIGHT', label: 'International Freight' },
  { value: 'TURKEY_TRUCKING', label: 'Turkey Trucking' },
  { value: 'CUSTOMS', label: 'Customs' },
  { value: 'AIRWAY_BILL', label: 'Airway Bill' },
  { value: 'DRIVER_COST', label: 'Driver Cost' },
  { value: 'PACKAGING', label: 'Packaging' },
  { value: 'HANDLING', label: 'Handling' },
  { value: 'TAPE', label: 'Tape' },
  { value: 'WAREHOUSE', label: 'Warehouse' },
  { value: 'MAINTENANCE', label: 'Maintenance' },
  { value: 'MISCELLANEOUS', label: 'Miscellaneous' },
  { value: 'OTHER', label: 'Other' },
] as const

export type ExpenseCategoryValue = (typeof EXPENSE_CATEGORIES)[number]['value']
