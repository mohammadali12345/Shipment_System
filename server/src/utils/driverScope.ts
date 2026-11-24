import type { FastifyRequest } from 'fastify'
import { AppError } from './errors.js'

/**
 * P0-3: a driver only ever sees and acts on their own deliveries and collections. A driver login that is not linked
 * to a driver record is refused (before, the driver filter was simply left out and it saw everything).
 * Returns the driver id to scope by, or undefined for every other role.
 */
export function driverScope(request: FastifyRequest): string | undefined {
  const user = request.authUser!
  if (user.role !== 'DRIVER') return undefined
  if (!user.driverId) {
    throw new AppError('DRIVER_NOT_LINKED', 'This driver login is not linked to a driver record. Ask an administrator to link it.', 403)
  }
  return user.driverId
}
