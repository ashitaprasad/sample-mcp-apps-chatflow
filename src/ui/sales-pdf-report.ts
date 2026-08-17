/**
 * Show Sales PDF Report — previews the server-generated PDF and offers a
 * download through the host.
 *
 * The PDF itself is produced server-side (jsPDF) and arrives as base64 in the
 * tool result; this app only renders it and asks the host to save it.
 */
import { App } from "@modelcontextprotocol/ext-apps";
import * as pdfjsLib from "pdfjs-dist";
import type { PDFDocumentProxy } from "pdfjs-dist";
// Inlined by Vite so the sandboxed frame needs no external worker URL.
import PdfWorker from "pdfjs-dist/build/pdf.worker.mjs?worker&inline";

import { connectToHost } from "./host-context.js";
import type { PdfReportPayload } from "./report-types.js";
import "./styles/base.css";
import "./styles/sales-pdf-report.css";

pdfjsLib.GlobalWorkerOptions.workerPort = new PdfWorker();

const log = {
  info: console.log.bind(console, "[sales-pdf-report]"),
  error: console.error.bind(console, "[sales-pdf-report]"),
};

// DOM references
const loadingOverlay = document.getElementById("loadingOverlay") as HTMLElement;
const statusBar = document.getElementById("statusBar") as HTMLElement;
const toolbar = document.getElementById("toolbar") as HTMLElement;
const canvasContainer = document.getElementById("canvasContainer") as HTMLElement;
const bottomBar = document.getElementById("bottomBar") as HTMLElement;
const pdfCanvas = document.getElementById("pdfCanvas") as HTMLCanvasElement;
const prevBtn = document.getElementById("prevBtn") as HTMLButtonElement;
const nextBtn = document.getElementById("nextBtn") as HTMLButtonElement;
const zoomInBtn = document.getElementById("zoomInBtn") as HTMLButtonElement;
const zoomOutBtn = document.getElementById("zoomOutBtn") as HTMLButtonElement;
const downloadBtn = document.getElementById("downloadBtn") as HTMLButtonElement;

const state = {
  doc: null as PDFDocumentProxy | null,
  page: 1,
  totalPages: 0,
  scale: 1.0,
  pdfBase64: null as string | null,
  fileName: "report.pdf",
  rendering: false,
  pendingPage: null as number | null,
};

const app = new App({ name: "sales-pdf-report", version: "1.0.0" });
app.onerror = log.error;

