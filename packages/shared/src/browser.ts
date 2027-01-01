import { z } from "zod";

// The browser forbids eval (Content-Security-Policy). zod would try it at every start, and that
// refusal would hide a real alert. First import of index.ts: it must run before any schema.
if ("document" in globalThis) z.config({ jitless: true });
