import { proxyProfileRequest } from "../proxy";


export async function GET(request: Request) {
    return proxyProfileRequest({
        method: "GET",
        backendPath: "auth/me",
        signal: request.signal,
    });
}