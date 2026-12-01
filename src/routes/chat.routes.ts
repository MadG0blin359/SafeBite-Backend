import { Router } from "express";
import { postChat } from "../controllers/chat.controller.js";
import { optionalAuth } from "../middlewares/auth.middleware.js";
import { chatRateLimiter } from "../middlewares/rate-limit.middleware.js";
import { validate } from "../middlewares/validate.middleware.js";
import { chatBodySchema } from "../validators/chat.validator.js";

const router = Router();

router.post("/", chatRateLimiter, optionalAuth, validate({ body: chatBodySchema }), postChat);

export default router;
