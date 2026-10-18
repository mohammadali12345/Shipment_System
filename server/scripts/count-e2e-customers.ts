import { PrismaClient } from '@prisma/client'

const url = process.env.DATABASE_URL?.includes('e2e_isolated')
  ? process.env.DATABASE_URL
  : process.env.DATABASE_URL!.replace('schema=public', 'schema=e2e_isolated')

const prisma = new PrismaClient({ datasources: { db: { url } } })
const count = await prisma.customer.count()
console.log(JSON.stringify({ schema: 'e2e_isolated', customers: count }))
await prisma.$disconnect()
