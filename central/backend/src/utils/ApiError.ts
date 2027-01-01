/** An error we throw on purpose, with the HTTP status code to send back. */
export class ApiError extends Error {
  constructor(public readonly statusCode: number, message: string, public readonly code?: string) {
    super(message);
    this.name = "ApiError";
  }
  static badRequest(message = "درخواست نامعتبر است", code?: string) { return new ApiError(400, message, code); }
  static unauthorized(message = "برای ادامه باید وارد حساب کاربری شوید", code?: string) { return new ApiError(401, message, code); }
  static forbidden(message = "شما اجازهٔ دسترسی به این بخش را ندارید", code?: string) { return new ApiError(403, message, code); }
  static notFound(message = "مورد درخواستی پیدا نشد") { return new ApiError(404, message); }
  static conflict(message = "این مورد قبلاً ثبت شده است", code?: string) { return new ApiError(409, message, code); }
}
