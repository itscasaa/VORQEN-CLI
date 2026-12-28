import { ZodError } from "zod";
export class AppError extends Error {
    code;
    status;
    constructor(code, message, status) {
        super(message);
        this.name = "AppError";
        this.code = code;
        this.status = status;
    }
}
export function okResult(data) {
    return {
        content: [{ type: "text", text: JSON.stringify(data) }]
    };
}
export function imageResult(base64Png) {
    return {
        content: [{ type: "image", data: base64Png, mimeType: "image/png" }]
    };
}
export function binaryResult(base64, mimeType) {
    return {
        content: [{ type: "image", data: base64, mimeType }]
    };
}
export function normalizeError(error) {
    if (error instanceof AppError) {
        return error;
    }
    if (error instanceof ZodError) {
        return new AppError("VALIDATION_ERROR", error.issues.map((issue) => issue.message).join(", "));
    }
    if (error instanceof Error) {
        return new AppError("INTERNAL_ERROR", error.message);
    }
    return new AppError("INTERNAL_ERROR", "An unknown internal error occurred");
}
export function toErrorResult(error) {
    const appError = normalizeError(error);
    const payload = {
        isError: true,
        code: appError.code,
        message: appError.message
    };
    return {
        isError: true,
        content: [{ type: "text", text: JSON.stringify(payload) }]
    };
}
//# sourceMappingURL=errors.js.map