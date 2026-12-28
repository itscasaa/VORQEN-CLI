"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.isLocalClientRequest = isLocalClientRequest;
exports.isSafeRequestTarget = isSafeRequestTarget;
function headerCount(req, name) {
    return req.rawHeaders.filter((_, index) => index % 2 === 0 && req.rawHeaders[index].toLowerCase() === name).length;
}
/**
 * True when the request was addressed to this listener and did not come from another web origin.
 * Native clients send no Origin header. A browser always names its origin on cross-site requests,
 * and a rebound DNS name shows up in Host.
 */
function isLocalClientRequest(req) {
    const port = req.socket.localPort;
    if (!port || headerCount(req, 'host') > 1 || headerCount(req, 'origin') > 1)
        return false;
    if (![`127.0.0.1:${port}`, `localhost:${port}`].includes(req.headers.host || ''))
        return false;
    const origin = req.headers.origin;
    return origin === undefined || [`http://127.0.0.1:${port}`, `http://localhost:${port}`].includes(origin);
}
/**
 * Only origin-form targets are routed. "//host/path" or an absolute URL would replace the fixed
 * upstream host when the target is resolved against it.
 */
function isSafeRequestTarget(target) {
    return typeof target === 'string' && target.startsWith('/') && !/^[\\/]{2}/.test(target);
}
//# sourceMappingURL=requestGuard.js.map