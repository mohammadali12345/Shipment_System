import { proxyToApi, type ProxyEnv } from './_proxy'

export const onRequest = (context: { request: Request; env: ProxyEnv }) => proxyToApi(context.request, context.env)
