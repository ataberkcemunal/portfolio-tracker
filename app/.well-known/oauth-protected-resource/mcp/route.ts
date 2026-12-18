export function GET() {
  const { MCP_RESOURCE: resource, SUPABASE_URL: url } = process.env;
  if (!resource || !url) return new Response(null, { status: 404 });
  return Response.json({
    resource,
    authorization_servers: [url + "/auth/v1"],
    bearer_methods_supported: ["header"],
    scopes_supported: ["portfolio.read", "portfolio.write"],
  });
}
