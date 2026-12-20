export function renderStatusPage() {
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>PixelMart API Server</title>
  <style>
    * {
      margin: 0;
      padding: 0;
      box-sizing: border-box;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
    }

    body {
      min-height: 100vh;
      display: flex;
      align-items: center;
      justify-content: center;
      background: linear-gradient(135deg, #f8fafc 0%, #eef2ff 50%, #f0f9ff 100%);
      color: #0f172a;
      overflow: hidden;
      position: relative;
      padding: 20px;
    }

    .orb {
      position: absolute;
      border-radius: 50%;
      filter: blur(70px);
      opacity: 0.55;
      animation: float 10s ease-in-out infinite;
      pointer-events: none;
    }

    .orb-1 {
      width: 340px;
      height: 340px;
      background: #c7d2fe;
      top: -80px;
      left: -80px;
    }

    .orb-2 {
      width: 300px;
      height: 300px;
      background: #bae6fd;
      bottom: -80px;
      right: -80px;
      animation-delay: -5s;
    }

    @keyframes float {
      0%, 100% {
        transform: translate(0, 0) scale(1);
      }
      50% {
        transform: translate(25px, -25px) scale(1.08);
      }
    }

    .card {
      position: relative;
      z-index: 1;
      width: 100%;
      max-width: 560px;
      background: rgba(255, 255, 255, 0.88);
      backdrop-filter: blur(18px);
      border: 1px solid rgba(226, 232, 240, 0.9);
      border-radius: 24px;
      padding: 40px 32px;
      box-shadow: 0 20px 50px -15px rgba(15, 23, 42, 0.08);
      text-align: center;
      animation: slideUp 0.7s cubic-bezier(0.16, 1, 0.3, 1);
    }

    @keyframes slideUp {
      from {
        opacity: 0;
        transform: translateY(24px);
      }
      to {
        opacity: 1;
        transform: translateY(0);
      }
    }

    .status-badge {
      display: inline-flex;
      align-items: center;
      gap: 8px;
      padding: 6px 14px;
      border-radius: 999px;
      background: #ecfdf5;
      border: 1px solid #a7f3d0;
      color: #059669;
      font-size: 13px;
      font-weight: 600;
      margin-bottom: 20px;
    }

    .dot {
      width: 8px;
      height: 8px;
      border-radius: 50%;
      background: #10b981;
      animation: pulse 1.8s infinite;
    }

    @keyframes pulse {
      0% {
        box-shadow: 0 0 0 0 rgba(16, 185, 129, 0.55);
      }
      70% {
        box-shadow: 0 0 0 10px rgba(16, 185, 129, 0);
      }
      100% {
        box-shadow: 0 0 0 0 rgba(16, 185, 129, 0);
      }
    }

    h1 {
      font-size: 32px;
      font-weight: 800;
      letter-spacing: -0.02em;
      background: linear-gradient(90deg, #0f172a, #4f46e5, #0284c7);
      background-size: 200% auto;
      -webkit-background-clip: text;
      -webkit-text-fill-color: transparent;
      animation: gradientShift 5s ease infinite;
      margin-bottom: 10px;
    }

    @keyframes gradientShift {
      0% {
        background-position: 0% center;
      }
      50% {
        background-position: 100% center;
      }
      100% {
        background-position: 0% center;
      }
    }

    .subtitle {
      font-size: 15px;
      color: #475569;
      line-height: 1.6;
      margin-bottom: 28px;
    }

    .endpoints {
      display: grid;
      grid-template-columns: repeat(2, 1fr);
      gap: 10px;
      text-align: left;
      margin-bottom: 28px;
    }

    .endpoint {
      padding: 12px 14px;
      background: #f8fafc;
      border: 1px solid #e2e8f0;
      border-radius: 12px;
      transition: transform 0.2s ease, border-color 0.2s ease, box-shadow 0.2s ease;
    }

    .endpoint:hover {
      transform: translateY(-2px);
      border-color: #a5b4fc;
      box-shadow: 0 8px 20px -10px rgba(79, 70, 229, 0.25);
    }

    .method {
      display: inline-block;
      font-size: 11px;
      font-weight: 700;
      color: #4f46e5;
      background: #eef2ff;
      padding: 2px 6px;
      border-radius: 6px;
      margin-bottom: 4px;
    }

    .path {
      display: block;
      font-size: 13px;
      font-weight: 600;
      color: #1e293b;
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
    }

    .footer {
      display: flex;
      justify-content: space-between;
      align-items: center;
      padding-top: 18px;
      border-top: 1px solid #e2e8f0;
      font-size: 13px;
      color: #64748b;
    }

    .btn {
      text-decoration: none;
      color: #ffffff;
      background: linear-gradient(90deg, #4f46e5, #0284c7);
      padding: 8px 16px;
      border-radius: 10px;
      font-weight: 600;
      font-size: 13px;
      transition: opacity 0.2s ease, transform 0.2s ease;
    }

    .btn:hover {
      opacity: 0.92;
      transform: translateY(-1px);
    }

    @media (max-width: 480px) {
      .endpoints {
        grid-template-columns: 1fr;
      }
      .card {
        padding: 32px 20px;
      }
      h1 {
        font-size: 26px;
      }
    }
  </style>
</head>
<body>
  <div class="orb orb-1"></div>
  <div class="orb orb-2"></div>

  <main class="card">
    <div class="status-badge">
      <span class="dot"></span>
      <span>Server Operational</span>
    </div>

    <h1>PixelMart API</h1>
    <p class="subtitle">
      RESTful backend powered by Express.js, MongoDB Atlas, Better Auth &amp; Stripe.
    </p>

    <div class="endpoints">
      <div class="endpoint">
        <span class="method">AUTH</span>
        <span class="path">/api/auth/*</span>
      </div>
      <div class="endpoint">
        <span class="method">CATALOG</span>
        <span class="path">/api/products</span>
      </div>
      <div class="endpoint">
        <span class="method">COMMERCE</span>
        <span class="path">/api/cart &amp; /api/orders</span>
      </div>
      <div class="endpoint">
        <span class="method">ADMIN</span>
        <span class="path">/api/admin/stats</span>
      </div>
    </div>

    <div class="footer">
      <span id="uptime">v1.0.0 &bull; Live</span>
      <a class="btn" href="/health">Health JSON</a>
    </div>
  </main>

  <script>
    const el = document.getElementById("uptime");
    setInterval(() => {
      const now = new Date().toLocaleTimeString();
      el.textContent = "v1.0.0 • " + now;
    }, 1000);
  </script>
</body>
</html>`;
}