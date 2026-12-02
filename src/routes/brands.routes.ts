import { Router } from "express";
import { getBrandLogo, listBrandLogos } from "../controllers/brands.controller.js";

const router = Router();

router.get("/", listBrandLogos);
router.get("/:slug/logo", getBrandLogo);

export default router;
