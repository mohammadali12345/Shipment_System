import { PrismaClient } from '@prisma/client'

async function main() {
  const url = process.env.DATABASE_URL
  if (!url?.includes('schema=public')) {
    console.log('SKIP: set DATABASE_URL to public schema')
    return
  }
  const p = new PrismaClient()
  const customers = await p.customer.count()
  const merchants = await p.merchant.count()
  console.log(JSON.stringify({ schema: 'public', customers, merchants }))
  await p.$disconnect()
}

main()
