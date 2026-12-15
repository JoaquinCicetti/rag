import type { Context } from "hono";

// Cloudflare sets this header itself, and only Cloudflare reaches the server.
export const clientOf = (context: Context): string => context.req.header("cf-connecting-ip") ?? "unknown";
