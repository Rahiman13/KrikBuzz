import { Router } from "express";
import { listCommentary } from "../controllers/commentaryController.js";

const router = Router({ mergeParams: true });

router.get("/", listCommentary);

export default router;
