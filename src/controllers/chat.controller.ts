import { Request, Response } from "express";
import { ragService } from "../services/rag.service.js";
import { ChatBodyInput } from "../validators/chat.validator.js";

export const postChat = async (req: Request, res: Response): Promise<void> => {
  const body = req.body as ChatBodyInput;
  const result = await ragService.chat(body, req.user?.id);

  res.status(200).json({
    success: true,
    data: result,
  });
};
