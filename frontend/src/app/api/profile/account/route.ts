import { proxyProfileRequest } from "../proxy";


export async function GET() {
    return proxyProfileRequest({
        method: "GET",
        backendPath: "auth/me",
    });
}