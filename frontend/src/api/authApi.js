import apiClient from "./apiClient";

export const loginUser = async ({ email, password }) => {
  const { data } = await apiClient.post("/auth/login", { email, password });
  return {
    token: data.token,
    user: data.user,
    message: data.message,
  };
};

export const signupUser = async ({ name, email, password }) => {
  // Intentionally never sends role — backend always assigns "fan"
  const { data } = await apiClient.post("/auth/signup", {
    name,
    email,
    password,
  });
  return {
    token: data.token,
    user: data.user,
    message: data.message,
  };
};
