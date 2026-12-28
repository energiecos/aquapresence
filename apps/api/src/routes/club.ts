import { clubSchema, defaultClub, uuidv7, type Club } from "@aquapresence/shared";
import type { FastifyPluginAsync } from "fastify";
import { club } from "../db/schema.js";
import { AppError } from "../errors.js";
import { requireAdmin } from "../plugins/auth.js";
import { audit } from "../services/audit.js";

function bytes(url: string) {
  return Buffer.from(url.slice(url.indexOf(",") + 1), "base64");
}

function validateIcon(url: string, size: number) {
  const b = bytes(url);
  if (
    b.length < 45 ||
    b.toString("ascii", 12, 16) !== "IHDR" ||
    b.readUInt32BE(16) !== size ||
    b.readUInt32BE(20) !== size ||
    b.toString("ascii", b.length - 8, b.length - 4) !== "IEND"
  )
    throw new AppError("VALIDATION_ERROR", "Icône PNG invalide.");
}

export const clubRoutes: FastifyPluginAsync = async (app) => {
  const { db } = app;
  // Only public presentation data. Reuse the current revision for manifest and icon requests.
  let current: Club = defaultClub;
  app.addHook("preHandler", async () => {
    // A restore can change the club without restarting Node.
    const revision = db.select({ revision: club.revision }).from(club).get()?.revision;
    if (!revision) current = defaultClub;
    else if (current.revision !== revision)
      current = clubSchema.parse(JSON.parse(db.select().from(club).get()!.identity));
  });

  app.get<{ Querystring: { revision?: string } }>("/club/identity", async (req, reply) => {
    reply.header("Cache-Control", "no-store");
    if (req.query.revision === current.revision) return reply.code(204).send();
    return current;
  });
  app.post("/api/admin/club", { preHandler: requireAdmin }, async (req) => {
    const input = clubSchema.parse(req.body);
    if (input.revision !== current.revision)
      throw new AppError(
        "CONFLICT",
        "Un autre administrateur a modifié le club. Rouvre cette page.",
      );
    if (input.logo) {
      validateIcon(input.logo.large, 512);
      validateIcon(input.logo.small, 192);
      validateIcon(input.logo.apple, 180);
    }
    if (input.favicon) validateIcon(input.favicon, 48);
    if (input.cover && bytes(input.cover).subarray(-2).toString("hex") !== "ffd9")
      throw new AppError("VALIDATION_ERROR", "Photo invalide.");
    const revision = uuidv7();
    const next = { ...input, revision };
    const identity = JSON.stringify(next);
    db.transaction((tx) => {
      tx.insert(club)
        .values({ id: 1, revision, identity })
        .onConflictDoUpdate({ target: club.id, set: { revision, identity } })
        .run();
      audit(tx, req.user!.id, "club.update", "club", revision, { name: next.name });
    });
    current = next;
    return { revision };
  });

  app.get("/manifest.webmanifest", async (_, reply) => {
    const { name, logo, revision } = current;
    const icons = [192, 512].map((size) => ({
      src: logo ? "/club/icon-" + size + ".png?v=" + revision : "/icons/icon-" + size + ".png",
      sizes: size + "x" + size,
      type: "image/png",
    }));
    return reply
      .type("application/manifest+json")
      .header("Cache-Control", "no-cache")
      .send({
        id: "/",
        start_url: "/",
        scope: "/",
        lang: "fr",
        display: "standalone",
        name,
        short_name: name,
        description: current.welcome,
        theme_color: "#006d85",
        background_color: "#006d85",
        icons: logo
          ? icons
          : [
              ...icons,
              {
                src: "/icons/icon-maskable-512.png",
                sizes: "512x512",
                type: "image/png",
                purpose: "maskable",
              },
            ],
      });
  });
  for (const size of [192, 512, 180, 48]) {
    app.get("/club/icon-" + size + ".png", async (_, reply) => {
      const { logo, favicon } = current;
      const image =
        size === 48
          ? (favicon ?? logo?.small)
          : size === 180
            ? logo?.apple
            : size === 192
              ? logo?.small
              : logo?.large;
      reply.header("Cache-Control", "no-cache");
      if (!image)
        return reply.redirect(size === 180 ? "/icons/apple-touch-icon.png" : "/icons/icon-192.png");
      return reply.type("image/png").send(bytes(image));
    });
  }
};
