export const successResponse = (payload = {}, message) => ({
  success: true,
  ...(message ? { message } : {}),
  ...payload
});

export const errorResponse = (message, errors) => ({
  success: false,
  message,
  ...(errors ? { errors } : {})
});