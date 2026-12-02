import { Request, Response } from "express";
import { prisma } from "../config/prisma.js";
import { AppError } from "../utils/app-error.js";

export const listBrandLogos = async (_req: Request, res: Response): Promise<void> => {
  const logos = await prisma.brandLogo.findMany({
    select: {
      brand: true,
      slug: true,
      mimeType: true,
      sizeBytes: true,
    },
    orderBy: { brand: "asc" },
  });

  res.status(200).json({
    success: true,
    data: logos.map((l) => ({
      brand: l.brand,
      slug: l.slug,
      logoUrl: `/api/brands/${l.slug}/logo`,
      mimeType: l.mimeType,
      sizeBytes: l.sizeBytes,
    })),
  });
};

export const getBrandLogo = async (req: Request, res: Response): Promise<void> => {
  const slug = String(req.params.slug || "").trim().toLowerCase();
  const logo = await prisma.brandLogo.findUnique({
    where: { slug },
    select: { mimeType: true, data: true, sizeBytes: true },
  });

  if (!logo) {
    throw new AppError(404, `Brand logo not found: ${slug}`);
  }

  res.setHeader("Content-Type", logo.mimeType);
  res.setHeader("Content-Length", String(logo.sizeBytes));
  res.setHeader("Cache-Control", "public, max-age=86400");
  res.setHeader("Cross-Origin-Resource-Policy", "cross-origin");
  res.status(200).send(Buffer.from(logo.data));
};
