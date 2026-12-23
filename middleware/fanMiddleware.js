import { errorResponse } from "../utils/apiResponse.js";
import { USER_ROLES } from "../utils/constants.js";

const fanMiddleware = (req, res, next) => {
  if (!req.user) {
    return res.status(401).json(errorResponse("Authentication required"));
  }

  if (req.user.role !== USER_ROLES.FAN) {
    return res.status(403).json(errorResponse("Only fans can submit predictions"));
  }

  return next();
};

export default fanMiddleware;
