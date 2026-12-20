export function renderHealthPage(payload) {
  const safeJson = JSON.stringify(payload, null, 2);

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>PixelMart API Health</title>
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
      background: linear-gradient(135deg, #f8fafc 0%, #eef2ff 50%, #ecfeff 100%);
      color: #0f172a;
      padding: 24px;
      position: relative;
      overflow-x: hidden;
    }

    .orb {
      position: fixed;
      border-radius: 50%;
      filter: blur(80px);
      opacity: 0.45;
      pointer-events: none;
      animation: drift 11s ease-in-out infinite;
    }

    .orb-1 {
      width: 320px;
      height: 320px;
      background: #a5f3fc;
      top: -90px;
      left: -80px;
    }

    .orb-2 {
      width: 300px;
      height: 300px;
      background: #c7d2fe;
      bottom: -90px;
      right: -70px;
      animation-delay: -5s;
    }

    @keyframes drift {
      0%, 100% { transform: translate(0, 0) scale(1); }
      50% { transform: translate(20px, -22px) scale(1.06); }
    }

    .panel {
      position: relative;
      z-index: 1;
      width: 100%;
      max-width: 720px;
      background: rgba(255, 255, 255, 0.92);
      backdrop-filter: blur(18px);
      border: 1px solid #e2e8f0;
      border-radius: 24px;
      padding: 32px;
      box-shadow: 0 24px 60px -20px rgba(15, 23, 42, 0.12);
      animation: enter 0.55s cubic-bezier(0.16, 1, 0.3, 1);
    }

    @keyframes enter {
      from { opacity: 0; transform: translateY(18px); }
      to { opacity: 1; transform: translateY(0); }
    }

    .top {
      display: flex;
      flex-wrap: wrap;
      justify-content: space-between;
      align-items: center;
      gap: 12px;
      margin-bottom: 24px;
    }

    .badge {
      display: inline-flex;
      align-items: center;
      gap: 8px;
      padding: 6px 14px;
      border-radius: 999px;
      background: #ecfdf5;
      border: 1px solid #a7f3d0;
      color: #047857;
      font-size: 13px;
      font-weight: 600;
    }

    .pulse {
      width: 8px;
      height: 8px;
      border-radius: 50%;
      background: #10b981;
      animation: ring 1.8s infinite;
    }

    @keyframes ring {
      0% { box-shadow: 0 0 0 0 rgba(16, 185, 129, 0.55); }
      70% { box-shadow: 0 0 0 10px rgba(16, 185, 129, 0); }
      100% { box-shadow: 0 0 0 0 rgba(16, 185, 129, 0); }
    }

    h1 {
      font-size: 26px;
      font-weight: 800;
      letter-spacing: -0.02em;
      background: linear-gradient(90deg, #0f172a, #4f46e5, #0284c7);
      -webkit-background-clip: text;
      -webkit-text-fill-color: transparent;
    }

    .actions {
      display: flex;
      gap: 10px;
      flex-wrap: wrap;
    }

    .btn {
      border: 1px solid #cbd5e1;
      background: #ffffff;
      color: #0f172a;
      padding: 8px 14px;
      border-radius: 10px;
      font-size: 13px;
      font-weight: 600;
      cursor: pointer;
      text-decoration: none;
      transition: transform 0.15s ease, border-color 0.2s ease, background 0.2s ease;
    }

    .btn:hover {
      transform: translateY(-1px);
      border-color: #818cf8;
    }

    .btn-primary {
      border: none;
      color: #ffffff;
      background: linear-gradient(90deg, #4f46e5, #0284c7);
    }

    .metrics {
      display: grid;
      grid-template-columns: repeat(3, 1fr);
      gap: 12px;
      margin-bottom: 20px;
    }

    .metric {
      background: #f8fafc;
      border: 1px solid #e2e8f0;
      border-radius: 14px;
      padding: 14px 16px;
    }

    .metric-label {
      font-size: 11px;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.05em;
      color: #64748b;
      margin-bottom: 6px;
    }

    .metric-value {
      font-size: 18px;
      font-weight: 700;
      color: #0f172a;
      font-variant-numeric: tabular-nums;
    }

    .code-wrap {
      background: #0f172a;
      color: #e2e8f0;
      border-radius: 16px;
      padding: 18px 20px;
      overflow-x: auto;
      border: 1px solid #1e293b;
    }

    pre {
      font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
      font-size: 13px;
      line-height: 1.65;
    }

    @media (max-width: 600px) {
      .metrics { grid-template-columns: 1fr; }
      .panel { padding: 24px 18px; }
    }
  </style>
</head>
<body>
  <div class="orb orb-1"></div>
  <div class="orb orb-2"></div>

  <main class="panel">
    <div class="top">
      <div>
        <div class="badge">
          <span class="pulse"></span>
          <span>200 OK &bull; Healthy</span>
        </div>
        <h1 style="margin-top: 10px;">Health JSON Inspector</h1>
      </div>

      <div class="actions">
        <a class="btn" href="/">Back</a>
        <button class="btn" id="refreshBtn" type="button">Refresh</button>
        <button class="btn btn-primary" id="copyBtn" type="button">Copy JSON</button>
      </div>
    </div>

    <section class="metrics">
      <div class="metric">
        <div class="metric-label">Uptime</div>
        <div class="metric-value" id="uptimeVal">${Math.floor(payload.uptime)}s</div>
      </div>
      <div class="metric">
        <div class="metric-label">Heap Used</div>
        <div class="metric-value" id="memVal">${payload.memoryMB} MB</div>
      </div>
      <div class="metric">
        <div class="metric-label">Environment</div>
        <div class="metric-value">${payload.environment}</div>
      </div>
    </section>

    <div class="code-wrap">
      <pre id="jsonBox">${safeJson}</pre>
    </div>
  </main>

  <script>
    const jsonBox = document.getElementById("jsonBox");
    const uptimeVal = document.getElementById("uptimeVal");
    const memVal = document.getElementById("memVal");
    const copyBtn = document.getElementById("copyBtn");
    const refreshBtn = document.getElementById("refreshBtn");

    async function loadHealth() {
      const res = await fetch("/api/health", { cache: "no-store" });
      const data = await res.json();
      jsonBox.textContent = JSON.stringify(data, null, 2);
      if (typeof data.uptime === "number") uptimeVal.textContent = Math.floor(data.uptime) + "s";
      if (typeof data.memoryMB === "number") memVal.textContent = data.memoryMB + " MB";
    }

    refreshBtn.addEventListener("click", async () => {
      refreshBtn.textContent = "Loading...";
      await loadHealth();
      refreshBtn.textContent = "Refresh";
    });

    copyBtn.addEventListener("click", async () => {
      await navigator.clipboard.writeText(jsonBox.textContent);
      copyBtn.textContent = "Copied";
      setTimeout(() => { copyBtn.textContent = "Copy JSON"; }, 1400);
    });

    setInterval(loadHealth, 5000);
  </script>
</body>
</html>`;
}