function setStatus(message: string, type: "" | "success" | "error" = ""): void {
  statusBar.textContent = message;
  statusBar.className = "status" + (type ? ` ${type}` : "");
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1048576) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1048576).toFixed(1)} MB`;
}

function base64ToBytes(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

async function renderPage(): Promise<void> {
  if (!state.doc || state.rendering) {
    state.pendingPage = state.page;
    return;
  }
  state.rendering = true;
  state.pendingPage = null;

  try {
    const page = await state.doc.getPage(state.page);
    const viewport = page.getViewport({ scale: state.scale });
    const ctx = pdfCanvas.getContext("2d")!;
    const dpr = window.devicePixelRatio || 1;

    pdfCanvas.width = viewport.width * dpr;
    pdfCanvas.height = viewport.height * dpr;
    pdfCanvas.style.width = `${viewport.width}px`;
    pdfCanvas.style.height = `${viewport.height}px`;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    await page.render({ canvasContext: ctx, viewport }).promise;

    (document.getElementById("pageInfo") as HTMLElement).textContent =
      `${state.page} / ${state.totalPages}`;
    prevBtn.disabled = state.page <= 1;
    nextBtn.disabled = state.page >= state.totalPages;
    (document.getElementById("zoomLevel") as HTMLElement).textContent =
      `${Math.round(state.scale * 100)}%`;
  } catch (error) {
    log.error("Render failed:", error);
    setStatus(`❌ Render error: ${(error as Error).message}`, "error");
  } finally {
    state.rendering = false;
    if (state.pendingPage !== null && state.pendingPage !== state.page) {
      state.page = state.pendingPage;
      void renderPage();
    }
  }
}

async function loadPdf(payload: PdfReportPayload): Promise<void> {
  if (!payload.pdfBase64) return;

  setStatus("Loading PDF...");
  state.pdfBase64 = payload.pdfBase64;
  state.fileName = payload.fileName || "report.pdf";

  try {
    state.doc = await pdfjsLib.getDocument({ data: base64ToBytes(payload.pdfBase64) })
      .promise;
    state.totalPages = state.doc.numPages;
    state.page = 1;

    toolbar.style.display = "flex";
    canvasContainer.style.display = "flex";
    bottomBar.style.display = "flex";
    loadingOverlay.classList.add("hidden");

    (document.getElementById("pdfTitle") as HTMLElement).textContent =
      `📄 ${payload.title || "Sales Report"}`;
    (document.getElementById("pdfSubtitle") as HTMLElement).textContent = "";
    (document.getElementById("fileName") as HTMLElement).textContent =
      state.fileName;
    (document.getElementById("fileSize") as HTMLElement).textContent =
      formatBytes(payload.fileSize || 0);

    await renderPage();
    log.info(`Loaded ${state.totalPages}-page PDF`);
  } catch (error) {
    log.error("Failed to load PDF:", error);
    setStatus(`❌ Error loading PDF: ${(error as Error).message}`, "error");
  }
}

function acceptPayload(payload: PdfReportPayload | undefined): void {
  if (payload?.pdfBase64) {
    void loadPdf(payload);
  }
}

// --- Event wiring -----------------------------------------------------------

prevBtn.addEventListener("click", () => {
  if (state.page > 1) {
    state.page--;
    void renderPage();
  }
});

nextBtn.addEventListener("click", () => {
  if (state.page < state.totalPages) {
    state.page++;
    void renderPage();
  }
});

zoomInBtn.addEventListener("click", () => {
  state.scale = Math.min(state.scale + 0.25, 3.0);
  void renderPage();
});

zoomOutBtn.addEventListener("click", () => {
  state.scale = Math.max(state.scale - 0.25, 0.5);
  void renderPage();
});

document.addEventListener("keydown", (event) => {
  switch (event.key) {
    case "ArrowLeft":
    case "PageUp":
      if (state.page > 1) {
        state.page--;
        void renderPage();
      }
      event.preventDefault();
      break;
    case "ArrowRight":
    case "PageDown":
      if (state.page < state.totalPages) {
        state.page++;
        void renderPage();
      }
      event.preventDefault();
      break;
    case "+":
    case "=":
      state.scale = Math.min(state.scale + 0.25, 3.0);
      void renderPage();
      event.preventDefault();
      break;
    case "-":
      state.scale = Math.max(state.scale - 0.25, 0.5);
      void renderPage();
      event.preventDefault();
      break;
  }
});

downloadBtn.addEventListener("click", async () => {
  if (!state.pdfBase64) return;
  try {
    // Sandboxed frames can't download directly — ask the host to save it.
    const result = await app.downloadFile({
      contents: [
        {
          type: "resource",
          resource: {
            uri: `file:///${state.fileName}`,
            mimeType: "application/pdf",
            blob: state.pdfBase64,
          },
        },
      ],
    });
    if (result?.isError) {
      setStatus("Download was cancelled", "error");
    } else {
      setStatus("✅ PDF downloaded!", "success");
    }
  } catch (error) {
    log.error("Download failed:", error);
    setStatus(`❌ Download failed: ${(error as Error).message}`, "error");
  }
});

app.ontoolresult = (params) => {
  acceptPayload(params?.structuredContent as PdfReportPayload | undefined);
};

app.ontoolinput = (params) => {
  acceptPayload(params?.arguments as PdfReportPayload | undefined);
};

// --- Startup ----------------------------------------------------------------

connectToHost(app).catch((error) => {
  log.error("Host connection failed:", error);
  setStatus("No host connection");
});
