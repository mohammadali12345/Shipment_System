import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import { requirePermission } from '../middleware/auth.js'
import { parsePagination, parseSearch } from '../utils/pagination.js'
import { serialize } from '../utils/serialize.js'
import * as employeeService from '../services/master/employeeService.js'
import { archivedWhenInactive, assertArchiveRight } from '../utils/recordRights.js'
import { MAX_ADDRESS, MAX_NOTE, MAX_REFERENCE, emptyToNull, emptyToUndefined, zMoney, zName, zOptionalPhone, zOptionalText, zPhone, zRatePerKg, zText, zValidDateString, zWholeNumber } from '../utils/inputRules.js'

export async function employeeRoutes(app: FastifyInstance) {
  app.get('/', { preHandler: [app.authenticate, requirePermission('finance:read')] }, async (request) => {
    const pagination = parsePagination(request)
    const query = request.query as Record<string, string | undefined>
    const outstanding = query.outstanding === 'true' ? true : query.outstanding === 'false' ? false : undefined
    return serialize(await employeeService.listEmployees(app.prisma, {
      ...pagination,
      search: parseSearch(request),
      status: query.status,
      outstanding,
    }))
  })

  app.get('/:id', { preHandler: [app.authenticate, requirePermission('finance:read')] }, async (request) => {
    const { id } = request.params as { id: string }
    return serialize(await employeeService.getEmployeeDetail(app.prisma, id))
  })

  app.post('/', { preHandler: [app.authenticate, requirePermission('finance:write')] }, async (request) => {
    const body = z.object({
      name: zName(),
      phone: zPhone(),
      roleTitle: zName('The job title', 80),
      department: zOptionalText(80, 'The department'),
      hireDate: z.preprocess(emptyToUndefined, zValidDateString({ label: 'The hire date' }).optional()),
    }).parse(request.body)
    return serialize(await employeeService.createEmployee(app.prisma, {
      ...body,
      hireDate: body.hireDate ? new Date(body.hireDate) : undefined,
      userId: request.authUser!.id,
    }))
  })

  app.patch('/:id', { preHandler: [app.authenticate, requirePermission('finance:write')] }, async (request) => {
    const { id } = request.params as { id: string }
    const body = z.object({
      name: zName().optional(),
      phone: zPhone().optional(),
      roleTitle: zName('The job title', 80).optional(),
      department: zOptionalText(80, 'The department'),
      status: z.enum(['ACTIVE', 'INACTIVE']).optional(),
    }).parse(request.body)
    if (body.status !== undefined) {
      const current = await app.prisma.employee.findUnique({ where: { id }, select: { status: true } })
      assertArchiveRight(request, { before: current?.status, after: body.status, isArchived: archivedWhenInactive })
    }
    return serialize(await employeeService.updateEmployee(app.prisma, id, {
      ...body,
      userId: request.authUser!.id,
    }))
  })

  app.get('/:id/delete-eligibility', { preHandler: [app.authenticate, requirePermission('finance:write'), requirePermission('records:delete')] }, async (request) => {
    const { id } = request.params as { id: string }
    return serialize(await employeeService.getEmployeeDeleteEligibility(app.prisma, id))
  })

  app.delete('/:id', { preHandler: [app.authenticate, requirePermission('finance:write'), requirePermission('records:delete')] }, async (request) => {
    const { id } = request.params as { id: string }
    await employeeService.deleteEmployeeSafe(app.prisma, id, request.authUser!.id)
    return serialize({ ok: true })
  })
}
