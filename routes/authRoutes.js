import { Router } from "express";
import { login, signup } from "../controllers/authController.js";
import { validateLogin, validateSignup } from "../validators/authValidator.js";
import {
  loginRateLimiter,
  signupRateLimiter
} from "../middleware/rateLimiter.js";

const router = Router();

router.post("/signup", signupRateLimiter, validateSignup, signup);
router.post("/login", loginRateLimiter, validateLogin, login);

export default router;