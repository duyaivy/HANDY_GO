
import { proxyReview, reviewPath } from "../../_proxy";

export async function PATCH(request: Request, { params }: RouteContext<"/api/reviews/[id]/moderate">) {
  const { id } = await params;
  return proxyReview(request, "PATCH", `${reviewPath(id)}/moderate`);
}
