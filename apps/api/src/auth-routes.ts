import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { fromNodeHeaders } from "better-auth/node";

import type { AuthInstance } from "./auth.js";

export interface AuthRouteOptions {
  auth: AuthInstance;
  baseURL: string;
}

function requestBody(request: FastifyRequest): BodyInit | undefined {
  if (request.method === "GET" || request.method === "HEAD") {
    return undefined;
  }
  if (request.body === undefined) return undefined;
  if (typeof request.body === "string") return request.body;
  return JSON.stringify(request.body);
}

function copyResponseHeaders(
  response: Response,
  reply: FastifyReply,
): void {
  response.headers.forEach((value, key) => {
    if (key.toLowerCase() !== "set-cookie") {
      reply.header(key, value);
    }
  });

  const headersWithCookieAccess = response.headers as Headers & {
    getSetCookie?: () => string[];
  };
  const cookies =
    headersWithCookieAccess.getSetCookie?.() ?? [];
  if (cookies.length > 0) {
    reply.header("set-cookie", cookies);
  } else {
    const combinedCookie = response.headers.get("set-cookie");
    if (combinedCookie) reply.header("set-cookie", combinedCookie);
  }
}

export function registerAuthRoutes(
  app: FastifyInstance,
  options: AuthRouteOptions,
): void {
  app.route({
    method: ["GET", "POST"],
    url: "/api/auth/*",
    config: {
      rateLimit: false,
    },
    handler: async (request, reply) => {
      const url = new URL(request.url, options.baseURL);
      const headers = fromNodeHeaders(request.headers);
      const body = requestBody(request);
      const webRequest = new Request(url, {
        method: request.method,
        headers,
        ...(body === undefined ? {} : { body }),
      });

      const response = await options.auth.handler(webRequest);
      copyResponseHeaders(response, reply);
      reply.code(response.status);

      if (request.method === "HEAD" || response.status === 204) {
        return reply.send();
      }

      const responseBody = await response.arrayBuffer();
      return reply.send(Buffer.from(responseBody));
    },
  });
}
