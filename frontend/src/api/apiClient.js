import axios from "axios";
import { getStoredToken } from "../utils/storage";

const API_BASE_URL =
  import.meta.env.VITE_API_BASE_URL || "http://localhost:5000/api";

let onUnauthorizedHandler = null;

export const setUnauthorizedHandler = (handler) => {
  onUnauthorizedHandler = handler;
};

export const normalizeApiError = (error, fallbackMessage = "Something went wrong. Please try again.") => {
  if (error?.isNormalized) return error;

  const status = error?.response?.status ?? null;
  const data = error?.response?.data;
  const message =
    data?.message ||
    data?.error ||
    (error?.code === "ERR_NETWORK"
      ? "Cannot reach the KrikBuzz server. Please check that the backend is running."
      : error?.message) ||
    fallbackMessage;
  const errors = Array.isArray(data?.errors) ? data.errors : [];

  const normalized = new Error(message);
  normalized.isNormalized = true;
  normalized.status = status;
  normalized.errors = errors;
  return normalized;
};

const apiClient = axios.create({
  baseURL: API_BASE_URL,
  timeout: 15000,
  headers: {
    "Content-Type": "application/json",
  },
});

apiClient.interceptors.request.use(
  (config) => {
    const token = getStoredToken();
    if (token) {
      config.headers = config.headers || {};
      config.headers.Authorization = `Bearer ${token}`;
    }
    return config;
  },
  (error) => Promise.reject(normalizeApiError(error))
);

apiClient.interceptors.response.use(
  (response) => response,
  (error) => {
    const status = error?.response?.status;
    const requestUrl = error?.config?.url || "";
    const isAuthAttempt =
      requestUrl.includes("/auth/login") || requestUrl.includes("/auth/signup");

    if (
      status === 401 &&
      !isAuthAttempt &&
      getStoredToken() &&
      typeof onUnauthorizedHandler === "function"
    ) {
      onUnauthorizedHandler();
    }

    return Promise.reject(normalizeApiError(error));
  }
);

export default apiClient;
