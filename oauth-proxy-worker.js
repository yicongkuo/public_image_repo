/**
 * 選用：Cloudflare Worker GitHub OAuth Token 交換代理範本
 *
 * 只有在你想使用「標準 GitHub OAuth 跳轉登入」模式時才需要部署此檔案。
 * 若使用網頁內建的「快速登入 GitHub」或「手動 Fine-grained PAT」，則完全不需要此檔案。
 *
 * 部署後請在 Cloudflare Worker 設定以下環境變數（Secrets）：
 *   - GITHUB_CLIENT_ID
 *   - GITHUB_CLIENT_SECRET
 *   - ALLOWED_ORIGIN （選填，例如 https://yourname.github.io，未設定則預設 *）
 */

export default {
  async fetch(request, env) {
    const allowedOrigin = env.ALLOWED_ORIGIN || '*';
    const corsHeaders = {
      'Access-Control-Allow-Origin': allowedOrigin,
      'Access-Control-Allow-Methods': 'POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, Accept',
    };

    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: corsHeaders });
    }

    if (request.method !== 'POST') {
      return new Response(JSON.stringify({ error: 'Method Not Allowed' }), {
        status: 405,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    try {
      const { code, redirect_uri } = await request.json();
      if (!code) {
        return new Response(JSON.stringify({ error: 'Missing code' }), {
          status: 400,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        });
      }

      const tokenRes = await fetch('https://github.com/login/oauth/access_token', {
        method: 'POST',
        headers: {
          'Accept': 'application/json',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          client_id: env.GITHUB_CLIENT_ID,
          client_secret: env.GITHUB_CLIENT_SECRET,
          code,
          redirect_uri,
        }),
      });

      const data = await tokenRes.json();
      return new Response(JSON.stringify(data), {
        status: tokenRes.ok ? 200 : tokenRes.status,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    } catch (err) {
      return new Response(JSON.stringify({ error: err.message || 'Internal Error' }), {
        status: 500,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }
  },
};
