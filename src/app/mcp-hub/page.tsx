import { getCurrentUser } from "@/lib/auth/rbac";
import { McpSimpleConnectCard } from "@/components/McpSimpleConnectCard";

export default async function McpHubPage() {
  const user = await getCurrentUser();
  const baseUrl = (
    process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3005"
  ).replace(/\/+$/, "");

  return (
    <McpSimpleConnectCard
      mcpUrl={`${baseUrl}/api/mcp`}
      userEmail={user.email}
      authorizedClientsCount={user.authorizedClientIds.length}
    />
  );
}
