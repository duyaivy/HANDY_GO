
import { proxyReview, reviewPath } from "../_proxy";

export async function GET(request: Request, { params }: RouteContext<"/api/reviews/[id]">) {
  const { id } = await params;
  return proxyReview(request, "GET", reviewPath(id));
}
