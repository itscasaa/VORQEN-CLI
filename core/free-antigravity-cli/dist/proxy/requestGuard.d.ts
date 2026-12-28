/**
 * Access rules for the local proxy.
 * The proxy serves one native client on this machine (the agy CLI). A web page must never be
 * able to use it, because matched requests are answered with the user's saved provider keys.
 */
import type { IncomingMessage } from 'http';
/**
 * True when the request was addressed to this listener and did not come from another web origin.
 * Native clients send no Origin header. A browser always names its origin on cross-site requests,
 * and a rebound DNS name shows up in Host.
 */
export declare function isLocalClientRequest(req: IncomingMessage): boolean;
/**
 * Only origin-form targets are routed. "//host/path" or an absolute URL would replace the fixed
 * upstream host when the target is resolved against it.
 */
export declare function isSafeRequestTarget(target: string | undefined): boolean;
//# sourceMappingURL=requestGuard.d.ts.map