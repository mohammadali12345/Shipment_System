import { Prisma, type PrismaClient } from '@prisma/client'
import { digitsSql, foldSql, foldText, phoneForms } from '../../utils/searchText.js'

type Db = PrismaClient | Prisma.TransactionClient

const any = (parts: Prisma.Sql[]) => (parts.length ? Prisma.sql`(${Prisma.join(parts, ' OR ')})` : Prisma.sql`false`)

/**
 * Customers matching the text typed, best match first. One search for the customer picker, the Customers page and the
 * Depot: name (Arabic and English spellings), code ("42" finds C-042) and either phone. With several words, each word
 * may be in the name, code, phone, area or address, in any order ("ahmad 70123", "ahmad tripoli").
 */
export async function searchCustomerIds(db: Db, text: string, opts: { activeOnly?: boolean; limit?: number } = {}): Promise<string[]> {
  const q = foldText(text.slice(0, 100))
  if (!q) return []
  const words = q.split(' ').slice(0, 8)
  const joined = words.join('')
  const codeNumber = /^(?:c[\s-]*)?0*([1-9]\d{0,6})$/.exec(q)?.[1] ?? ''
  const phones = phoneForms(q)
  const inPhone = (forms: string[]) => any(forms.map((d) => Prisma.sql`(strpos(p1, ${d}) > 0 OR strpos(p2, ${d}) > 0)`))
  const endsPhone = any(phones.map((d) => Prisma.sql`(right(p1, ${d.length}::int) = ${d} OR right(p2, ${d.length}::int) = ${d})`))
  const everyWord = Prisma.join(words.map((w) => Prisma.sql`(strpos(n, ${w}) > 0 OR strpos(c, ${w}) > 0 OR strpos(place, ${w}) > 0 OR ${inPhone(phoneForms(w))})`), ' AND ')

  // MATERIALIZED: the folded texts are worked out once per customer, not again for every comparison below.
  const rows = await db.$queryRaw<{ id: string }[]>`
    WITH t AS MATERIALIZED (
      SELECT cu.id, cu.code, cu.name, ${foldSql(Prisma.sql`cu.name`)} AS n, ${foldSql(Prisma.sql`cu.code`)} AS c,
        ${digitsSql(Prisma.sql`cu.phone`)} AS p1, ${digitsSql(Prisma.sql`cu.secondary_phone`)} AS p2,
        ${words.length > 1 ? foldSql(Prisma.sql`concat_ws(' ', a.name, cu.city, cu.address)`) : Prisma.sql`''`} AS place
      FROM customers cu LEFT JOIN areas a ON a.id = cu.area_id
      WHERE cu.deleted_at IS NULL AND (${!opts.activeOnly} OR cu.status::text <> 'INACTIVE')
    ), r AS (
      SELECT id, code, name, CASE
        WHEN c = ${q} THEN 0
        WHEN ${codeNumber} <> '' AND ltrim(regexp_replace(c, '\\D', '', 'g'), '0') = ${codeNumber} THEN 1
        WHEN starts_with(c, ${q}) THEN 2
        WHEN n = ${q} THEN 3
        WHEN starts_with(n, ${q}) THEN 4
        WHEN strpos(' ' || n, ${` ${q}`}) > 0 THEN 5
        WHEN strpos(n, ${q}) > 0 THEN 6
        WHEN ${words.length > 1} AND ${Prisma.join(words.map((w) => Prisma.sql`strpos(n, ${w}) > 0`), ' AND ')} THEN 7
        WHEN ${endsPhone} THEN 8
        WHEN ${inPhone(phones)} THEN 9
        WHEN ${joined.length >= 4} AND strpos(replace(n, ' ', ''), ${joined}) > 0 THEN 10
        WHEN strpos(c, ${q}) > 0 THEN 11
        WHEN ${words.length > 1} AND ${everyWord} THEN 12
      END AS rank
      FROM t
    )
    SELECT id FROM r WHERE rank IS NOT NULL ORDER BY rank, name, code LIMIT ${opts.limit ?? 5000}`
  return rows.map((r) => r.id)
}
