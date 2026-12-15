import type { ErrorHandler } from "hono";
import { HTTPException } from "hono/http-exception";

const UNAUTHORIZED = 401;

export const jsonError: ErrorHandler = (error, context) => {
  if (!(error instanceof HTTPException)) return context.json({ error: error.message }, 500);
  const message = error.status === UNAUTHORIZED ? "wrong or missing admin password" : error.message;
  return context.json({ error: message }, error.status);
};
