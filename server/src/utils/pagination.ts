import type { FastifyRequest } from 'fastify'

export interface PaginationParams {
  page: number
  pageSize: number
  skip: number
  take: number
}

export interface PaginationMeta {
  page: number
  pageSize: number
  total: number
  totalPages: number
}

export function parsePagination(request: FastifyRequest, defaultPageSize = 25): PaginationParams {
  const query = request.query as Record<string, string | undefined>
  const page = Math.max(1, Number(query.page ?? 1) || 1)
  const pageSize = Math.min(100, Math.max(1, Number(query.pageSize ?? defaultPageSize) || defaultPageSize))
  return { page, pageSize, skip: (page - 1) * pageSize, take: pageSize }
}

export function paginationMeta(page: number, pageSize: number, total: number): PaginationMeta {
  return {
    page,
    pageSize,
    total,
    totalPages: Math.max(1, Math.ceil(total / pageSize)),
  }
}

export function parseSort(
  request: FastifyRequest,
  allowed: Record<string, string>,
  defaultField: string,
  defaultOrder: 'asc' | 'desc' = 'desc',
) {
  const query = request.query as Record<string, string | undefined>
  const sortBy = allowed[query.sortBy ?? ''] ?? defaultField
  const sortOrder = query.sortOrder === 'asc' ? 'asc' : query.sortOrder === 'desc' ? 'desc' : defaultOrder
  return { [sortBy]: sortOrder } as Record<string, 'asc' | 'desc'>
}

export function parseSearch(request: FastifyRequest): string | undefined {
  const query = request.query as Record<string, string | undefined>
  const search = query.search?.trim()
  return search || undefined
}
