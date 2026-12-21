import { proxyToBackend, relayBackendResponse } from "@/lib/server-api";
import { invalidIncidentIdResponse, isIncidentId } from "../../../incident-id";

export async function POST(
  request: Request,
  context: RouteContext<"/api/incidents/[id]/fixes/[fixId]/review">,
) {
  const { id, fixId } = await context.params;

  // Os dois entram no caminho da chamada ao backend: mesma checagem do id.
  if (!isIncidentId(id) || !isIncidentId(fixId)) {
    return invalidIncidentIdResponse();
  }

  return relayBackendResponse(
    await proxyToBackend(`/incidents/${id}/fixes/${fixId}/review`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: await request.text(),
    }),
  );
}
