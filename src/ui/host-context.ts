/**
 * Shared host-context wiring for the MCP Apps in this server.
 *
 * Each app applies the host's theme, CSS variables, fonts and safe-area insets
 * the same way, so that logic lives here instead of being repeated three times.
 */
import {
  applyDocumentTheme,
  applyHostFonts,
  applyHostStyleVariables,
  type App,
  type McpUiHostContext,
} from "@modelcontextprotocol/ext-apps";

interface ConnectOptions {
  /** Element that receives the host's safe-area insets as padding. */
  rootEl?: HTMLElement | null;
  /** Called when theme or style variables changed, so charts can be redrawn. */
  onRestyle?: () => void;
}

function applyHostContext(ctx: McpUiHostContext, options: ConnectOptions): void {
  if (ctx.theme) {
    applyDocumentTheme(ctx.theme);
  }
  if (ctx.styles?.variables) {
    applyHostStyleVariables(ctx.styles.variables);
  }
  if (ctx.styles?.css?.fonts) {
    applyHostFonts(ctx.styles.css.fonts);
  }
  if (ctx.safeAreaInsets && options.rootEl) {
    const { top, right, bottom, left } = ctx.safeAreaInsets;
    options.rootEl.style.padding = `${top}px ${right}px ${bottom}px ${left}px`;
  }
  if (ctx.theme || ctx.styles?.variables) {
    options.onRestyle?.();
  }
}

/**
 * Applies the system colour scheme, then connects the app to its host and keeps
 * the document in sync with host context changes.
 *
 * Resolves once the `ui/initialize` handshake has completed. Callers should not
 * gate first paint on this promise — the app must still render standalone.
 */
export async function connectToHost(
  app: App,
  options: ConnectOptions = {},
): Promise<void> {
  // Fall back to the system preference until the host tells us otherwise.
  const media = window.matchMedia("(prefers-color-scheme: dark)");
  applyDocumentTheme(media.matches ? "dark" : "light");
  media.addEventListener("change", (event) => {
    if (!app.getHostContext()?.theme) {
      applyDocumentTheme(event.matches ? "dark" : "light");
      options.onRestyle?.();
    }
  });

  app.onhostcontextchanged = (ctx) => applyHostContext(ctx, options);

  await app.connect();

  const ctx = app.getHostContext();
  if (ctx) {
    applyHostContext(ctx, options);
  }
}
