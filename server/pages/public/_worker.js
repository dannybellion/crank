// The bound Worker checks the exact origin and token audience. Preserve the
// incoming URL so the new hostname never inherits the original host's grants.
export default {
  fetch(request, env) {
    const { pathname } = new URL(request.url);
    if (
      pathname !== "/mcp" &&
      pathname !== "/.well-known/oauth-protected-resource/mcp"
    ) {
      return new Response(null, { status: 404 });
    }
    return env.CRANK.fetch(request);
  },
};
