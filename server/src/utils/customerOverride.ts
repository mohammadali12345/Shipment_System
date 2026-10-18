import type { FastifyRequest } from 'fastify'
import type { CustomerOverride } from '../services/customer/customerPolicy.js'

/** Builds the exception request from the API body reason and the user's permissions. */
export function customerOverrideFrom(request: FastifyRequest, reason?: string): CustomerOverride {
  return {
    reason,
    canOverride: request.authUser?.permissions.includes('customers:override') ?? false,
  }
}
