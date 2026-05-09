export const apiResponse = <T>(options: { data: T; message?: string }) => {
  const { data, message = 'Success' } = options;

  return {
    success: true,
    message,
    data,
  };
};
