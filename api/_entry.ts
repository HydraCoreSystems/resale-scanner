// Bundle entry for the hosted function. esbuild bundles this file, the
// whole server, and every dependency into one plain JavaScript file at
// api/handler.js, so the hosted function needs no workspace links and no
// TypeScript at run time. The underscore prefix keeps Vercel from treating
// this source file as a function of its own. api/index.ts remains the
// source form entry for a future git based deploy.
import { handle } from "hono/vercel";
import { createServerlessApp } from "../packages/server/src/serverless";

const app = createServerlessApp();
const handler = handle(app);

export const GET = handler;
export const POST = handler;
export const PUT = handler;
export const PATCH = handler;
export const DELETE = handler;
export const OPTIONS = handler;
// Deliberately no default export. A default function export makes the
// Vercel Node launcher treat the file as a legacy (req, res) handler and
// the web handler is then never answered, so invocations hang until the
// timeout. Method exports only is the documented hono/vercel shape.
