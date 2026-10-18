import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import { requirePermission } from '../middleware/auth.js'
import { serialize } from '../utils/serialize.js'
import * as userService from '../services/master/userService.js'
import { isPermission, type Permission } from '../auth/permissions.js'
import { getRecordPolicy, POLICY_ROLES } from '../auth/recordPolicy.js'
import { emptyToNull, zEmail, zName, zOptionalPhone, zPhone } from '../utils/inputRules.js'

const roleSchema = z.enum(['OWNER', 'ADMIN', 'TURKEY_OPERATIONS', 'LEBANON_OPERATIONS', 'FINANCE', 'DRIVER'])

const permissionArraySchema = z.array(z.string()).optional()

function parsePermissions(raw: string[] | undefined): Permission[] | undefined {
  if (!raw) return undefined
  return raw.filter((p): p is Permission => isPermission(p))
}

export async function userRoutes(app: FastifyInstance) {
  app.get('/', { preHandler: [app.authenticate, requirePermission('users:manage')] }, async () => {
    return serialize(await userService.listUsers(app.prisma))
  })

  // Which roles may archive/restore and which may permanently delete people records. Admin only.
  app.get('/record-policy', { preHandler: [app.authenticate, requirePermission('users:manage')] }, async () => {
    return serialize({ policy: await getRecordPolicy(app.prisma), roles: POLICY_ROLES })
  })

  app.put('/record-policy', { preHandler: [app.authenticate, requirePermission('users:manage')] }, async (request) => {
    const body = z
      .object({ archive: z.array(roleSchema).optional(), delete: z.array(roleSchema).optional() })
      .parse(request.body)
    return serialize({
      policy: await userService.updateRecordPolicy(app.prisma, request.authUser!.id, request.authUser!.role, body),
      roles: POLICY_ROLES,
    })
  })

  app.post('/', { preHandler: [app.authenticate, requirePermission('users:manage')] }, async (request) => {
    const body = z
      .object({
        name: zName(),
        email: zEmail(),
        password: z.string().min(1).max(256).optional(),
        phone: zOptionalPhone(),
        role: roleSchema,
        driverId: z.string().uuid().nullable().optional(),
        active: z.boolean().optional(),
        permissions: permissionArraySchema,
      })
      .parse(request.body)
    return serialize(
      await userService.createUser(app.prisma, request.authUser!.id, request.authUser!.role, {
        ...body,
        permissions: parsePermissions(body.permissions),
      }),
    )
  })

  app.patch('/:id', { preHandler: [app.authenticate, requirePermission('users:manage')] }, async (request) => {
    const { id } = request.params as { id: string }
    const body = z
      .object({
        name: zName().optional(),
        phone: z.preprocess(emptyToNull, zPhone().nullable().optional()),
        role: roleSchema.optional(),
        active: z.boolean().optional(),
        driverId: z.string().uuid().nullable().optional(),
        password: z.string().min(1).max(256).optional(),
        permissions: permissionArraySchema,
      })
      .parse(request.body)
    return serialize(
      await userService.updateUser(app.prisma, request.authUser!.id, request.authUser!.role, id, {
        ...body,
        permissions: parsePermissions(body.permissions),
      }),
    )
  })

  // Give a person a new temporary password (shown once). Admin only.
  app.post('/:id/reset-password', { preHandler: [app.authenticate, requirePermission('users:manage')] }, async (request) => {
    const { id } = request.params as { id: string }
    return serialize(await userService.resetUserPassword(app.prisma, request.authUser!.id, request.authUser!.role, id))
  })

  app.post('/:id/unlock', { preHandler: [app.authenticate, requirePermission('users:manage')] }, async (request) => {
    const { id } = request.params as { id: string }
    return serialize(await userService.unlockUser(app.prisma, request.authUser!.id, request.authUser!.role, id))
  })

  app.post('/:id/sign-out-everywhere', { preHandler: [app.authenticate, requirePermission('users:manage')] }, async (request) => {
    const { id } = request.params as { id: string }
    return serialize(await userService.signOutEverywhere(app.prisma, request.authUser!.id, request.authUser!.role, id))
  })
}
