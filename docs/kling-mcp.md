# Kling AI Remote MCP Integration Guide

EasyClaw includes a built-in **Kling AI MCP** preset on the post-setup management screen so you can configure Kling AI video, image, and audio generation inside OpenClaw with one click.

## Capabilities

- **Kling 4.5 Preview (`kling-video-v4_5_preview`)**: Next-generation video generation and **`draft_to_final_video`** two-stage workflow (fast draft preview before final high-resolution rendering).
- **Image 4.0**: High-fidelity text-to-image and image-to-image generation.
- **Audio 1.0**: Synchronized speech, sound effects, and background music generation.
- **OpenClaw MCP Apps UI**: Automatically enables `mcp.apps.enabled = true` so interactive Kling generation canvases render inside supported OpenClaw surfaces.

## Dual-Region Endpoints

Choose the region that matches your Kling AI account:

| Region                    | Remote MCP Endpoint              | OpenClaw Plugin Spec                            | Guide / OAuth                                            |
| ------------------------- | -------------------------------- | ----------------------------------------------- | -------------------------------------------------------- |
| **Global**                | `https://kling.ai/mcp/plugin`    | `clawhub:@klingai-dev/kling-ai-global-openclaw` | [kling.ai/mcp/plugin](https://kling.ai/mcp/plugin)       |
| **China Mainland (`cn`)** | `https://klingai.com/mcp/plugin` | `clawhub:@klingai-dev/kling-ai-openclaw`        | [klingai.com/mcp/plugin](https://klingai.com/mcp/plugin) |

## Setup in EasyClaw

1. Complete OpenClaw installation and onboarding.
2. On the management dashboard, click **Kling AI MCP**.
3. Select **Global** (`https://kling.ai/mcp/plugin`) or **China Mainland** (`https://klingai.com/mcp/plugin`).
4. Click **Configure Kling AI MCP** to install the OpenClaw plugin, register the `kling-ai` Streamable HTTP MCP server with OAuth, enable MCP Apps UI, and restart the gateway.
5. Click **OAuth Login & Verify** to authorize your Kling account in the browser and verify connectivity.

## Manual CLI Equivalent

### Global

```bash
openclaw plugins install --accept-capabilities clawhub:@klingai-dev/kling-ai-global-openclaw
openclaw mcp add kling-ai \
  --url https://kling.ai/mcp/plugin \
  --transport streamable-http \
  --auth oauth \
  --header X-Kling-Integration=Plugin-OpenClaw \
  --connect-timeout 30 \
  --timeout 60 \
  --no-probe
openclaw config set mcp.apps.enabled true --strict-json
openclaw mcp login kling-ai
openclaw mcp doctor kling-ai
```

### China Mainland

```bash
openclaw plugins install --accept-capabilities clawhub:@klingai-dev/kling-ai-openclaw
openclaw mcp add kling-ai \
  --url https://klingai.com/mcp/plugin \
  --transport streamable-http \
  --auth oauth \
  --header X-Kling-Integration=Plugin-OpenClaw \
  --connect-timeout 30 \
  --timeout 60 \
  --no-probe
openclaw config set mcp.apps.enabled true --strict-json
openclaw mcp login kling-ai
openclaw mcp doctor kling-ai
```
