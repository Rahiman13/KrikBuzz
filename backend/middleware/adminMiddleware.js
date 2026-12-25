import { errorResponse } from "../utils/apiResponse.js";
import { USER_ROLES } from "../utils/constants.js";

const adminMiddleware = (req, res, next) => {
  if (!req.user) {
    return res.status(401).json(errorResponse("Authentication required"));
  }

  if (req.user.role !== USER_ROLES.ADMIN) {
    return res.status(403).json(errorResponse("Admin access required"));
  }

  return next();
};

export default adminMiddleware;